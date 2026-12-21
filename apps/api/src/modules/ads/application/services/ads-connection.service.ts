import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthenticatedUser } from '@common/interfaces/jwt-payload.interface';
import { IntegrationsService } from '@modules/integrations/application/services/integrations.service';
import {
  META_ADS_PROVIDER,
  MetaConnectService,
} from '@modules/integrations/application/services/meta-connect.service';
import { AuditLogService } from '@modules/audit/application/services/audit-log.service';
import {
  MetaApiError,
  MetaMarketingApiClient,
} from '../../infrastructure/meta-marketing-api.client';
import { ADS_LOGIN_EXPIRED, adsHttpError } from '../ads-errors';
import { AdAccountFunds, AdAccountMoneyFields, summarizeFunds } from '../../domain/funds';

/** What the person chose on the Ads page; stored with their token in the workspace's "meta_ads" integration. */
export interface AdsSettings {
  /** "act_123..." */
  adAccountId: string;
  adAccountName: string;
  currency: string;
  timeZone: string | null;
  pageId: string;
  pageName: string;
  instagramUserId: string | null;
  instagramUsername: string | null;
  pixelId: string | null;
  pixelName: string | null;
  /** The business WhatsApp number for chat ads, digits with the country code. */
  whatsappNumber: string | null;
}

interface StoredAdsConnection extends Partial<AdsSettings> {
  userAccessToken?: string;
  expiresAt?: string | null;
  connectedBy?: string;
  connectedAt?: string;
}

/** A workspace's working ads connection, as the other ads services use it. */
export interface AdsConnection {
  organizationId: string;
  workspaceId: string;
  token: string;
  settings: AdsSettings;
}

export interface AdsStatus {
  /** The Ads page is switched on for this person (META_ADS_ENABLED, or a platform admin). */
  enabled: boolean;
  /** The server has a Meta app at all. */
  available: boolean;
  connected: boolean;
  expired: boolean;
  expiresAt: string | null;
  facebookName: string | null;
  settings: AdsSettings | null;
}

export interface AdsAccountOption {
  id: string;
  name: string;
  currency: string;
  /** Meta's account_status 1 = active; anything else cannot run ads right now. */
  active: boolean;
  business: string | null;
}

export interface AdsPageOption {
  id: string;
  name: string;
  /** The person may create ads for this Page (Meta's ADVERTISE task). */
  canAdvertise: boolean;
  instagram: { id: string; username: string | null } | null;
}

const WHATSAPP_NUMBER = /^\+?\d{8,15}$/;

@Injectable()
export class AdsConnectionService {
  constructor(
    private readonly integrationsService: IntegrationsService,
    private readonly metaConnectService: MetaConnectService,
    private readonly metaApi: MetaMarketingApiClient,
    private readonly configService: ConfigService,
    private readonly auditLogService: AuditLogService,
  ) {}

  isEnabledFor(user: AuthenticatedUser): boolean {
    return this.configService.get<boolean>('meta.adsEnabled') === true || !!user.isPlatformAdmin;
  }

  assertEnabled(user: AuthenticatedUser): void {
    if (!this.isEnabledFor(user)) {
      throw new ForbiddenException(
        'Facebook and Instagram ads are not switched on for Lumora yet.',
      );
    }
  }

  private workspaceOf(user: AuthenticatedUser): { organizationId: string; workspaceId: string } {
    if (!user.organizationId || !user.workspaceId) {
      throw new BadRequestException('An active organization and workspace are required for ads.');
    }
    return { organizationId: user.organizationId, workspaceId: user.workspaceId };
  }

  private async stored(workspaceId: string): Promise<StoredAdsConnection | null> {
    return (await this.integrationsService.getDecryptedCredentials(
      workspaceId,
      META_ADS_PROVIDER,
    )) as StoredAdsConnection | null;
  }

  private static settingsOf(stored: StoredAdsConnection): AdsSettings | null {
    if (!stored.adAccountId || !stored.pageId || !stored.currency) return null;
    return {
      adAccountId: stored.adAccountId,
      adAccountName: stored.adAccountName ?? stored.adAccountId,
      currency: stored.currency,
      timeZone: stored.timeZone ?? null,
      pageId: stored.pageId,
      pageName: stored.pageName ?? stored.pageId,
      instagramUserId: stored.instagramUserId ?? null,
      instagramUsername: stored.instagramUsername ?? null,
      pixelId: stored.pixelId ?? null,
      pixelName: stored.pixelName ?? null,
      whatsappNumber: stored.whatsappNumber ?? null,
    };
  }

  private static isPastExpiry(stored: StoredAdsConnection): boolean {
    return !!stored.expiresAt && new Date(stored.expiresAt).getTime() <= Date.now();
  }

  async status(user: AuthenticatedUser): Promise<AdsStatus> {
    const enabled = this.isEnabledFor(user);
    const available = !!this.configService.get<string>('meta.appId');
    const empty: AdsStatus = {
      enabled,
      available,
      connected: false,
      expired: false,
      expiresAt: null,
      facebookName: null,
      settings: null,
    };
    if (!enabled || !user.workspaceId) return empty;
    const stored = await this.stored(user.workspaceId);
    if (!stored?.userAccessToken) return empty;

    let expired = AdsConnectionService.isPastExpiry(stored);
    let facebookName: string | null = null;
    if (!expired) {
      try {
        facebookName = (await this.metaApi.me(stored.userAccessToken)).name ?? null;
      } catch (error) {
        // Only a refused sign-in counts as expired; Facebook being slow is not a reason to ask for a reconnect.
        if (error instanceof MetaApiError && error.isExpiredLogin) expired = true;
      }
    }
    return {
      ...empty,
      connected: true,
      expired,
      expiresAt: stored.expiresAt ?? null,
      facebookName,
      settings: AdsConnectionService.settingsOf(stored),
    };
  }

  connectUrl(user: AuthenticatedUser): string {
    this.assertEnabled(user);
    return this.metaConnectService.buildAdsConnectUrl(user);
  }

  /** The person's token, for choosing settings (before an ad account is chosen). */
  private async tokenFor(
    user: AuthenticatedUser,
  ): Promise<{ token: string; stored: StoredAdsConnection }> {
    this.assertEnabled(user);
    const { workspaceId } = this.workspaceOf(user);
    const stored = await this.stored(workspaceId);
    if (!stored?.userAccessToken) {
      throw new BadRequestException('Connect your Facebook ad account first.');
    }
    if (AdsConnectionService.isPastExpiry(stored)) throw new ConflictException(ADS_LOGIN_EXPIRED);
    return { token: stored.userAccessToken, stored };
  }

  /** Everything the other ads services need; refuses with plain words until the setup is complete. */
  async requireConnection(user: AuthenticatedUser): Promise<AdsConnection> {
    const { organizationId, workspaceId } = this.workspaceOf(user);
    const { token, stored } = await this.tokenFor(user);
    const settings = AdsConnectionService.settingsOf(stored);
    if (!settings) {
      throw new BadRequestException(
        'Choose your ad account and Facebook Page on the Ads page first.',
      );
    }
    return { organizationId, workspaceId, token, settings };
  }

  async options(user: AuthenticatedUser): Promise<{
    adAccounts: AdsAccountOption[];
    pages: AdsPageOption[];
  }> {
    const { token } = await this.tokenFor(user);
    try {
      const [accounts, pages] = await Promise.all([
        this.metaApi.adAccounts(token),
        this.metaApi.pages(token),
      ]);
      return {
        adAccounts: accounts.map((account) => ({
          id: account.id,
          name: account.name,
          currency: account.currency,
          active: account.account_status === 1,
          business: account.business?.name ?? null,
        })),
        pages: pages.map((page) => ({
          id: page.id,
          name: page.name,
          // Meta lists the person's tasks on the Page; without "tasks" in the answer, let Facebook decide later.
          canAdvertise: !page.tasks || page.tasks.includes('ADVERTISE'),
          instagram: page.instagram_business_account
            ? {
                id: page.instagram_business_account.id,
                username: page.instagram_business_account.username ?? null,
              }
            : null,
        })),
      };
    } catch (error) {
      throw adsHttpError(error, 'list your ad accounts and Pages');
    }
  }

  async pixels(
    user: AuthenticatedUser,
    adAccountId: string,
  ): Promise<{ id: string; name: string }[]> {
    const { token } = await this.tokenFor(user);
    try {
      const accounts = await this.metaApi.adAccounts(token);
      if (!accounts.some((account) => account.id === adAccountId)) {
        throw new BadRequestException('That ad account is not one you can use.');
      }
      return await this.metaApi.pixels(token, adAccountId);
    } catch (error) {
      throw adsHttpError(error, 'list the pixels of this ad account');
    }
  }

  /** Saves the chosen ad account, Page, pixel and WhatsApp number after checking each against Facebook. */
  async saveSettings(
    user: AuthenticatedUser,
    choice: { adAccountId: string; pageId: string; pixelId?: string; whatsappNumber?: string },
  ): Promise<AdsSettings> {
    const { organizationId, workspaceId } = this.workspaceOf(user);
    const { token, stored } = await this.tokenFor(user);
    const whatsappNumber = choice.whatsappNumber?.replace(/[\s-]/g, '') || null;
    if (whatsappNumber && !WHATSAPP_NUMBER.test(whatsappNumber)) {
      throw new BadRequestException(
        'Write the WhatsApp number with its country code, digits only, e.g. +919876543210.',
      );
    }

    let settings: AdsSettings;
    try {
      const [accounts, pages] = await Promise.all([
        this.metaApi.adAccounts(token),
        this.metaApi.pages(token),
      ]);
      const account = accounts.find((candidate) => candidate.id === choice.adAccountId);
      if (!account) throw new BadRequestException('That ad account is not one you can use.');
      if (account.account_status !== 1) {
        throw new BadRequestException(
          `"${account.name}" cannot run ads right now (Facebook shows it as not active). Fix it in Facebook's Billing & payments or Account quality, or choose another account.`,
        );
      }
      const page = pages.find((candidate) => candidate.id === choice.pageId);
      if (!page) throw new BadRequestException('That Facebook Page is not one you manage.');

      let pixel: { id: string; name: string } | null = null;
      if (choice.pixelId) {
        pixel =
          (await this.metaApi.pixels(token, account.id)).find(
            (candidate) => candidate.id === choice.pixelId,
          ) ?? null;
        if (!pixel) throw new BadRequestException('That pixel does not belong to this ad account.');
      }
      settings = {
        adAccountId: account.id,
        adAccountName: account.name,
        currency: account.currency,
        timeZone: account.timezone_name ?? null,
        pageId: page.id,
        pageName: page.name,
        instagramUserId: page.instagram_business_account?.id ?? null,
        instagramUsername: page.instagram_business_account?.username ?? null,
        pixelId: pixel?.id ?? null,
        pixelName: pixel?.name ?? null,
        whatsappNumber,
      };
    } catch (error) {
      throw adsHttpError(error, 'check your ad account and Page');
    }

    await this.integrationsService.connect(
      organizationId,
      workspaceId,
      META_ADS_PROVIDER,
      { ...stored, ...settings },
      user.id,
    );
    await this.auditLogService.record({
      organizationId,
      userId: user.id,
      action: 'ads.settings.saved',
      entityType: 'integration',
      changes: {
        adAccountId: settings.adAccountId,
        pageId: settings.pageId,
        pixelId: settings.pixelId,
        whatsappNumber: settings.whatsappNumber ? 'set' : null,
      },
    });
    return settings;
  }

  /**
   * The chosen ad account's money: payment method as Facebook words it, spending limit and what is left under it,
   * bill due, lifetime spend and any account problem. Only documented fields are used (domain/funds.ts); Meta
   * documents no "funds left" for prepaid accounts, so none is worked out here.
   */
  async funds(user: AuthenticatedUser): Promise<AdAccountFunds> {
    const connection = await this.requireConnection(user);
    const { token } = connection;
    const { adAccountId } = connection.settings;
    let account: AdAccountMoneyFields;
    try {
      account = await this.metaApi.adAccountMoney(token, adAccountId);
    } catch (error) {
      throw adsHttpError(error, "read your ad account's billing details");
    }
    // These two are extras: the panel still shows the rest if Facebook refuses them (the payment method needs the
    // account's admin role).
    const [paymentMethod, spentAllTime] = await Promise.all([
      this.metaApi.paymentMethodText(token, adAccountId).catch(() => null),
      this.metaApi.lifetimeSpend(token, adAccountId).catch(() => null),
    ]);
    return summarizeFunds(account, paymentMethod, spentAllTime);
  }

  async disconnect(user: AuthenticatedUser): Promise<{ disconnected: boolean }> {
    this.assertEnabled(user);
    const { workspaceId } = this.workspaceOf(user);
    return {
      disconnected: await this.integrationsService.disconnect(
        workspaceId,
        META_ADS_PROVIDER,
        user.id,
      ),
    };
  }
}

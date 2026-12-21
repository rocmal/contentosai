import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

interface GraphErrorResponse {
  error?: { message: string; type?: string; code?: number };
}

interface AccessTokenResponse extends GraphErrorResponse {
  access_token?: string;
  expires_in?: number;
}

interface InstagramBusinessAccount {
  id: string;
  username?: string;
}

interface FacebookPage {
  id: string;
  name: string;
  access_token: string;
  instagram_business_account?: InstagramBusinessAccount;
}

interface PagesResponse extends GraphErrorResponse {
  data?: FacebookPage[];
}

export interface ConnectedPage {
  pageId: string;
  pageName: string;
  pageAccessToken: string;
  igUserId?: string;
  igUsername?: string;
}

/** What posting to a Facebook Page needs - the permissions sent to Meta's App Review. */
export const FACEBOOK_PAGE_SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
  'business_management',
];
/** Asked for unless META_INSTAGRAM_ENABLED=false: the website posts Reels to the Instagram professional account linked
 * to the Page. */
export const INSTAGRAM_SCOPES = ['instagram_basic', 'instagram_content_publish'];
/** The separate "Connect Facebook ads" sign-in (the Ads page): create and read campaigns in the person's ad
 * accounts, make Instant Forms on their Page and read the leads. Kept out of the posting sign-in so the posting
 * permissions' App Review is not tied to the ads one. */
export const ADS_SCOPES = [
  'ads_management',
  'ads_read',
  'business_management',
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_ads',
  'leads_retrieval',
];

export interface LongLivedUserToken {
  accessToken: string;
  /** Meta's long-lived user tokens last about 60 days; null when Meta gives no expiry. */
  expiresAt: Date | null;
}

/**
 * Thin wrapper around Meta's Graph API OAuth + Pages endpoints. Only used
 * during the one-time "Connect Facebook/Instagram" flow - actual post
 * publishing goes through ISocialPublisher, not this client.
 */
@Injectable()
export class MetaGraphApiClient {
  constructor(private readonly configService: ConfigService) {}

  private get appId(): string {
    return this.configService.get<string>('meta.appId') ?? '';
  }

  private get appSecret(): string {
    return this.configService.get<string>('meta.appSecret') ?? '';
  }

  private get redirectUri(): string {
    return this.configService.get<string>('meta.redirectUri') ?? '';
  }

  private get graphBaseUrl(): string {
    const version = this.configService.get<string>('meta.graphApiVersion') ?? 'v21.0';
    return `https://graph.facebook.com/${version}`;
  }

  private get instagramEnabled(): boolean {
    return this.configService.get<boolean>('meta.instagramEnabled') !== false;
  }

  /** The permissions the login dialog asks for. */
  scopes(): string[] {
    return this.instagramEnabled
      ? [...FACEBOOK_PAGE_SCOPES, ...INSTAGRAM_SCOPES]
      : FACEBOOK_PAGE_SCOPES;
  }

  isConfigured(): boolean {
    return !!(this.appId && this.appSecret && this.redirectUri);
  }

  /** The permissions the ads sign-in asks for (plus Instagram's basic one, to find the Page's Instagram account). */
  adsScopes(): string[] {
    return this.instagramEnabled ? [...ADS_SCOPES, 'instagram_basic'] : ADS_SCOPES;
  }

  getLoginDialogUrl(state: string, scopes: string[] = this.scopes()): string {
    const version = this.configService.get<string>('meta.graphApiVersion') ?? 'v21.0';
    const params = new URLSearchParams({
      client_id: this.appId,
      redirect_uri: this.redirectUri,
      state,
      scope: scopes.join(','),
      response_type: 'code',
    });
    return `https://www.facebook.com/${version}/dialog/oauth?${params.toString()}`;
  }

  async exchangeCodeForLongLivedToken(code: string): Promise<string> {
    return (await this.exchangeCodeForLongLivedUserToken(code)).accessToken;
  }

  /** Like exchangeCodeForLongLivedToken, with the expiry the ads connection shows ("reconnect by ..."). */
  async exchangeCodeForLongLivedUserToken(code: string): Promise<LongLivedUserToken> {
    const shortLivedToken = await this.exchangeCodeForToken(code);
    return this.exchangeForLongLivedToken(shortLivedToken);
  }

  private async exchangeCodeForToken(code: string): Promise<string> {
    const params = new URLSearchParams({
      client_id: this.appId,
      client_secret: this.appSecret,
      redirect_uri: this.redirectUri,
      code,
    });
    const response = await fetch(`${this.graphBaseUrl}/oauth/access_token?${params.toString()}`);
    const body = (await response.json()) as AccessTokenResponse;
    if (!response.ok || !body.access_token) {
      throw new ServiceUnavailableException(
        `Meta token exchange failed: ${body.error?.message ?? response.statusText}`,
      );
    }
    return body.access_token;
  }

  private async exchangeForLongLivedToken(shortLivedToken: string): Promise<LongLivedUserToken> {
    const params = new URLSearchParams({
      grant_type: 'fb_exchange_token',
      client_id: this.appId,
      client_secret: this.appSecret,
      fb_exchange_token: shortLivedToken,
    });
    const response = await fetch(`${this.graphBaseUrl}/oauth/access_token?${params.toString()}`);
    const body = (await response.json()) as AccessTokenResponse;
    if (!response.ok || !body.access_token) {
      throw new ServiceUnavailableException(
        `Meta long-lived token exchange failed: ${body.error?.message ?? response.statusText}`,
      );
    }
    return {
      accessToken: body.access_token,
      expiresAt:
        typeof body.expires_in === 'number' && body.expires_in > 0
          ? new Date(Date.now() + body.expires_in * 1000)
          : null,
    };
  }

  /** Pages the authorizing user manages, each carrying its own page access
   * token and (if linked) the Instagram Business account used for publishing. */
  async listConnectedPages(longLivedUserToken: string): Promise<ConnectedPage[]> {
    const params = new URLSearchParams({
      fields: this.instagramEnabled
        ? 'id,name,access_token,instagram_business_account{id,username}'
        : 'id,name,access_token',
      access_token: longLivedUserToken,
    });
    const response = await fetch(`${this.graphBaseUrl}/me/accounts?${params.toString()}`);
    const body = (await response.json()) as PagesResponse;
    if (!response.ok || !body.data) {
      throw new ServiceUnavailableException(
        `Fetching Facebook Pages failed: ${body.error?.message ?? response.statusText}`,
      );
    }

    return body.data.map((page) => ({
      pageId: page.id,
      pageName: page.name,
      pageAccessToken: page.access_token,
      igUserId: page.instagram_business_account?.id,
      igUsername: page.instagram_business_account?.username,
    }));
  }
}

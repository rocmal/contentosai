import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { AuthenticatedUser } from '@common/interfaces/jwt-payload.interface';
import { AuditLogService } from '@modules/audit/application/services/audit-log.service';
import {
  AD_GOAL_SETUP,
  AdGoal,
  callsToActionFor,
  goalFromDestination,
  resultCount,
} from '../../domain/ad-goal';
import { fromMinorUnits, toMinorUnits } from '../../domain/budget';
import {
  AdCopy,
  AdDestination,
  AdMedia,
  buildObjectStorySpec,
  withTrackingTags,
} from '../../domain/creative';
import { isMetaObjectId } from '../../domain/meta-ids';
import {
  AD_CAMPAIGNS_REPOSITORY,
  IAdCampaignsRepository,
} from '../../domain/repositories/ad-campaign-repository.interface';
import { AudienceInput, audienceProblem, buildTargeting } from '../../domain/targeting';
import {
  MetaCampaign,
  MetaCampaignInsight,
  MetaMarketingApiClient,
} from '../../infrastructure/meta-marketing-api.client';
import { adsHttpError } from '../ads-errors';
import { AdMediaService } from './ad-media.service';
import { AdsConnection, AdsConnectionService } from './ads-connection.service';
import { LeadFormsService } from './lead-forms.service';

export const INSIGHT_PERIODS = ['today', 'last_7d', 'last_30d', 'maximum'] as const;
export type InsightPeriod = (typeof INSIGHT_PERIODS)[number];

/** At most this many ads (variants) in one campaign: each is two Facebook calls, and all run in one request. */
export const MAX_AD_VARIANTS = 5;

export interface AdVariantInput extends AdCopy {
  mediaToken: string;
}

export interface CreateCampaignInput {
  name: string;
  goal: AdGoal;
  /** Per day, in the ad account's currency (₹1,000, not paise). */
  dailyBudget: number;
  audience: AudienceInput;
  callToAction?: string;
  leadFormId?: string;
  websiteUrl?: string;
  whatsappGreeting?: string;
  whatsappPrefill?: string;
  /** ISO times; none = starts when it is switched on, runs until paused. */
  startTime?: string;
  endTime?: string;
  ads: AdVariantInput[];
}

export interface CampaignSummary {
  id: string;
  name: string;
  goal: AdGoal | null;
  /** ACTIVE / PAUSED as set; effectiveStatus is what Meta is doing (e.g. IN_PROCESS, WITH_ISSUES, CAMPAIGN_PAUSED). */
  status: string;
  effectiveStatus: string | null;
  /** Per day in the account's currency; null when the budget is split across several ad sets. */
  dailyBudget: number | null;
  currency: string;
  /** Lumora can change the budget (one budget for the whole campaign, or a single ad set). */
  budgetEditable: boolean;
  createdTime: string | null;
  madeInLumora: boolean;
  spend: number;
  impressions: number;
  reach: number;
  clicks: number;
  ctr: number | null;
  results: number | null;
  resultLabel: string | null;
  costPerResult: number | null;
}

function number(value: string | undefined): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Facebook takes start and end times as ISO strings; they must be in the future and in order. */
function scheduleProblem(startTime?: string, endTime?: string): string | null {
  const now = Date.now();
  const start = startTime ? Date.parse(startTime) : now;
  if (Number.isNaN(start)) return 'The start time is not a valid date.';
  if (!endTime) return null;
  const end = Date.parse(endTime);
  if (Number.isNaN(end)) return 'The end time is not a valid date.';
  if (end <= now) return 'The end time has already passed.';
  // Meta wants at least a day of running time for a daily budget.
  if (end - Math.max(start, now) < 24 * 60 * 60 * 1000) {
    return 'Let the campaign run for at least one day.';
  }
  return null;
}

/**
 * Facebook and Instagram campaigns made and run from Lumora: one campaign, one ad set (audience, daily budget,
 * Advantage+ placements) and up to five ads, all in the ad account the workspace chose. Everything is made with
 * the campaign PAUSED, so nothing is spent until someone presses Start (with a confirmation on the page).
 */
@Injectable()
export class AdCampaignsService {
  private readonly logger = new Logger(AdCampaignsService.name);

  constructor(
    private readonly connections: AdsConnectionService,
    private readonly adMedia: AdMediaService,
    private readonly leadForms: LeadFormsService,
    private readonly metaApi: MetaMarketingApiClient,
    private readonly auditLogService: AuditLogService,
    @Inject(AD_CAMPAIGNS_REPOSITORY) private readonly campaigns: IAdCampaignsRepository,
  ) {}

  // --- reading ------------------------------------------------------------------------------------------------

  async list(user: AuthenticatedUser, period: InsightPeriod): Promise<CampaignSummary[]> {
    const connection = await this.connections.requireConnection(user);
    const { adAccountId, currency } = connection.settings;
    let metaCampaigns: MetaCampaign[];
    let insights: MetaCampaignInsight[];
    try {
      [metaCampaigns, insights] = await Promise.all([
        this.metaApi.campaigns(connection.token, adAccountId),
        this.metaApi.campaignInsights(connection.token, adAccountId, period),
      ]);
    } catch (error) {
      throw adsHttpError(error, 'list your campaigns');
    }
    const records = await this.campaigns.listForAccount(connection.workspaceId, adAccountId);
    const recordByMetaId = new Map(records.map((record) => [record.metaCampaignId, record]));
    const insightById = new Map(insights.map((insight) => [insight.campaign_id, insight]));

    return metaCampaigns.map((campaign) => {
      const record = recordByMetaId.get(campaign.id);
      const adSets = campaign.adsets?.data ?? [];
      const goal = record?.goal ?? goalFromDestination(adSets[0]?.destination_type);
      const insight = insightById.get(campaign.id);
      const spend = number(insight?.spend);
      const results = resultCount(insight?.actions, goal);
      const budgetMinor =
        campaign.daily_budget ?? (adSets.length === 1 ? adSets[0].daily_budget : undefined);
      return {
        id: campaign.id,
        name: campaign.name,
        goal,
        status: campaign.status,
        effectiveStatus: campaign.effective_status ?? null,
        dailyBudget: fromMinorUnits(budgetMinor, currency),
        currency,
        budgetEditable:
          !!campaign.daily_budget || (adSets.length === 1 && !!adSets[0].daily_budget),
        createdTime: campaign.created_time ?? null,
        madeInLumora: !!record,
        spend,
        impressions: number(insight?.impressions),
        reach: number(insight?.reach),
        clicks: number(insight?.clicks),
        ctr: insight?.ctr !== undefined ? number(insight.ctr) : null,
        results,
        resultLabel: goal ? AD_GOAL_SETUP[goal].resultLabel : null,
        costPerResult: results ? Math.round((spend / results) * 100) / 100 : null,
      };
    });
  }

  /** The campaign, checked to be in the workspace's ad account (404 otherwise). */
  private async findInAccount(
    connection: AdsConnection,
    campaignId: string,
  ): Promise<MetaCampaign> {
    if (!isMetaObjectId(campaignId)) throw new NotFoundException('Campaign not found.');
    let campaign: MetaCampaign;
    try {
      campaign = await this.metaApi.campaign(connection.token, campaignId);
    } catch (error) {
      // Facebook answers "does not exist" (code 100) for an id in an account the person cannot see.
      throw adsHttpError(error, 'open the campaign');
    }
    if (`act_${campaign.account_id}` !== connection.settings.adAccountId) {
      throw new NotFoundException('Campaign not found in your connected ad account.');
    }
    return campaign;
  }

  // --- creating -----------------------------------------------------------------------------------------------

  private async destinationFor(
    connection: AdsConnection,
    input: CreateCampaignInput,
  ): Promise<{ destination: AdDestination; promotedObject: Record<string, unknown> }> {
    const { settings } = connection;
    const allowed = callsToActionFor(input.goal);
    const callToAction = input.callToAction ?? allowed[0];
    if (!allowed.includes(callToAction)) {
      throw new BadRequestException('That button cannot be used for this kind of ad.');
    }
    const base = {
      goal: input.goal,
      pageId: settings.pageId,
      instagramUserId: settings.instagramUserId,
      callToAction,
    };

    if (input.goal === 'instant_form') {
      if (!input.leadFormId) throw new BadRequestException('Choose the lead form for these ads.');
      const form = await this.leadForms.findOnPage(connection, input.leadFormId);
      if (form.status !== 'ACTIVE') {
        throw new BadRequestException(
          `The lead form "${form.name}" is archived. Choose an active form.`,
        );
      }
      return {
        destination: { ...base, leadFormId: form.id },
        promotedObject: { page_id: settings.pageId },
      };
    }

    if (input.goal === 'whatsapp') {
      const promotedObject: Record<string, unknown> = { page_id: settings.pageId };
      if (settings.whatsappNumber) promotedObject.whatsapp_phone_number = settings.whatsappNumber;
      return {
        destination: {
          ...base,
          whatsappGreeting:
            input.whatsappGreeting?.trim() || 'Hi! Thanks for your message. How can we help?',
          whatsappPrefill:
            input.whatsappPrefill?.trim() || 'Hi, I saw your ad and would like to know more.',
        },
        promotedObject,
      };
    }

    if (!settings.pixelId) {
      throw new BadRequestException(
        'Website ads count leads with your Meta pixel. Choose the pixel in Ads settings first.',
      );
    }
    if (!input.websiteUrl)
      throw new BadRequestException('Add the website page the ads should open.');
    return {
      destination: { ...base, websiteUrl: withTrackingTags(input.websiteUrl, input.name) },
      promotedObject: { pixel_id: settings.pixelId, custom_event_type: 'LEAD' },
    };
  }

  async create(user: AuthenticatedUser, input: CreateCampaignInput): Promise<CampaignSummary> {
    const connection = await this.connections.requireConnection(user);
    const { adAccountId, currency } = connection.settings;
    const goalSetup = AD_GOAL_SETUP[input.goal];

    const audience = audienceProblem(input.audience);
    if (audience) throw new BadRequestException(audience);
    const schedule = scheduleProblem(input.startTime, input.endTime);
    if (schedule) throw new BadRequestException(schedule);
    if (input.ads.length === 0 || input.ads.length > MAX_AD_VARIANTS) {
      throw new BadRequestException(`Add between 1 and ${MAX_AD_VARIANTS} ads.`);
    }
    const dailyBudgetMinor = toMinorUnits(input.dailyBudget, currency);
    if (dailyBudgetMinor < 1) throw new BadRequestException('Set a daily budget.');

    // Everything that can be checked is checked before anything is made on Facebook.
    const { destination, promotedObject } = await this.destinationFor(connection, input);
    const media: { media: AdMedia; mediaAssetId: string }[] = [];
    try {
      for (const ad of input.ads) media.push(await this.adMedia.resolve(connection, ad.mediaToken));
    } catch (error) {
      throw adsHttpError(error, 'use your ad pictures and videos');
    }

    let campaignId: string | null = null;
    const adIds: string[] = [];
    let adSetId: string;
    try {
      campaignId = await this.metaApi.create(connection.token, `${adAccountId}/campaigns`, {
        name: input.name,
        objective: goalSetup.objective,
        status: 'PAUSED',
        buying_type: 'AUCTION',
        special_ad_categories: [],
        // The budget is the ad set's (one ad set per campaign), so there is nothing to share between ad sets.
        is_adset_budget_sharing_enabled: false,
      });
      adSetId = await this.metaApi.create(connection.token, `${adAccountId}/adsets`, {
        name: `${input.name} - audience`,
        campaign_id: campaignId,
        daily_budget: dailyBudgetMinor,
        billing_event: 'IMPRESSIONS',
        optimization_goal: goalSetup.optimizationGoal,
        // "Highest volume": Meta's documented default is a bid cap, which would need a bid amount.
        bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
        destination_type: goalSetup.destinationType,
        promoted_object: promotedObject,
        targeting: buildTargeting(input.audience),
        start_time: input.startTime,
        end_time: input.endTime,
        status: 'ACTIVE',
      });
      for (const [index, ad] of input.ads.entries()) {
        const label = input.ads.length > 1 ? ` - ad ${index + 1}` : ' - ad';
        const creativeId = await this.metaApi.create(
          connection.token,
          `${adAccountId}/adcreatives`,
          {
            name: `${input.name}${label}`,
            object_story_spec: buildObjectStorySpec(
              media[index].media,
              { primaryText: ad.primaryText, headline: ad.headline, description: ad.description },
              destination,
            ),
          },
        );
        adIds.push(
          await this.metaApi.create(connection.token, `${adAccountId}/ads`, {
            name: `${input.name}${label}`,
            adset_id: adSetId,
            creative: { creative_id: creativeId },
            status: 'ACTIVE',
          }),
        );
      }
    } catch (error) {
      if (campaignId) await this.rollBack(connection, campaignId);
      throw adsHttpError(error, 'create the campaign');
    }

    const record = await this.campaigns.create(
      {
        organizationId: connection.organizationId,
        workspaceId: connection.workspaceId,
        adAccountId,
        metaCampaignId: campaignId,
        metaAdSetId: adSetId,
        metaAdIds: adIds,
        name: input.name,
        goal: input.goal,
        dailyBudgetMinor,
        currency,
        leadFormId: destination.leadFormId ?? null,
        websiteUrl: destination.websiteUrl ?? null,
        mediaAssetIds: media.map((item) => item.mediaAssetId),
      },
      user.id,
    );
    await this.auditLogService.record({
      organizationId: connection.organizationId,
      userId: user.id,
      action: 'ads.campaign.created',
      entityType: 'ad_campaign',
      entityId: record.id,
      changes: {
        metaCampaignId: campaignId,
        adAccountId,
        goal: input.goal,
        dailyBudget: input.dailyBudget,
        currency,
        ads: adIds.length,
        status: 'PAUSED',
      },
    });

    return {
      id: campaignId,
      name: input.name,
      goal: input.goal,
      status: 'PAUSED',
      effectiveStatus: 'PAUSED',
      dailyBudget: input.dailyBudget,
      currency,
      budgetEditable: true,
      createdTime: new Date().toISOString(),
      madeInLumora: true,
      spend: 0,
      impressions: 0,
      reach: 0,
      clicks: 0,
      ctr: null,
      results: 0,
      resultLabel: goalSetup.resultLabel,
      costPerResult: null,
    };
  }

  /** A half-made campaign is deleted (with its ad set and ads), so a failure leaves nothing behind in Ads Manager. */
  private async rollBack(connection: AdsConnection, campaignId: string): Promise<void> {
    try {
      await this.metaApi.delete(campaignId, connection.token);
    } catch (err) {
      this.logger.error(
        `Could not delete half-made campaign ${campaignId} in ${connection.settings.adAccountId}: ${(err as Error).message}. It is PAUSED; delete it in Ads Manager.`,
      );
    }
  }

  // --- running ------------------------------------------------------------------------------------------------

  async setStatus(
    user: AuthenticatedUser,
    campaignId: string,
    status: 'ACTIVE' | 'PAUSED',
  ): Promise<{ id: string; status: string }> {
    const connection = await this.connections.requireConnection(user);
    const campaign = await this.findInAccount(connection, campaignId);
    try {
      await this.metaApi.update(connection.token, campaign.id, { status });
    } catch (error) {
      throw adsHttpError(error, status === 'ACTIVE' ? 'start the campaign' : 'pause the campaign');
    }

    const record = (
      await this.campaigns.listForAccount(connection.workspaceId, connection.settings.adAccountId)
    ).find((candidate) => candidate.metaCampaignId === campaign.id);
    if (record && status === 'ACTIVE' && !record.startedAt) {
      await this.campaigns.update(record.id, { startedAt: new Date() }, user.id);
    }
    await this.auditLogService.record({
      organizationId: connection.organizationId,
      userId: user.id,
      action: status === 'ACTIVE' ? 'ads.campaign.started' : 'ads.campaign.paused',
      entityType: 'ad_campaign',
      entityId: record?.id ?? null,
      changes: {
        metaCampaignId: campaign.id,
        name: campaign.name,
        from: campaign.status,
        to: status,
      },
    });
    return { id: campaign.id, status };
  }

  async setDailyBudget(
    user: AuthenticatedUser,
    campaignId: string,
    dailyBudget: number,
  ): Promise<{ id: string; dailyBudget: number }> {
    const connection = await this.connections.requireConnection(user);
    const { currency } = connection.settings;
    const campaign = await this.findInAccount(connection, campaignId);
    const adSets = campaign.adsets?.data ?? [];
    const target = campaign.daily_budget
      ? { id: campaign.id, before: campaign.daily_budget }
      : adSets.length === 1 && adSets[0].daily_budget
        ? { id: adSets[0].id, before: adSets[0].daily_budget }
        : null;
    if (!target) {
      throw new BadRequestException(
        'This campaign splits its budget across several ad sets (or uses a total budget). Change it in Facebook Ads Manager.',
      );
    }
    const dailyBudgetMinor = toMinorUnits(dailyBudget, currency);
    try {
      await this.metaApi.update(connection.token, target.id, { daily_budget: dailyBudgetMinor });
    } catch (error) {
      throw adsHttpError(error, 'change the budget');
    }

    const record = (
      await this.campaigns.listForAccount(connection.workspaceId, connection.settings.adAccountId)
    ).find((candidate) => candidate.metaCampaignId === campaign.id);
    if (record) await this.campaigns.update(record.id, { dailyBudgetMinor }, user.id);
    await this.auditLogService.record({
      organizationId: connection.organizationId,
      userId: user.id,
      action: 'ads.campaign.budget_changed',
      entityType: 'ad_campaign',
      entityId: record?.id ?? null,
      changes: {
        metaCampaignId: campaign.id,
        name: campaign.name,
        from: fromMinorUnits(target.before, currency),
        to: dailyBudget,
        currency,
      },
    });
    return { id: campaign.id, dailyBudget };
  }

  // --- audience search ----------------------------------------------------------------------------------------

  async searchLocations(
    user: AuthenticatedUser,
    query: string,
  ): Promise<{ key: string; type: string; name: string; detail: string }[]> {
    const connection = await this.connections.requireConnection(user);
    try {
      const found = await this.metaApi.searchLocations(connection.token, query);
      return found
        .filter((location) => ['country', 'region', 'city'].includes(location.type))
        .map((location) => ({
          key: location.key,
          type: location.type,
          name: location.name,
          detail: [location.region, location.country_name].filter(Boolean).join(', '),
        }));
    } catch (error) {
      throw adsHttpError(error, 'search places');
    }
  }

  async searchInterests(
    user: AuthenticatedUser,
    query: string,
  ): Promise<{ id: string; name: string; audienceSize: number | null; path: string | null }[]> {
    const connection = await this.connections.requireConnection(user);
    try {
      const found = await this.metaApi.searchInterests(connection.token, query);
      return found.map((interest) => ({
        id: interest.id,
        name: interest.name,
        audienceSize: interest.audience_size_upper_bound ?? null,
        path: interest.path?.slice(0, -1).join(' > ') || null,
      }));
    } catch (error) {
      throw adsHttpError(error, 'search interests');
    }
  }
}

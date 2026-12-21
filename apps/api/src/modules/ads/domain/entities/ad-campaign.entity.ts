import { BaseTenantEntity } from '@shared/domain/base-tenant.entity';
import { AdGoal } from '../ad-goal';

/**
 * A campaign made from Lumora's Ads page. Meta holds the campaign itself (status, spend, results are read from
 * Meta each time); this record says which workspace made it, with what, and when it was first started.
 */
export interface AdCampaignRecord extends BaseTenantEntity {
  /** "act_123..." */
  adAccountId: string;
  metaCampaignId: string;
  metaAdSetId: string;
  metaAdIds: string[];
  name: string;
  goal: AdGoal;
  /** In the currency's smallest unit (paise for INR), as Meta takes it. */
  dailyBudgetMinor: number;
  currency: string;
  leadFormId: string | null;
  websiteUrl: string | null;
  /** Gallery items the ads were made from. */
  mediaAssetIds: string[];
  /** First time someone pressed Start in Lumora; null = never started from here. */
  startedAt: Date | null;
}

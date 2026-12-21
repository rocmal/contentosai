import { IBaseRepository } from '@shared/interfaces/base-repository.interface';
import { AdCampaignRecord } from '../entities/ad-campaign.entity';
import { AdGoal } from '../ad-goal';

export interface CreateAdCampaignData {
  organizationId: string;
  workspaceId: string;
  adAccountId: string;
  metaCampaignId: string;
  metaAdSetId: string;
  metaAdIds: string[];
  name: string;
  goal: AdGoal;
  dailyBudgetMinor: number;
  currency: string;
  leadFormId: string | null;
  websiteUrl: string | null;
  mediaAssetIds: string[];
}

export type UpdateAdCampaignData = Partial<{
  name: string;
  dailyBudgetMinor: number;
  startedAt: Date | null;
}>;

export const AD_CAMPAIGNS_REPOSITORY = Symbol('AD_CAMPAIGNS_REPOSITORY');

export interface IAdCampaignsRepository extends IBaseRepository<
  AdCampaignRecord,
  CreateAdCampaignData,
  UpdateAdCampaignData
> {
  /** Every campaign this workspace made in one ad account (newest first). */
  listForAccount(workspaceId: string, adAccountId: string): Promise<AdCampaignRecord[]>;
}

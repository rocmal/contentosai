import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { BaseRepository } from '@database/repositories/base.repository';
import { AdCampaignRecord } from '../../domain/entities/ad-campaign.entity';
import {
  CreateAdCampaignData,
  IAdCampaignsRepository,
  UpdateAdCampaignData,
} from '../../domain/repositories/ad-campaign-repository.interface';
import { AdCampaignModel } from './ad-campaign.model';

/** MySQL can hand JSON columns back as text; the records always carry arrays. */
function stringArray(value: unknown): string[] {
  const parsed: unknown = typeof value === 'string' ? JSON.parse(value) : value;
  return Array.isArray(parsed) ? parsed.map(String) : [];
}

@Injectable()
export class AdCampaignsRepository
  extends BaseRepository<
    AdCampaignModel,
    AdCampaignRecord,
    CreateAdCampaignData,
    UpdateAdCampaignData
  >
  implements IAdCampaignsRepository
{
  constructor(@InjectModel(AdCampaignModel) model: typeof AdCampaignModel) {
    super(model);
  }

  async listForAccount(workspaceId: string, adAccountId: string): Promise<AdCampaignRecord[]> {
    const rows = await this.model.findAll({
      where: { workspaceId, adAccountId },
      order: [['createdAt', 'DESC']],
      limit: 500,
    });
    return rows.map((row) => this.toEntity(row));
  }

  protected toEntity(instance: AdCampaignModel): AdCampaignRecord {
    const plain = instance.get({ plain: true });
    return {
      id: plain.id,
      organizationId: plain.organizationId,
      workspaceId: plain.workspaceId,
      adAccountId: plain.adAccountId,
      metaCampaignId: plain.metaCampaignId,
      metaAdSetId: plain.metaAdSetId,
      metaAdIds: stringArray(plain.metaAdIds),
      name: plain.name,
      goal: plain.goal,
      dailyBudgetMinor: Number(plain.dailyBudgetMinor),
      currency: plain.currency,
      leadFormId: plain.leadFormId,
      websiteUrl: plain.websiteUrl,
      mediaAssetIds: stringArray(plain.mediaAssetIds),
      startedAt: plain.startedAt,
      createdAt: plain.createdAt,
      updatedAt: plain.updatedAt,
      deletedAt: plain.deletedAt,
      createdBy: plain.createdBy,
      updatedBy: plain.updatedBy,
      version: plain.version,
    };
  }
}

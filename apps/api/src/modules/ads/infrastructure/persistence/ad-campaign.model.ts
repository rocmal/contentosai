import { Column, DataType, ForeignKey, Table } from 'sequelize-typescript';
import { BaseModel } from '@database/base.model';
import { OrganizationModel } from '@modules/organizations/infrastructure/persistence/organization.model';
import { WorkspaceModel } from '@modules/workspaces/infrastructure/persistence/workspace.model';
import { AD_GOALS, AdGoal } from '../../domain/ad-goal';

@Table({ tableName: 'ad_campaigns', version: true })
export class AdCampaignModel extends BaseModel {
  @ForeignKey(() => OrganizationModel)
  @Column({ type: DataType.UUID, allowNull: false })
  declare organizationId: string;

  @ForeignKey(() => WorkspaceModel)
  @Column({ type: DataType.UUID, allowNull: false })
  declare workspaceId: string;

  @Column({ type: DataType.STRING(40), allowNull: false })
  declare adAccountId: string;

  @Column({ type: DataType.STRING(40), allowNull: false })
  declare metaCampaignId: string;

  @Column({ type: DataType.STRING(40), allowNull: false })
  declare metaAdSetId: string;

  @Column({ type: DataType.JSON, allowNull: false })
  declare metaAdIds: string[];

  @Column({ type: DataType.STRING(255), allowNull: false })
  declare name: string;

  @Column({ type: DataType.ENUM(...AD_GOALS), allowNull: false })
  declare goal: AdGoal;

  @Column({ type: DataType.BIGINT, allowNull: false })
  declare dailyBudgetMinor: number;

  @Column({ type: DataType.STRING(3), allowNull: false })
  declare currency: string;

  @Column({ type: DataType.STRING(40), allowNull: true })
  declare leadFormId: string | null;

  @Column({ type: DataType.STRING(2048), allowNull: true })
  declare websiteUrl: string | null;

  @Column({ type: DataType.JSON, allowNull: false })
  declare mediaAssetIds: string[];

  @Column({ type: DataType.DATE, allowNull: true })
  declare startedAt: Date | null;
}

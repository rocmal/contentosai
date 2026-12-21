import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { IntegrationsModule } from '@modules/integrations/integrations.module';
import { MediaModule } from '@modules/media/media.module';
import { StorageModule } from '@modules/storage/storage.module';
import { AuditModule } from '@modules/audit/audit.module';
import { AD_CAMPAIGNS_REPOSITORY } from './domain/repositories/ad-campaign-repository.interface';
import { AdCampaignModel } from './infrastructure/persistence/ad-campaign.model';
import { AdCampaignsRepository } from './infrastructure/persistence/ad-campaigns.repository';
import { MetaMarketingApiClient } from './infrastructure/meta-marketing-api.client';
import { AdsConnectionService } from './application/services/ads-connection.service';
import { AdMediaService } from './application/services/ad-media.service';
import { LeadFormsService } from './application/services/lead-forms.service';
import { AdCampaignsService } from './application/services/ad-campaigns.service';
import { AdsController } from './presentation/ads.controller';

/** Facebook and Instagram ads (Meta Marketing API): the website's Ads page. See docs/META-ADS.md. */
@Module({
  imports: [
    SequelizeModule.forFeature([AdCampaignModel]),
    IntegrationsModule,
    MediaModule,
    StorageModule,
    AuditModule,
  ],
  controllers: [AdsController],
  providers: [
    MetaMarketingApiClient,
    AdsConnectionService,
    AdMediaService,
    LeadFormsService,
    AdCampaignsService,
    { provide: AD_CAMPAIGNS_REPOSITORY, useClass: AdCampaignsRepository },
  ],
})
export class AdsModule {}

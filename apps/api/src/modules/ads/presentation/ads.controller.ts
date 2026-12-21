import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@common/decorators/current-user.decorator';
import { RequirePermissions } from '@common/decorators/permissions.decorator';
import { AuthenticatedUser } from '@common/interfaces/jwt-payload.interface';
import {
  AdsSettingsDto,
  CampaignListQueryDto,
  CreateCampaignDto,
  CreateLeadFormDto,
  DailyBudgetDto,
  LeadsQueryDto,
  MediaTokenDto,
  PrepareMediaDto,
  SearchQueryDto,
} from '../application/dto/ads.dto';
import { AdCampaignsService } from '../application/services/ad-campaigns.service';
import { AdMediaService } from '../application/services/ad-media.service';
import { AdsConnectionService } from '../application/services/ads-connection.service';
import { LeadFormsService } from '../application/services/lead-forms.service';

/**
 * The Ads page: Facebook and Instagram campaigns, Instant Forms and leads, in the workspace's own Meta ad account.
 * Switched on by META_ADS_ENABLED (platform admins always see it). Nothing here spends money by itself: campaigns
 * are made paused, and Start / budget changes are separate, audited actions.
 */
@ApiTags('ads')
@ApiBearerAuth('access-token')
@Controller({ path: 'ads', version: '1' })
export class AdsController {
  constructor(
    private readonly connections: AdsConnectionService,
    private readonly media: AdMediaService,
    private readonly campaigns: AdCampaignsService,
    private readonly leadForms: LeadFormsService,
  ) {}

  @Get('enabled')
  @ApiOperation({ summary: 'Whether the Ads page is switched on for the signed-in person' })
  enabled(@CurrentUser() user: AuthenticatedUser): { enabled: boolean } {
    return { enabled: this.connections.isEnabledFor(user) };
  }

  @Get('status')
  @RequirePermissions('campaigns.read')
  @ApiOperation({ summary: "The workspace's ad account connection and chosen settings" })
  status(@CurrentUser() user: AuthenticatedUser) {
    return this.connections.status(user);
  }

  @Get('connect')
  @RequirePermissions('integrations.create')
  @ApiOperation({ summary: 'Facebook sign-in link that asks for the ads permissions' })
  connect(@CurrentUser() user: AuthenticatedUser): { url: string } {
    return { url: this.connections.connectUrl(user) };
  }

  @Delete('connection')
  @RequirePermissions('integrations.delete')
  @ApiOperation({ summary: 'Disconnect the ad account (the stored sign-in is wiped)' })
  disconnect(@CurrentUser() user: AuthenticatedUser) {
    return this.connections.disconnect(user);
  }

  @Get('funds')
  @RequirePermissions('campaigns.update')
  @ApiOperation({
    summary:
      "The ad account's payment method, spending limit, bill due and lifetime spend (people who can start campaigns)",
  })
  funds(@CurrentUser() user: AuthenticatedUser) {
    return this.connections.funds(user);
  }

  @Get('options')
  @RequirePermissions('campaigns.create')
  @ApiOperation({ summary: 'Ad accounts and Pages the connected person can use' })
  options(@CurrentUser() user: AuthenticatedUser) {
    return this.connections.options(user);
  }

  @Get('accounts/:adAccountId/pixels')
  @RequirePermissions('campaigns.create')
  @ApiOperation({ summary: "An ad account's Meta pixels" })
  pixels(@Param('adAccountId') adAccountId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.connections.pixels(user, adAccountId);
  }

  @Put('settings')
  @RequirePermissions('campaigns.create')
  @ApiOperation({ summary: 'Choose the ad account, Page, pixel and WhatsApp number' })
  saveSettings(@Body() dto: AdsSettingsDto, @CurrentUser() user: AuthenticatedUser) {
    return this.connections.saveSettings(user, dto);
  }

  @Get('targeting/locations')
  @RequirePermissions('campaigns.create')
  @ApiOperation({ summary: "Search places (countries, states, cities) in Meta's list" })
  searchLocations(@Query() query: SearchQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.campaigns.searchLocations(user, query.q);
  }

  @Get('targeting/interests')
  @RequirePermissions('campaigns.create')
  @ApiOperation({ summary: "Search interests in Meta's list" })
  searchInterests(@Query() query: SearchQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.campaigns.searchInterests(user, query.q);
  }

  @Post('media')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @RequirePermissions('campaigns.create')
  @ApiOperation({
    summary: 'Copy a Gallery picture or video into the ad account; answers with a mediaToken',
  })
  prepareMedia(@Body() dto: PrepareMediaDto, @CurrentUser() user: AuthenticatedUser) {
    return this.media.prepare(user, dto.mediaAssetId);
  }

  @Post('media/video-state')
  @HttpCode(200)
  @RequirePermissions('campaigns.create')
  @ApiOperation({ summary: 'Whether Facebook has finished preparing an uploaded video' })
  videoState(@Body() dto: MediaTokenDto, @CurrentUser() user: AuthenticatedUser) {
    return this.media.videoState(user, dto.mediaToken);
  }

  @Get('campaigns')
  @RequirePermissions('campaigns.read')
  @ApiOperation({ summary: 'Campaigns in the ad account, with spend and results for a period' })
  listCampaigns(@Query() query: CampaignListQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.campaigns.list(user, query.period);
  }

  @Post('campaigns')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @RequirePermissions('campaigns.create')
  @ApiOperation({ summary: 'Create a campaign, its audience and ads - paused until Start' })
  createCampaign(@Body() dto: CreateCampaignDto, @CurrentUser() user: AuthenticatedUser) {
    return this.campaigns.create(user, dto);
  }

  @Post('campaigns/:campaignId/start')
  @HttpCode(200)
  @RequirePermissions('campaigns.update')
  @ApiOperation({ summary: 'Start (or resume) a campaign: it begins spending its budget' })
  start(@Param('campaignId') campaignId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.campaigns.setStatus(user, campaignId, 'ACTIVE');
  }

  @Post('campaigns/:campaignId/pause')
  @HttpCode(200)
  @RequirePermissions('campaigns.update')
  @ApiOperation({ summary: 'Pause a campaign' })
  pause(@Param('campaignId') campaignId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.campaigns.setStatus(user, campaignId, 'PAUSED');
  }

  @Patch('campaigns/:campaignId/budget')
  @RequirePermissions('campaigns.update')
  @ApiOperation({ summary: "Change a campaign's daily budget" })
  setBudget(
    @Param('campaignId') campaignId: string,
    @Body() dto: DailyBudgetDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.campaigns.setDailyBudget(user, campaignId, dto.dailyBudget);
  }

  @Get('lead-forms')
  @RequirePermissions('campaigns.read')
  @ApiOperation({ summary: "The connected Page's Instant Forms" })
  listLeadForms(@CurrentUser() user: AuthenticatedUser) {
    return this.leadForms.list(user);
  }

  @Post('lead-forms')
  @RequirePermissions('campaigns.create')
  @ApiOperation({ summary: 'Create an Instant Form on the connected Page' })
  createLeadForm(@Body() dto: CreateLeadFormDto, @CurrentUser() user: AuthenticatedUser) {
    return this.leadForms.create(user, dto);
  }

  @Get('lead-forms/:formId/leads')
  @RequirePermissions('campaigns.read')
  @ApiOperation({ summary: "A form's leads, read live from Facebook (never stored by Lumora)" })
  leads(
    @Param('formId') formId: string,
    @Query() query: LeadsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.leadForms.leads(user, formId, query.after);
  }
}

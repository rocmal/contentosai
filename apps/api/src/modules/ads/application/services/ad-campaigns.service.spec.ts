import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { AuthenticatedUser } from '@common/interfaces/jwt-payload.interface';
import { AuditLogService } from '@modules/audit/application/services/audit-log.service';
import { IAdCampaignsRepository } from '../../domain/repositories/ad-campaign-repository.interface';
import {
  MetaApiError,
  MetaMarketingApiClient,
} from '../../infrastructure/meta-marketing-api.client';
import { adsHttpError } from '../ads-errors';
import { AdCampaignsService, CreateCampaignInput } from './ad-campaigns.service';
import { AdMediaService } from './ad-media.service';
import { AdsConnection, AdsConnectionService } from './ads-connection.service';
import { LeadFormsService } from './lead-forms.service';

const user = { id: 'u1', organizationId: 'o1', workspaceId: 'w1' } as AuthenticatedUser;

const connection: AdsConnection = {
  organizationId: 'o1',
  workspaceId: 'w1',
  token: 'user-token',
  settings: {
    adAccountId: 'act_555',
    adAccountName: 'Aradhya',
    currency: 'INR',
    timeZone: 'Asia/Kolkata',
    pageId: '111',
    pageName: 'Page',
    instagramUserId: null,
    instagramUsername: null,
    pixelId: null,
    pixelName: null,
    whatsappNumber: null,
  },
};

const input = (overrides: Partial<CreateCampaignInput> = {}): CreateCampaignInput => ({
  name: 'Distributor leads',
  goal: 'instant_form',
  dailyBudget: 1000,
  leadFormId: '777',
  audience: {
    locations: [{ key: '1001', type: 'region', name: 'Punjab' }],
    ageMin: 25,
    ageMax: 55,
    interests: [],
    advantageAudience: true,
  },
  ads: [
    { mediaToken: 't1', primaryText: 'Text one', headline: 'Head one' },
    { mediaToken: 't2', primaryText: 'Text two', headline: 'Head two' },
  ],
  ...overrides,
});

function setup() {
  let next = 0;
  const metaApi = {
    create: jest.fn().mockImplementation(() => Promise.resolve(`id${(next += 1)}`)),
    delete: jest.fn().mockResolvedValue(undefined),
    update: jest.fn().mockResolvedValue(undefined),
    campaign: jest.fn(),
  };
  const campaigns = {
    create: jest
      .fn()
      .mockImplementation((data: object) => Promise.resolve({ id: 'rec1', ...data })),
    update: jest.fn().mockResolvedValue({}),
    listForAccount: jest.fn().mockResolvedValue([]),
  };
  const audit = { record: jest.fn().mockResolvedValue({}) };
  const service = new AdCampaignsService(
    {
      requireConnection: jest.fn().mockResolvedValue(connection),
    } as unknown as AdsConnectionService,
    {
      resolve: jest.fn().mockImplementation((_c: AdsConnection, token: string) =>
        Promise.resolve({
          media: { kind: 'image', imageHash: `hash-${token}` },
          mediaAssetId: `asset-${token}`,
        }),
      ),
    } as unknown as AdMediaService,
    {
      findOnPage: jest.fn().mockResolvedValue({ id: '777', name: 'Form', status: 'ACTIVE' }),
    } as unknown as LeadFormsService,
    metaApi as unknown as MetaMarketingApiClient,
    audit as unknown as AuditLogService,
    campaigns as unknown as IAdCampaignsRepository,
  );
  return { service, metaApi, campaigns, audit };
}

describe('AdCampaignsService.create', () => {
  it('makes a paused campaign, one ad set and an ad per variant, then records it', async () => {
    const { service, metaApi, campaigns, audit } = setup();
    const created = await service.create(user, input());

    const calls = metaApi.create.mock.calls as [string, string, Record<string, unknown>][];
    expect(calls.map(([, edge]) => edge)).toEqual([
      'act_555/campaigns',
      'act_555/adsets',
      'act_555/adcreatives',
      'act_555/ads',
      'act_555/adcreatives',
      'act_555/ads',
    ]);
    expect(calls[0][2]).toMatchObject({
      objective: 'OUTCOME_LEADS',
      status: 'PAUSED',
      special_ad_categories: [],
    });
    expect(calls[1][2]).toMatchObject({
      campaign_id: 'id1',
      daily_budget: 100000,
      optimization_goal: 'LEAD_GENERATION',
      destination_type: 'ON_AD',
      bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
      promoted_object: { page_id: '111' },
    });
    expect(calls[3][2]).toMatchObject({ adset_id: 'id2', creative: { creative_id: 'id3' } });

    expect(campaigns.create).toHaveBeenCalledWith(
      expect.objectContaining({
        metaCampaignId: 'id1',
        metaAdSetId: 'id2',
        metaAdIds: ['id4', 'id6'],
        dailyBudgetMinor: 100000,
        leadFormId: '777',
        mediaAssetIds: ['asset-t1', 'asset-t2'],
      }),
      'u1',
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ads.campaign.created' }),
    );
    expect(created).toMatchObject({ id: 'id1', status: 'PAUSED', dailyBudget: 1000 });
  });

  it('deletes the half-made campaign when an ad fails, and saves nothing', async () => {
    const { service, metaApi, campaigns } = setup();
    metaApi.create
      .mockResolvedValueOnce('c1')
      .mockResolvedValueOnce('s1')
      .mockRejectedValueOnce(
        new MetaApiError(
          'bad',
          400,
          100,
          1,
          'Image too small',
          'Use a picture at least 600 px wide.',
        ),
      );

    await expect(service.create(user, input())).rejects.toThrow(
      'Facebook did not create the campaign. Image too small: Use a picture at least 600 px wide.',
    );
    expect(metaApi.delete).toHaveBeenCalledWith('c1', 'user-token');
    expect(campaigns.create).not.toHaveBeenCalled();
  });

  it('checks everything before making anything on Facebook', async () => {
    const { service, metaApi } = setup();
    await expect(
      service.create(user, input({ audience: { ...input().audience, locations: [] } })),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.create(user, input({ goal: 'website' }))).rejects.toThrow(/pixel/);
    await expect(service.create(user, input({ callToAction: 'SHOP_NOW' }))).rejects.toThrow(
      /button cannot be used/,
    );
    expect(metaApi.create).not.toHaveBeenCalled();
  });
});

describe('AdCampaignsService.setStatus', () => {
  it('refuses a campaign from another ad account', async () => {
    const { service, metaApi } = setup();
    metaApi.campaign.mockResolvedValue({
      id: '9',
      account_id: '999',
      name: 'Other',
      status: 'PAUSED',
    });
    await expect(service.setStatus(user, '9', 'ACTIVE')).rejects.toBeInstanceOf(NotFoundException);
    expect(metaApi.update).not.toHaveBeenCalled();
  });

  it('refuses an id that is not a plain number', async () => {
    const { service, metaApi } = setup();
    await expect(service.setStatus(user, '9/ads', 'ACTIVE')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(metaApi.campaign).not.toHaveBeenCalled();
  });

  it('starts a campaign in the account and records when it was first started', async () => {
    const { service, metaApi, campaigns, audit } = setup();
    metaApi.campaign.mockResolvedValue({
      id: '9',
      account_id: '555',
      name: 'Mine',
      status: 'PAUSED',
    });
    campaigns.listForAccount.mockResolvedValue([
      { id: 'rec9', metaCampaignId: '9', startedAt: null },
    ]);

    await expect(service.setStatus(user, '9', 'ACTIVE')).resolves.toEqual({
      id: '9',
      status: 'ACTIVE',
    });
    expect(metaApi.update).toHaveBeenCalledWith('user-token', '9', { status: 'ACTIVE' });
    expect(campaigns.update).toHaveBeenCalledWith('rec9', { startedAt: expect.any(Date) }, 'u1');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ads.campaign.started', entityId: 'rec9' }),
    );
  });
});

describe('AdCampaignsService.setDailyBudget', () => {
  it("changes the single ad set's budget in paise", async () => {
    const { service, metaApi } = setup();
    metaApi.campaign.mockResolvedValue({
      id: '9',
      account_id: '555',
      name: 'Mine',
      status: 'ACTIVE',
      adsets: { data: [{ id: '91', daily_budget: '100000' }] },
    });
    await service.setDailyBudget(user, '9', 1500);
    expect(metaApi.update).toHaveBeenCalledWith('user-token', '91', { daily_budget: 150000 });
  });

  it('leaves budgets split across ad sets to Ads Manager', async () => {
    const { service, metaApi } = setup();
    metaApi.campaign.mockResolvedValue({
      id: '9',
      account_id: '555',
      name: 'Mine',
      status: 'ACTIVE',
      adsets: {
        data: [
          { id: '91', daily_budget: '100' },
          { id: '92', daily_budget: '100' },
        ],
      },
    });
    await expect(service.setDailyBudget(user, '9', 1500)).rejects.toThrow(/Ads Manager/);
    expect(metaApi.update).not.toHaveBeenCalled();
  });
});

describe('adsHttpError', () => {
  it('asks to reconnect when the sign-in expired, without a 401', () => {
    expect(adsHttpError(new MetaApiError('x', 400, 190), 'list')).toBeInstanceOf(ConflictException);
  });

  it('explains missing permissions plainly', () => {
    const error = adsHttpError(new MetaApiError('(#200) no', 403, 200), 'create the campaign');
    expect(error).toBeInstanceOf(ForbiddenException);
    expect(error.message).not.toContain('#200');
  });

  it("never shows Meta's developer message", () => {
    const error = adsHttpError(
      new MetaApiError('Invalid parameter (internal detail)', 400, 100),
      'x',
    );
    expect(error.message).not.toContain('internal detail');
    expect(error.getStatus()).toBe(503);
  });

  it('says when Facebook is limiting calls', () => {
    expect(adsHttpError(new MetaApiError('x', 400, 17), 'x').getStatus()).toBe(429);
  });
});

import { createHmac } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { MetaApiError, MetaMarketingApiClient } from './meta-marketing-api.client';

describe('MetaMarketingApiClient', () => {
  const config = {
    get: (key: string) => ({ 'meta.adsApiVersion': 'v27.0', 'meta.appSecret': 'app-secret' })[key],
  } as unknown as ConfigService;
  const client = new MetaMarketingApiClient(config);
  const fetchMock = jest.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  const answer = (status: number, body: unknown) =>
    Promise.resolve({
      ok: status < 400,
      status,
      statusText: '',
      json: () => Promise.resolve(body),
    });

  it('posts form fields, objects as JSON, with the appsecret_proof', async () => {
    fetchMock.mockReturnValue(answer(200, { id: '42' }));
    await expect(
      client.create('tok', 'act_1/campaigns', {
        name: 'X',
        special_ad_categories: [],
        targeting: { age_min: 25 },
        is_adset_budget_sharing_enabled: false,
        start_time: undefined,
      }),
    ).resolves.toBe('42');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://graph.facebook.com/v27.0/act_1/campaigns');
    expect(init.method).toBe('POST');
    const body = init.body as URLSearchParams;
    expect(body.get('special_ad_categories')).toBe('[]');
    expect(body.get('targeting')).toBe('{"age_min":25}');
    expect(body.get('is_adset_budget_sharing_enabled')).toBe('false');
    expect(body.has('start_time')).toBe(false);
    expect(body.get('appsecret_proof')).toBe(
      createHmac('sha256', 'app-secret').update('tok').digest('hex'),
    );
  });

  it("turns Meta's error into a MetaApiError carrying the advertiser wording", async () => {
    fetchMock.mockReturnValue(
      answer(400, {
        error: {
          message: 'Invalid parameter',
          code: 100,
          error_subcode: 1885183,
          error_user_title: 'Budget too low',
          error_user_msg: 'Raise the daily budget to at least ₹89.',
        },
      }),
    );
    const failure = client.update('tok', '9', { daily_budget: 100 });
    await expect(failure).rejects.toBeInstanceOf(MetaApiError);
    await expect(failure).rejects.toMatchObject({
      code: 100,
      userTitle: 'Budget too low',
      userMessage: 'Raise the daily budget to at least ₹89.',
    });
  });

  it('says plainly when Facebook cannot be reached', async () => {
    fetchMock.mockRejectedValue(new Error('ENOTFOUND'));
    await expect(client.me('tok')).rejects.toMatchObject({ httpStatus: 503 });
  });
});

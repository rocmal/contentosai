import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'crypto';
import { AdAccountMoneyFields } from '../domain/funds';

/** One Graph API error, as Meta returns it. error_user_title / error_user_msg are Meta's wording meant for people. */
interface GraphError {
  message?: string;
  type?: string;
  code?: number;
  error_subcode?: number;
  error_user_title?: string;
  error_user_msg?: string;
  fbtrace_id?: string;
}

export class MetaApiError extends Error {
  constructor(
    message: string,
    readonly httpStatus: number,
    readonly code?: number,
    readonly subcode?: number,
    readonly userTitle?: string,
    readonly userMessage?: string,
  ) {
    super(message);
    this.name = 'MetaApiError';
  }

  /** The person's Facebook sign-in no longer works (expired, changed password, removed the app). */
  get isExpiredLogin(): boolean {
    return this.code === 190;
  }

  /** The sign-in lacks a permission, or the person is not allowed on that ad account or Page. */
  get isPermission(): boolean {
    return this.code === 10 || (this.code !== undefined && this.code >= 200 && this.code <= 299);
  }

  get isRateLimited(): boolean {
    return [4, 17, 32, 613, 80000, 80003, 80004, 80005].includes(this.code ?? -1);
  }
}

export interface GraphList<T> {
  data: T[];
  paging?: { cursors?: { before?: string; after?: string }; next?: string };
}

export interface MetaAdAccount {
  id: string;
  account_id: string;
  name: string;
  currency: string;
  account_status: number;
  timezone_name?: string;
  min_daily_budget?: number;
  business?: { id: string; name: string };
}

export interface MetaPage {
  id: string;
  name: string;
  tasks?: string[];
  instagram_business_account?: { id: string; username?: string };
}

export interface MetaPixel {
  id: string;
  name: string;
}

export interface MetaLocation {
  key: string;
  name: string;
  type: string;
  country_code?: string;
  country_name?: string;
  region?: string;
}

export interface MetaInterest {
  id: string;
  name: string;
  path?: string[];
  audience_size_lower_bound?: number;
  audience_size_upper_bound?: number;
}

export interface MetaAdSetSummary {
  id: string;
  daily_budget?: string;
  destination_type?: string;
  effective_status?: string;
}

export interface MetaCampaign {
  id: string;
  account_id?: string;
  name: string;
  objective?: string;
  status: string;
  effective_status?: string;
  daily_budget?: string;
  created_time?: string;
  adsets?: GraphList<MetaAdSetSummary>;
}

export interface MetaCampaignInsight {
  campaign_id: string;
  spend?: string;
  impressions?: string;
  reach?: string;
  clicks?: string;
  ctr?: string;
  actions?: { action_type: string; value: string }[];
}

export interface MetaLeadForm {
  id: string;
  name: string;
  status?: string;
  leads_count?: number;
  created_time?: string;
}

export interface MetaLead {
  id: string;
  created_time: string;
  ad_id?: string;
  form_id?: string;
  field_data?: { name: string; values: string[] }[];
}

/** Graph parameters: objects and arrays are sent as JSON text, undefined and null are left out. */
type GraphParams = Record<string, unknown>;

const CALL_TIMEOUT_MS = 30_000;
const UPLOAD_TIMEOUT_MS = 50_000;

/**
 * Meta's Marketing API (ads, Instant Forms, leads) for the Ads page, at its own version (META_ADS_API_VERSION,
 * default v27.0). Every call signs the token with appsecret_proof. Calls throw MetaApiError; the services turn it
 * into words for the person and log Meta's own text.
 */
@Injectable()
export class MetaMarketingApiClient {
  private readonly logger = new Logger(MetaMarketingApiClient.name);

  constructor(private readonly configService: ConfigService) {}

  private get version(): string {
    return this.configService.get<string>('meta.adsApiVersion') || 'v27.0';
  }

  private get appSecret(): string {
    return this.configService.get<string>('meta.appSecret') ?? '';
  }

  private url(path: string, host = 'graph.facebook.com'): string {
    return `https://${host}/${this.version}/${path.replace(/^\//, '')}`;
  }

  private authParams(token: string): Record<string, string> {
    const params: Record<string, string> = { access_token: token };
    if (this.appSecret) {
      params.appsecret_proof = createHmac('sha256', this.appSecret).update(token).digest('hex');
    }
    return params;
  }

  private static encode(params: GraphParams): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null) continue;
      out[key] = typeof value === 'string' ? value : JSON.stringify(value);
    }
    return out;
  }

  private async send<T>(
    method: string,
    url: string,
    init: RequestInit,
    timeoutMs: number,
  ): Promise<T> {
    let response: Response;
    try {
      response = await fetch(url, { ...init, method, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      throw new MetaApiError(`Could not reach Facebook: ${(err as Error).message}`, 503);
    }
    const body = (await response.json().catch(() => null)) as (T & { error?: GraphError }) | null;
    if (!response.ok || !body || body.error) {
      const error = body?.error;
      const where = url.split('?')[0].replace(/\/v\d+\.\d+\//, '/');
      this.logger.warn(
        `Meta ${method} ${where} failed (${response.status}): code ${error?.code ?? '-'}/${error?.error_subcode ?? '-'} ${error?.message ?? response.statusText}${error?.error_user_msg ? ` | ${error.error_user_title ?? ''}: ${error.error_user_msg}` : ''} trace ${error?.fbtrace_id ?? '-'}`,
      );
      throw new MetaApiError(
        error?.message ?? `Facebook answered ${response.status}`,
        response.status,
        error?.code,
        error?.error_subcode,
        error?.error_user_title,
        error?.error_user_msg,
      );
    }
    return body;
  }

  async get<T>(path: string, token: string, params: GraphParams = {}): Promise<T> {
    const query = new URLSearchParams({
      ...MetaMarketingApiClient.encode(params),
      ...this.authParams(token),
    });
    return this.send<T>('GET', `${this.url(path)}?${query.toString()}`, {}, CALL_TIMEOUT_MS);
  }

  async post<T>(path: string, token: string, params: GraphParams): Promise<T> {
    const body = new URLSearchParams({
      ...MetaMarketingApiClient.encode(params),
      ...this.authParams(token),
    });
    return this.send<T>('POST', this.url(path), { body }, CALL_TIMEOUT_MS);
  }

  async delete(path: string, token: string): Promise<void> {
    const query = new URLSearchParams(this.authParams(token));
    await this.send<{ success?: boolean }>(
      'DELETE',
      `${this.url(path)}?${query.toString()}`,
      {},
      CALL_TIMEOUT_MS,
    );
  }

  // --- the person and what they can advertise with -------------------------------------------------------------

  me(token: string): Promise<{ id: string; name?: string }> {
    return this.get('me', token, { fields: 'id,name' });
  }

  async adAccounts(token: string): Promise<MetaAdAccount[]> {
    const list = await this.get<GraphList<MetaAdAccount>>('me/adaccounts', token, {
      fields: 'id,account_id,name,currency,account_status,timezone_name,business{id,name}',
      limit: 100,
    });
    return list.data;
  }

  adAccount(token: string, adAccountId: string): Promise<MetaAdAccount> {
    return this.get(adAccountId, token, {
      fields: 'id,account_id,name,currency,account_status,timezone_name,min_daily_budget',
    });
  }

  /** Money fields of the ad account (see domain/funds.ts for what each means). */
  adAccountMoney(token: string, adAccountId: string): Promise<AdAccountMoneyFields> {
    return this.get(adAccountId, token, {
      fields:
        'currency,account_status,disable_reason,balance,amount_spent,spend_cap,is_prepay_account',
    });
  }

  /** "How the payment method is shown" by Facebook. Needs the MANAGE task on the account, so it is asked for on
   * its own: without it, the rest of the money panel still works. */
  async paymentMethodText(token: string, adAccountId: string): Promise<string | null> {
    const account = await this.get<{ funding_source_details?: { display_string?: string } }>(
      adAccountId,
      token,
      { fields: 'funding_source_details' },
    );
    return account.funding_source_details?.display_string ?? null;
  }

  /** Everything the ad account has spent, in whole currency (insights' unit), over Meta's longest period. */
  async lifetimeSpend(token: string, adAccountId: string): Promise<number | null> {
    const list = await this.get<GraphList<{ spend?: string }>>(`${adAccountId}/insights`, token, {
      fields: 'spend',
      date_preset: 'maximum',
    });
    const spend = Number(list.data[0]?.spend ?? 0);
    return Number.isFinite(spend) ? spend : null;
  }

  async pages(token: string): Promise<MetaPage[]> {
    const list = await this.get<GraphList<MetaPage>>('me/accounts', token, {
      fields: 'id,name,tasks,instagram_business_account{id,username}',
      limit: 100,
    });
    return list.data;
  }

  /** The Page's own token (Instant Forms and leads need it), fetched when needed rather than stored. */
  async pageToken(token: string, pageId: string): Promise<string> {
    const page = await this.get<{ access_token?: string }>(pageId, token, {
      fields: 'access_token',
    });
    if (!page.access_token) {
      throw new MetaApiError('No Page token in the answer', 403, 200);
    }
    return page.access_token;
  }

  async pixels(token: string, adAccountId: string): Promise<MetaPixel[]> {
    const list = await this.get<GraphList<MetaPixel>>(`${adAccountId}/adspixels`, token, {
      fields: 'id,name',
      limit: 50,
    });
    return list.data;
  }

  // --- audience search ---------------------------------------------------------------------------------------

  async searchLocations(token: string, query: string): Promise<MetaLocation[]> {
    const list = await this.get<GraphList<MetaLocation>>('search', token, {
      type: 'adgeolocation',
      q: query,
      location_types: ['country', 'region', 'city'],
      limit: 12,
    });
    return list.data;
  }

  async searchInterests(token: string, query: string): Promise<MetaInterest[]> {
    const list = await this.get<GraphList<MetaInterest>>('search', token, {
      type: 'adinterest',
      q: query,
      limit: 15,
    });
    return list.data;
  }

  // --- pictures and videos -----------------------------------------------------------------------------------

  /** Adds a picture to the ad account's library; answers with its hash, which ads refer to. */
  async uploadImage(token: string, adAccountId: string, bytes: Buffer): Promise<string> {
    const form = new FormData();
    form.set('bytes', bytes.toString('base64'));
    for (const [key, value] of Object.entries(this.authParams(token))) form.set(key, value);
    const answer = await this.send<{ images?: Record<string, { hash?: string }> }>(
      'POST',
      this.url(`${adAccountId}/adimages`),
      { body: form },
      UPLOAD_TIMEOUT_MS,
    );
    const hash = Object.values(answer.images ?? {})[0]?.hash;
    if (!hash) throw new MetaApiError('No image hash in the answer', 502);
    return hash;
  }

  /** Adds a video to the ad account; Facebook then prepares it, which can take a few minutes (videoState). */
  async uploadVideo(
    token: string,
    adAccountId: string,
    bytes: Buffer,
    fileName: string,
    mimeType: string,
  ): Promise<string> {
    const form = new FormData();
    form.set('source', new Blob([new Uint8Array(bytes)], { type: mimeType }), fileName);
    form.set('name', fileName.slice(0, 250));
    for (const [key, value] of Object.entries(this.authParams(token))) form.set(key, value);
    const answer = await this.send<{ id?: string }>(
      'POST',
      this.url(`${adAccountId}/advideos`, 'graph-video.facebook.com'),
      { body: form },
      UPLOAD_TIMEOUT_MS,
    );
    if (!answer.id) throw new MetaApiError('No video id in the answer', 502);
    return answer.id;
  }

  /** "ready", "processing" or "error" (Meta's video_status), and the picture to show before the video plays. */
  async videoState(
    token: string,
    videoId: string,
  ): Promise<{ status: string; thumbnailUrl: string | null }> {
    const video = await this.get<{ status?: { video_status?: string } }>(videoId, token, {
      fields: 'status',
    });
    const status = video.status?.video_status ?? 'processing';
    if (status !== 'ready') return { status, thumbnailUrl: null };
    const thumbnails = await this.get<GraphList<{ uri?: string; is_preferred?: boolean }>>(
      `${videoId}/thumbnails`,
      token,
      { fields: 'uri,is_preferred' },
    );
    const preferred =
      thumbnails.data.find((thumbnail) => thumbnail.is_preferred) ?? thumbnails.data[0];
    return { status, thumbnailUrl: preferred?.uri ?? null };
  }

  // --- campaigns ------------------------------------------------------------------------------------------------

  async create(token: string, edge: string, params: GraphParams): Promise<string> {
    const answer = await this.post<{ id?: string }>(edge, token, params);
    if (!answer.id) throw new MetaApiError(`No id in the answer from ${edge}`, 502);
    return answer.id;
  }

  async campaigns(token: string, adAccountId: string): Promise<MetaCampaign[]> {
    const list = await this.get<GraphList<MetaCampaign>>(`${adAccountId}/campaigns`, token, {
      fields:
        'id,name,objective,status,effective_status,daily_budget,created_time,adsets.limit(10){id,daily_budget,destination_type,effective_status}',
      limit: 50,
    });
    return list.data;
  }

  campaign(token: string, campaignId: string): Promise<MetaCampaign> {
    return this.get(campaignId, token, {
      fields:
        'id,account_id,name,status,effective_status,daily_budget,adsets.limit(10){id,daily_budget,destination_type,effective_status}',
    });
  }

  /** Spend and results per campaign over a period, in one call for the whole ad account. */
  async campaignInsights(
    token: string,
    adAccountId: string,
    datePreset: string,
  ): Promise<MetaCampaignInsight[]> {
    const list = await this.get<GraphList<MetaCampaignInsight>>(`${adAccountId}/insights`, token, {
      level: 'campaign',
      fields: 'campaign_id,spend,impressions,reach,clicks,ctr,actions',
      date_preset: datePreset,
      limit: 200,
    });
    return list.data;
  }

  async update(token: string, objectId: string, params: GraphParams): Promise<void> {
    await this.post<{ success?: boolean }>(objectId, token, params);
  }

  // --- Instant Forms and leads (Page token) ------------------------------------------------------------------

  async leadForms(pageToken: string, pageId: string): Promise<MetaLeadForm[]> {
    const list = await this.get<GraphList<MetaLeadForm>>(`${pageId}/leadgen_forms`, pageToken, {
      fields: 'id,name,status,leads_count,created_time',
      limit: 100,
    });
    return list.data;
  }

  leads(pageToken: string, formId: string, after?: string): Promise<GraphList<MetaLead>> {
    return this.get(`${formId}/leads`, pageToken, {
      fields: 'id,created_time,ad_id,form_id,field_data',
      limit: 50,
      after,
    });
  }
}

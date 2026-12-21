import { useEffect, useState } from 'react';
import { apiRequest } from './api';

/** The Ads page's calls (apps/api/src/modules/ads; guide: docs/META-ADS.md). */

export type AdGoal = 'instant_form' | 'whatsapp' | 'website';
export type InsightPeriod = 'today' | 'last_7d' | 'last_30d' | 'maximum';

export interface AdsSettings {
  adAccountId: string;
  adAccountName: string;
  currency: string;
  timeZone: string | null;
  pageId: string;
  pageName: string;
  instagramUserId: string | null;
  instagramUsername: string | null;
  pixelId: string | null;
  pixelName: string | null;
  whatsappNumber: string | null;
}

export interface AdsStatus {
  enabled: boolean;
  available: boolean;
  connected: boolean;
  expired: boolean;
  expiresAt: string | null;
  facebookName: string | null;
  settings: AdsSettings | null;
}

export interface AdsAccountOption {
  id: string;
  name: string;
  currency: string;
  active: boolean;
  business: string | null;
}

export interface AdsPageOption {
  id: string;
  name: string;
  canAdvertise: boolean;
  instagram: { id: string; username: string | null } | null;
}

export interface AdsLocation {
  key: string;
  type: 'country' | 'region' | 'city';
  name: string;
  detail?: string;
  radiusKm?: number;
}

export interface AdsInterest {
  id: string;
  name: string;
  audienceSize?: number | null;
  path?: string | null;
}

export interface AdsAudience {
  locations: AdsLocation[];
  ageMin: number;
  ageMax: number;
  interests: AdsInterest[];
  advantageAudience: boolean;
}

export interface PreparedAdMedia {
  mediaToken: string;
  mediaAssetId: string;
  kind: 'image' | 'video';
  ready: boolean;
}

export interface AdVariant {
  mediaToken: string;
  primaryText: string;
  headline: string;
  description?: string;
}

export interface CreateCampaignRequest {
  name: string;
  goal: AdGoal;
  dailyBudget: number;
  audience: AdsAudience;
  callToAction?: string;
  leadFormId?: string;
  websiteUrl?: string;
  whatsappGreeting?: string;
  whatsappPrefill?: string;
  startTime?: string;
  endTime?: string;
  ads: AdVariant[];
}

export interface CampaignSummary {
  id: string;
  name: string;
  goal: AdGoal | null;
  status: string;
  effectiveStatus: string | null;
  dailyBudget: number | null;
  currency: string;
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

export interface LeadFormSummary {
  id: string;
  name: string;
  status: string;
  leadsCount: number | null;
  createdTime: string | null;
}

export type LeadQuestionType =
  | 'FULL_NAME'
  | 'PHONE'
  | 'EMAIL'
  | 'WHATSAPP_NUMBER'
  | 'CITY'
  | 'STATE'
  | 'COMPANY_NAME'
  | 'JOB_TITLE'
  | 'CUSTOM';

export interface LeadQuestion {
  type: LeadQuestionType;
  label?: string;
  options?: string[];
}

export interface CreateLeadFormRequest {
  name: string;
  questions: LeadQuestion[];
  privacyPolicyUrl: string;
  privacyPolicyText?: string;
  headline?: string;
  thankYouTitle: string;
  thankYouBody?: string;
  thankYouButton: 'website' | 'call';
  thankYouWebsiteUrl?: string;
  thankYouPhone?: string;
  higherIntent: boolean;
  locale: 'EN_US' | 'EN_GB' | 'HI_IN';
}

export interface LeadRow {
  id: string;
  createdTime: string;
  adId: string | null;
  answers: { question: string; answer: string }[];
}

const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) });

export const getAdsEnabled = () => apiRequest<{ enabled: boolean }>('/ads/enabled');
export const getAdsStatus = () => apiRequest<AdsStatus>('/ads/status');
export const getAdsConnectUrl = () => apiRequest<{ url: string }>('/ads/connect');
export const disconnectAds = () => apiRequest<{ disconnected: boolean }>('/ads/connection', { method: 'DELETE' });
export const getAdsOptions = () =>
  apiRequest<{ adAccounts: AdsAccountOption[]; pages: AdsPageOption[] }>('/ads/options');
export const getAdsPixels = (adAccountId: string) =>
  apiRequest<{ id: string; name: string }[]>(`/ads/accounts/${encodeURIComponent(adAccountId)}/pixels`);
export const saveAdsSettings = (choice: {
  adAccountId: string;
  pageId: string;
  pixelId?: string;
  whatsappNumber?: string;
}) => apiRequest<AdsSettings>('/ads/settings', { method: 'PUT', ...json(choice) });

export const searchAdLocations = (q: string) =>
  apiRequest<AdsLocation[]>(`/ads/targeting/locations?q=${encodeURIComponent(q)}`);
export const searchAdInterests = (q: string) =>
  apiRequest<AdsInterest[]>(`/ads/targeting/interests?q=${encodeURIComponent(q)}`);

export const prepareAdMedia = (mediaAssetId: string) =>
  apiRequest<PreparedAdMedia>('/ads/media', { method: 'POST', ...json({ mediaAssetId }) });
export const getAdVideoState = (mediaToken: string) =>
  apiRequest<{ ready: boolean; failed: boolean }>('/ads/media/video-state', {
    method: 'POST',
    ...json({ mediaToken }),
  });

export const listAdCampaigns = (period: InsightPeriod) =>
  apiRequest<CampaignSummary[]>(`/ads/campaigns?period=${period}`);
export const createAdCampaign = (request: CreateCampaignRequest) =>
  apiRequest<CampaignSummary>('/ads/campaigns', { method: 'POST', ...json(request) });
export const startAdCampaign = (id: string) =>
  apiRequest<{ id: string; status: string }>(`/ads/campaigns/${encodeURIComponent(id)}/start`, { method: 'POST' });
export const pauseAdCampaign = (id: string) =>
  apiRequest<{ id: string; status: string }>(`/ads/campaigns/${encodeURIComponent(id)}/pause`, { method: 'POST' });
export const setAdCampaignBudget = (id: string, dailyBudget: number) =>
  apiRequest<{ id: string; dailyBudget: number }>(`/ads/campaigns/${encodeURIComponent(id)}/budget`, {
    method: 'PATCH',
    ...json({ dailyBudget }),
  });

export const listLeadForms = () => apiRequest<LeadFormSummary[]>('/ads/lead-forms');
export const createLeadForm = (request: CreateLeadFormRequest) =>
  apiRequest<LeadFormSummary>('/ads/lead-forms', { method: 'POST', ...json(request) });
export const listLeads = (formId: string, after?: string) =>
  apiRequest<{ form: LeadFormSummary; leads: LeadRow[]; nextCursor: string | null }>(
    `/ads/lead-forms/${encodeURIComponent(formId)}/leads${after ? `?after=${encodeURIComponent(after)}` : ''}`,
  );

/** Whether to show the Ads page (sidebar, Ctrl+K): asked once per page load. */
let enabledCache: Promise<boolean> | null = null;

export function useAdsEnabled(signedIn: boolean): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    enabledCache ??= getAdsEnabled()
      .then((answer) => answer.enabled)
      .catch(() => {
        enabledCache = null;
        return false;
      });
    void enabledCache.then((value) => {
      if (!cancelled) setEnabled(value);
    });
    return () => {
      cancelled = true;
    };
  }, [signedIn]);
  return enabled;
}

/** "₹1,000" in the ad account's currency. */
export function formatMoney(amount: number | null | undefined, currency: string, digits = 0): string {
  if (amount === null || amount === undefined) return '-';
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency,
      maximumFractionDigits: digits,
      minimumFractionDigits: digits,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(digits)}`;
  }
}

export const GOAL_LABELS: Record<AdGoal, { title: string; short: string; description: string }> = {
  instant_form: {
    title: 'Get leads with a form',
    short: 'Lead form',
    description: 'People fill in a short form inside Facebook or Instagram - name, phone and your questions.',
  },
  whatsapp: {
    title: 'Get WhatsApp chats',
    short: 'WhatsApp',
    description: 'The ad opens a WhatsApp chat with your business, with a message ready to send.',
  },
  website: {
    title: 'Get enquiries on your website',
    short: 'Website',
    description: 'The ad opens your enquiry page; your Meta pixel counts each enquiry as a lead.',
  },
};

export const CALL_TO_ACTION_LABELS: Record<string, string> = {
  APPLY_NOW: 'Apply now',
  GET_QUOTE: 'Get quote',
  SIGN_UP: 'Sign up',
  LEARN_MORE: 'Learn more',
  SUBSCRIBE: 'Subscribe',
  DOWNLOAD: 'Download',
  CONTACT_US: 'Contact us',
  SHOP_NOW: 'Shop now',
  WHATSAPP_MESSAGE: 'Send WhatsApp message',
};

export const CALLS_TO_ACTION: Record<AdGoal, string[]> = {
  instant_form: ['APPLY_NOW', 'GET_QUOTE', 'SIGN_UP', 'LEARN_MORE', 'SUBSCRIBE', 'DOWNLOAD'],
  website: ['LEARN_MORE', 'APPLY_NOW', 'GET_QUOTE', 'SIGN_UP', 'CONTACT_US', 'SHOP_NOW'],
  whatsapp: ['WHATSAPP_MESSAGE'],
};

/** Meta's effective_status in plain words. */
export function campaignStateLabel(campaign: Pick<CampaignSummary, 'status' | 'effectiveStatus'>): {
  label: string;
  tone: 'green' | 'amber' | 'slate' | 'red';
} {
  const state = campaign.effectiveStatus ?? campaign.status;
  switch (state) {
    case 'ACTIVE':
      return { label: 'Running', tone: 'green' };
    case 'IN_PROCESS':
    case 'PENDING_REVIEW':
      return { label: 'In review', tone: 'amber' };
    case 'WITH_ISSUES':
    case 'DISAPPROVED':
      return { label: 'Needs attention', tone: 'red' };
    case 'PENDING_BILLING_INFO':
      return { label: 'Payment needed', tone: 'red' };
    case 'ARCHIVED':
      return { label: 'Archived', tone: 'slate' };
    default:
      return { label: 'Paused', tone: 'slate' };
  }
}

/** The ad account's money (GET /ads/funds; what each figure means: apps/api/src/modules/ads/domain/funds.ts). */
export interface AdAccountFunds {
  currency: string;
  prepaid: boolean | null;
  paymentMethod: string | null;
  spendingLimit: number | null;
  spentTowardsLimit: number | null;
  leftUnderLimit: number | null;
  limitUsedPercent: number | null;
  billDue: number | null;
  spentAllTime: number | null;
  problem: string | null;
}

export const getAdsFunds = () => apiRequest<AdAccountFunds>('/ads/funds');

/** Facebook's Billing & payments for one ad account ("act_123" -> 123). */
export function billingUrl(adAccountId: string): string {
  return `https://business.facebook.com/billing_hub/payment_settings/?asset_id=${encodeURIComponent(adAccountId.replace(/^act_/, ''))}`;
}

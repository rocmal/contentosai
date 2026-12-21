/**
 * What a Lumora ad campaign is for, and how each maps onto Meta's campaign and ad set settings (Marketing API
 * v27.0, checked against Meta's docs on 2026-12-21; see docs/META-ADS.md):
 * - instant_form: a lead form that opens inside Facebook and Instagram (objective OUTCOME_LEADS, destination ON_AD).
 * - whatsapp: a chat with the business on WhatsApp. Meta's destination_type page lists WHATSAPP under Engagement,
 *   not Leads, so these are OUTCOME_ENGAGEMENT campaigns optimised for conversations.
 * - website: the business's own enquiry page, counted by its Meta pixel's Lead event (OFFSITE_CONVERSIONS).
 */
export const AD_GOALS = ['instant_form', 'whatsapp', 'website'] as const;
export type AdGoal = (typeof AD_GOALS)[number];

export interface AdGoalSetup {
  objective: 'OUTCOME_LEADS' | 'OUTCOME_ENGAGEMENT';
  destinationType: 'ON_AD' | 'WHATSAPP' | 'WEBSITE';
  optimizationGoal: 'LEAD_GENERATION' | 'CONVERSATIONS' | 'OFFSITE_CONVERSIONS';
  /** Insights action types that count as this goal's result, best first. The first one Meta reports is used, never
   * a sum: "lead" already includes the more specific lead types. */
  resultActionTypes: string[];
  /** Plural noun for the result, e.g. "Leads". */
  resultLabel: string;
}

export const AD_GOAL_SETUP: Record<AdGoal, AdGoalSetup> = {
  instant_form: {
    objective: 'OUTCOME_LEADS',
    destinationType: 'ON_AD',
    optimizationGoal: 'LEAD_GENERATION',
    resultActionTypes: ['onsite_conversion.lead_grouped', 'lead'],
    resultLabel: 'Leads',
  },
  whatsapp: {
    objective: 'OUTCOME_ENGAGEMENT',
    destinationType: 'WHATSAPP',
    optimizationGoal: 'CONVERSATIONS',
    resultActionTypes: ['onsite_conversion.messaging_conversation_started_7d'],
    resultLabel: 'Chats started',
  },
  website: {
    objective: 'OUTCOME_LEADS',
    destinationType: 'WEBSITE',
    optimizationGoal: 'OFFSITE_CONVERSIONS',
    resultActionTypes: ['offsite_conversion.fb_pixel_lead', 'lead'],
    resultLabel: 'Leads',
  },
};

/** Buttons Meta allows on lead form ads (its lead ads guide), first = the default. */
export const LEAD_FORM_CALLS_TO_ACTION = [
  'APPLY_NOW',
  'GET_QUOTE',
  'SIGN_UP',
  'LEARN_MORE',
  'SUBSCRIBE',
  'DOWNLOAD',
] as const;

/** Buttons offered for website ads, first = the default. */
export const WEBSITE_CALLS_TO_ACTION = [
  'LEARN_MORE',
  'APPLY_NOW',
  'GET_QUOTE',
  'SIGN_UP',
  'CONTACT_US',
  'SHOP_NOW',
] as const;

export function callsToActionFor(goal: AdGoal): readonly string[] {
  if (goal === 'instant_form') return LEAD_FORM_CALLS_TO_ACTION;
  if (goal === 'website') return WEBSITE_CALLS_TO_ACTION;
  return ['WHATSAPP_MESSAGE'];
}

/** The goal of a campaign Lumora did not make (e.g. built in Ads Manager), from its ad set's destination. */
export function goalFromDestination(destinationType: string | null | undefined): AdGoal | null {
  if (destinationType === 'ON_AD') return 'instant_form';
  if (destinationType === 'WHATSAPP') return 'whatsapp';
  if (destinationType === 'WEBSITE') return 'website';
  return null;
}

export interface InsightAction {
  action_type: string;
  value: string;
}

/** How many results (leads or chats) Meta reports for a goal; null when the goal is unknown. */
export function resultCount(
  actions: InsightAction[] | undefined,
  goal: AdGoal | null,
): number | null {
  if (!goal) return null;
  for (const type of AD_GOAL_SETUP[goal].resultActionTypes) {
    const action = actions?.find((candidate) => candidate.action_type === type);
    if (action) {
      const value = Number(action.value);
      return Number.isFinite(value) ? value : 0;
    }
  }
  return 0;
}

/**
 * An Instant Form (Meta "lead form") on the business's Facebook Page, built into the body of
 * POST /{page-id}/leadgen_forms (Graph API reference, v27.0, read 2026-12-21).
 */
export const STANDARD_QUESTION_TYPES = [
  'FULL_NAME',
  'PHONE',
  'EMAIL',
  'WHATSAPP_NUMBER',
  'CITY',
  'STATE',
  'COMPANY_NAME',
  'JOB_TITLE',
] as const;
export type StandardQuestionType = (typeof STANDARD_QUESTION_TYPES)[number];
export type LeadQuestionType = StandardQuestionType | 'CUSTOM';

/** Questions that let the business reach the person; a form needs at least one. */
const CONTACT_QUESTIONS: LeadQuestionType[] = ['PHONE', 'EMAIL', 'WHATSAPP_NUMBER'];

export const LEAD_FORM_LOCALES = ['EN_US', 'EN_GB', 'HI_IN'] as const;
export type LeadFormLocale = (typeof LEAD_FORM_LOCALES)[number];

export interface LeadQuestionInput {
  type: LeadQuestionType;
  /** Custom questions only: the question shown. */
  label?: string;
  /** Custom questions only: answers to pick from; none = a short typed answer. */
  options?: string[];
}

export interface LeadFormInput {
  name: string;
  questions: LeadQuestionInput[];
  privacyPolicyUrl: string;
  privacyPolicyText?: string;
  /** Optional heading above the questions. */
  headline?: string;
  thankYouTitle: string;
  thankYouBody?: string;
  thankYouButton: 'website' | 'call';
  thankYouWebsiteUrl?: string;
  thankYouPhone?: string;
  /** Meta's "Higher intent" form: a review screen before sending, so fewer accidental leads. */
  higherIntent: boolean;
  locale: LeadFormLocale;
}

export const PRIVACY_LINK_TEXT_MAX = 70;

/** Why the form cannot be made, in words for the person; null when it is fine. */
export function leadFormProblem(input: LeadFormInput): string | null {
  if (!input.questions.some((question) => CONTACT_QUESTIONS.includes(question.type))) {
    return 'Add a phone, email or WhatsApp number question, so you can reach the people who fill in the form.';
  }
  const standard = input.questions.filter((question) => question.type !== 'CUSTOM');
  if (new Set(standard.map((question) => question.type)).size !== standard.length) {
    return 'Each standard question can be asked only once.';
  }
  if (input.questions.some((question) => question.type === 'CUSTOM' && !question.label?.trim())) {
    return 'Every custom question needs its wording.';
  }
  const fewOptions = input.questions.find(
    (question) => question.type === 'CUSTOM' && question.options && question.options.length === 1,
  );
  if (fewOptions) return `"${fewOptions.label}" needs at least two answers to pick from.`;
  if (input.thankYouButton === 'website' && !input.thankYouWebsiteUrl) {
    return 'Add the website address for the button on the thank-you screen.';
  }
  if (input.thankYouButton === 'call' && !input.thankYouPhone) {
    return 'Add the phone number for the button on the thank-you screen.';
  }
  return null;
}

/** "Expected monthly order" -> "expected_monthly_order"; Meta needs a key per custom question and option. */
export function questionKey(text: string, taken: Set<string>): string {
  const base =
    text
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'question';
  let key = base;
  for (let n = 2; taken.has(key); n += 1) key = `${base}_${n}`;
  taken.add(key);
  return key;
}

export function buildLeadFormPayload(input: LeadFormInput): Record<string, unknown> {
  const keys = new Set<string>();
  const questions = input.questions.map((question) => {
    if (question.type !== 'CUSTOM') return { type: question.type };
    const label = (question.label ?? '').trim();
    const custom: Record<string, unknown> = {
      type: 'CUSTOM',
      key: questionKey(label, keys),
      label,
    };
    const options = (question.options ?? []).map((option) => option.trim()).filter(Boolean);
    if (options.length > 0) {
      const optionKeys = new Set<string>();
      custom.options = options.map((option) => ({
        value: option,
        key: questionKey(option, optionKeys),
      }));
    }
    return custom;
  });

  const thankYouPage: Record<string, unknown> = {
    title: input.thankYouTitle,
    body: input.thankYouBody ?? '',
  };
  if (input.thankYouButton === 'call') {
    thankYouPage.button_type = 'CALL_BUSINESS';
    thankYouPage.button_text = 'Call us';
    thankYouPage.business_phone_number = input.thankYouPhone;
  } else {
    thankYouPage.button_type = 'VIEW_WEBSITE';
    thankYouPage.button_text = 'Visit website';
    thankYouPage.website_url = input.thankYouWebsiteUrl;
  }

  const payload: Record<string, unknown> = {
    name: input.name,
    questions,
    privacy_policy: {
      url: input.privacyPolicyUrl,
      link_text: (input.privacyPolicyText?.trim() || 'Privacy policy').slice(
        0,
        PRIVACY_LINK_TEXT_MAX,
      ),
    },
    thank_you_page: thankYouPage,
    locale: input.locale,
    is_optimized_for_quality: input.higherIntent,
    // Only people who see the ad can open the form (Meta would otherwise also show it as an organic post).
    block_display_for_non_targeted_viewer: true,
  };
  if (input.headline?.trim()) payload.question_page_custom_headline = input.headline.trim();
  return payload;
}

import { resultCount } from './ad-goal';
import { fromMinorUnits, toMinorUnits } from './budget';
import { buildObjectStorySpec, LEAD_AD_LINK, withTrackingTags } from './creative';
import { buildLeadFormPayload, LeadFormInput, leadFormProblem } from './lead-form';
import { isMetaAdAccountId, isMetaObjectId } from './meta-ids';
import { AudienceInput, audienceProblem, buildTargeting } from './targeting';

const audience = (overrides: Partial<AudienceInput> = {}): AudienceInput => ({
  locations: [
    { key: '1001', type: 'region', name: 'Punjab' },
    { key: '2002', type: 'city', name: 'Jammu', radiusKm: 30 },
  ],
  ageMin: 25,
  ageMax: 55,
  interests: [{ id: '6003', name: 'Retail' }],
  advantageAudience: false,
  ...overrides,
});

describe('ads budget', () => {
  it('turns rupees into paise and back', () => {
    expect(toMinorUnits(1000, 'INR')).toBe(100000);
    expect(fromMinorUnits('100000', 'INR')).toBe(1000);
  });

  it('keeps offset-1 currencies whole', () => {
    expect(toMinorUnits(5000, 'JPY')).toBe(5000);
    expect(fromMinorUnits(5000, 'jpy')).toBe(5000);
  });

  it('reads nothing from a missing budget', () => {
    expect(fromMinorUnits(undefined, 'INR')).toBeNull();
    expect(fromMinorUnits('', 'INR')).toBeNull();
  });
});

describe('ads targeting', () => {
  it('builds regions, cities with a radius, ages and interests', () => {
    expect(buildTargeting(audience())).toEqual({
      geo_locations: {
        regions: [{ key: '1001' }],
        cities: [{ key: '2002', radius: 30, distance_unit: 'kilometer' }],
      },
      targeting_automation: { advantage_audience: 0 },
      age_min: 25,
      age_max: 55,
      flexible_spec: [{ interests: [{ id: '6003', name: 'Retail' }] }],
    });
  });

  it('with Advantage+ audience keeps only a minimum age of at most 25', () => {
    const targeting = buildTargeting(audience({ advantageAudience: true, ageMin: 30 }));
    expect(targeting.targeting_automation).toEqual({ advantage_audience: 1 });
    expect(targeting.age_min).toBe(25);
    expect(targeting).not.toHaveProperty('age_max');
  });

  it('gives a city without a radius the default area', () => {
    const targeting = buildTargeting(
      audience({ locations: [{ key: '3', type: 'city', name: 'Pathankot' }] }),
    );
    expect(targeting.geo_locations).toEqual({
      cities: [{ key: '3', radius: 25, distance_unit: 'kilometer' }],
    });
  });

  it('refuses an empty place list, crossed ages and a radius out of range', () => {
    expect(audienceProblem(audience({ locations: [] }))).toMatch(/at least one place/);
    expect(audienceProblem(audience({ ageMin: 50, ageMax: 30 }))).toMatch(/minimum age/);
    expect(
      audienceProblem(
        audience({ locations: [{ key: '9', type: 'city', name: 'Kathua', radiusKm: 100 }] }),
      ),
    ).toMatch(/Kathua must be 17 to 80 km/);
    expect(audienceProblem(audience())).toBeNull();
  });
});

describe('ads results', () => {
  it('uses the first matching result type and never sums', () => {
    const actions = [
      { action_type: 'lead', value: '12' },
      { action_type: 'onsite_conversion.lead_grouped', value: '10' },
      { action_type: 'link_click', value: '300' },
    ];
    expect(resultCount(actions, 'instant_form')).toBe(10);
    expect(resultCount(actions, 'website')).toBe(12);
  });

  it('is zero with no matching action and null with no goal', () => {
    expect(resultCount([], 'whatsapp')).toBe(0);
    expect(resultCount(undefined, 'instant_form')).toBe(0);
    expect(resultCount([], null)).toBeNull();
  });
});

describe('ads creatives', () => {
  const copy = { primaryText: 'Become a distributor', headline: 'Apply today' };

  it('points a lead ad picture at the form', () => {
    expect(
      buildObjectStorySpec({ kind: 'image', imageHash: 'abc' }, copy, {
        goal: 'instant_form',
        pageId: '111',
        instagramUserId: '222',
        callToAction: 'APPLY_NOW',
        leadFormId: '333',
      }),
    ).toEqual({
      page_id: '111',
      instagram_user_id: '222',
      link_data: {
        image_hash: 'abc',
        link: LEAD_AD_LINK,
        message: 'Become a distributor',
        name: 'Apply today',
        call_to_action: {
          type: 'APPLY_NOW',
          value: { lead_gen_form_id: '333', link: LEAD_AD_LINK },
        },
      },
    });
  });

  it('opens WhatsApp from a video ad with a welcome message', () => {
    const spec = buildObjectStorySpec(
      { kind: 'video', videoId: 'v1', thumbnailUrl: 'https://example.com/t.jpg' },
      copy,
      {
        goal: 'whatsapp',
        pageId: '111',
        callToAction: 'WHATSAPP_MESSAGE',
        whatsappGreeting: 'Hello',
        whatsappPrefill: 'I want rates',
      },
    );
    expect(spec).not.toHaveProperty('instagram_user_id');
    const video = spec.video_data as Record<string, unknown>;
    expect(video.video_id).toBe('v1');
    expect(video.image_url).toBe('https://example.com/t.jpg');
    expect(video.call_to_action).toEqual({
      type: 'WHATSAPP_MESSAGE',
      value: { app_destination: 'WHATSAPP' },
    });
    expect(JSON.parse(String(video.page_welcome_message))).toMatchObject({
      type: 'VISUAL_EDITOR',
      text_format: { message: { text: 'Hello', autofill_message: { content: 'I want rates' } } },
    });
  });

  it('adds tracking tags to website links, but not twice', () => {
    expect(withTrackingTags('https://shop.example/enquiry', 'Distributor leads - Punjab')).toBe(
      'https://shop.example/enquiry?utm_source=meta&utm_medium=paid&utm_campaign=distributor-leads-punjab',
    );
    expect(withTrackingTags('https://shop.example/?utm_source=fb', 'X')).toBe(
      'https://shop.example/?utm_source=fb',
    );
  });
});

describe('ads lead forms', () => {
  const form = (overrides: Partial<LeadFormInput> = {}): LeadFormInput => ({
    name: 'Distributor enquiry',
    questions: [
      { type: 'FULL_NAME' },
      { type: 'PHONE' },
      { type: 'CUSTOM', label: 'Business type', options: ['Retail shop', 'Distributor'] },
      { type: 'CUSTOM', label: 'Business type' },
    ],
    privacyPolicyUrl: 'https://example.com/privacy',
    thankYouTitle: 'Thank you',
    thankYouButton: 'call',
    thankYouPhone: '+919876543210',
    higherIntent: true,
    locale: 'EN_US',
    ...overrides,
  });

  it('builds the questions with unique keys and the thank-you call button', () => {
    const payload = buildLeadFormPayload(form());
    expect(payload.questions).toEqual([
      { type: 'FULL_NAME' },
      { type: 'PHONE' },
      {
        type: 'CUSTOM',
        key: 'business_type',
        label: 'Business type',
        options: [
          { value: 'Retail shop', key: 'retail_shop' },
          { value: 'Distributor', key: 'distributor' },
        ],
      },
      { type: 'CUSTOM', key: 'business_type_2', label: 'Business type' },
    ]);
    expect(payload.thank_you_page).toMatchObject({
      button_type: 'CALL_BUSINESS',
      business_phone_number: '+919876543210',
    });
    expect(payload.is_optimized_for_quality).toBe(true);
    expect(payload.block_display_for_non_targeted_viewer).toBe(true);
  });

  it('needs a way to reach the person and complete thank-you details', () => {
    expect(leadFormProblem(form({ questions: [{ type: 'FULL_NAME' }] }))).toMatch(/phone, email/);
    expect(leadFormProblem(form({ thankYouPhone: undefined }))).toMatch(/phone number/);
    expect(leadFormProblem(form({ questions: [{ type: 'PHONE' }, { type: 'PHONE' }] }))).toMatch(
      /only once/,
    );
    expect(leadFormProblem(form())).toBeNull();
  });
});

describe('Meta ids', () => {
  it('accepts plain ids only', () => {
    expect(isMetaObjectId('1234567890')).toBe(true);
    expect(isMetaObjectId('123/adcreatives')).toBe(false);
    expect(isMetaObjectId('me')).toBe(false);
    expect(isMetaAdAccountId('act_123')).toBe(true);
    expect(isMetaAdAccountId('act_123/campaigns')).toBe(false);
  });
});

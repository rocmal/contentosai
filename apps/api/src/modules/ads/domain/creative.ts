import { AdGoal } from './ad-goal';

/**
 * The ad itself: Meta's object_story_spec (an unpublished Page post that becomes the ad), with an image (link_data)
 * or a video (video_data). instagram_user_id shows it on the Page's linked Instagram account too; it replaced
 * instagram_actor_id in Marketing API v22.0.
 */
export interface AdCopy {
  /** The main text above the picture. */
  primaryText: string;
  /** The bold line under the picture. */
  headline: string;
  description?: string;
}

export type AdMedia =
  { kind: 'image'; imageHash: string } | { kind: 'video'; videoId: string; thumbnailUrl: string };

export interface AdDestination {
  goal: AdGoal;
  pageId: string;
  instagramUserId?: string | null;
  /** Meta's button type, e.g. APPLY_NOW; WhatsApp ads always use WHATSAPP_MESSAGE. */
  callToAction: string;
  leadFormId?: string;
  /** Website ads: the page to open, already carrying its tracking tags. */
  websiteUrl?: string;
  /** WhatsApp ads: the business's first message in the chat. */
  whatsappGreeting?: string;
  /** WhatsApp ads: what the customer's message box starts with. */
  whatsappPrefill?: string;
}

/** Lead form ads must link here; Meta's lead ads guide calls it the only allowed value. */
export const LEAD_AD_LINK = 'https://fb.me/';
/** Click-to-WhatsApp ads link here in Meta's examples. */
export const WHATSAPP_AD_LINK = 'https://api.whatsapp.com/send';

/** Adds utm tags so the business's own analytics can tell which campaign sent each visitor. Tags already in the
 * address are kept. */
export function withTrackingTags(url: string, campaignName: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (parsed.searchParams.has('utm_source')) return url;
  const campaign =
    campaignName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'campaign';
  parsed.searchParams.set('utm_source', 'meta');
  parsed.searchParams.set('utm_medium', 'paid');
  parsed.searchParams.set('utm_campaign', campaign);
  return parsed.toString();
}

/** Meta's welcome-message format for WhatsApp ads (its Click to WhatsApp guide), as the JSON string it expects. */
export function whatsappWelcomeMessage(greeting: string, prefill: string): string {
  return JSON.stringify({
    type: 'VISUAL_EDITOR',
    version: 2,
    landing_screen_type: 'welcome_message',
    media_type: 'text',
    text_format: {
      customer_action_type: 'autofill_message',
      message: { text: greeting, autofill_message: { content: prefill } },
    },
  });
}

function callToAction(target: AdDestination): Record<string, unknown> {
  if (target.goal === 'whatsapp') {
    return { type: 'WHATSAPP_MESSAGE', value: { app_destination: 'WHATSAPP' } };
  }
  if (target.goal === 'instant_form') {
    return {
      type: target.callToAction,
      value: { lead_gen_form_id: target.leadFormId, link: LEAD_AD_LINK },
    };
  }
  return { type: target.callToAction, value: { link: target.websiteUrl } };
}

function destinationLink(target: AdDestination): string {
  if (target.goal === 'instant_form') return LEAD_AD_LINK;
  if (target.goal === 'whatsapp') return WHATSAPP_AD_LINK;
  return target.websiteUrl ?? '';
}

export function buildObjectStorySpec(
  media: AdMedia,
  copy: AdCopy,
  target: AdDestination,
): Record<string, unknown> {
  const spec: Record<string, unknown> = { page_id: target.pageId };
  if (target.instagramUserId) spec.instagram_user_id = target.instagramUserId;

  const welcome =
    target.goal === 'whatsapp' && target.whatsappGreeting?.trim()
      ? whatsappWelcomeMessage(
          target.whatsappGreeting.trim(),
          target.whatsappPrefill?.trim() || 'Hi! I would like to know more.',
        )
      : null;

  if (media.kind === 'image') {
    const linkData: Record<string, unknown> = {
      image_hash: media.imageHash,
      link: destinationLink(target),
      message: copy.primaryText,
      name: copy.headline,
      call_to_action: callToAction(target),
    };
    if (copy.description?.trim()) linkData.description = copy.description.trim();
    if (welcome) linkData.page_welcome_message = welcome;
    spec.link_data = linkData;
    return spec;
  }

  const videoData: Record<string, unknown> = {
    video_id: media.videoId,
    image_url: media.thumbnailUrl,
    message: copy.primaryText,
    title: copy.headline,
    call_to_action: callToAction(target),
  };
  if (copy.description?.trim()) videoData.link_description = copy.description.trim();
  if (welcome) videoData.page_welcome_message = welcome;
  spec.video_data = videoData;
  return spec;
}

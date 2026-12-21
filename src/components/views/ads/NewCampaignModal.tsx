import React, { useEffect, useRef, useState } from 'react';
import { Check, Film, Image as ImageIcon, Loader2, MessageCircle, Globe, FileText, Plus, Trash2 } from 'lucide-react';
import { GalleryPicturePicker } from '../../GalleryPicturePicker';
import {
  AdGoal,
  AdsAudience,
  AdsSettings,
  CALL_TO_ACTION_LABELS,
  CALLS_TO_ACTION,
  CampaignSummary,
  createAdCampaign,
  formatMoney,
  getAdVideoState,
  GOAL_LABELS,
  LeadFormSummary,
  listLeadForms,
  prepareAdMedia,
} from '../../../lib/adsApi';
import { AudiencePicker } from './AudiencePicker';
import { LeadFormModal } from './LeadForms';
import { errorText, input, label, Modal, Notice, primaryButton, secondaryButton } from './adsUi';

const STEPS = ['Goal', 'Audience', 'Budget', 'Ads', 'Review'] as const;
const MAX_VARIANTS = 5;
const VIDEO_CHECK_MS = 5000;
const VIDEO_GIVE_UP_MS = 10 * 60 * 1000;

const GOAL_ICON: Record<AdGoal, React.ElementType> = { instant_form: FileText, whatsapp: MessageCircle, website: Globe };

interface Variant {
  key: number;
  media: {
    assetId: string;
    name: string;
    url: string;
    kind: 'image' | 'video';
    mediaToken: string | null;
    ready: boolean;
    error: string | null;
  } | null;
  primaryText: string;
  headline: string;
  description: string;
}

const emptyVariant = (key: number): Variant => ({ key, media: null, primaryText: '', headline: '', description: '' });

interface NewCampaignModalProps {
  settings: AdsSettings;
  onClose: () => void;
  onCreated: (campaign: CampaignSummary) => void;
}

export const NewCampaignModal: React.FC<NewCampaignModalProps> = ({ settings, onClose, onCreated }) => {
  const [step, setStep] = useState(0);
  const [goal, setGoal] = useState<AdGoal>('instant_form');
  const [name, setName] = useState('');
  const [forms, setForms] = useState<LeadFormSummary[] | null>(null);
  const [leadFormId, setLeadFormId] = useState('');
  const [newForm, setNewForm] = useState(false);
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [whatsappGreeting, setWhatsappGreeting] = useState('Hi! Thanks for your message. How can we help?');
  const [whatsappPrefill, setWhatsappPrefill] = useState('Hi, I saw your ad and would like to know more.');
  const [callToAction, setCallToAction] = useState(CALLS_TO_ACTION.instant_form[0]);
  const [audience, setAudience] = useState<AdsAudience>({
    locations: [],
    ageMin: 25,
    ageMax: 55,
    interests: [],
    advantageAudience: true,
  });
  const [dailyBudget, setDailyBudget] = useState(1000);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [variants, setVariants] = useState<Variant[]>([emptyVariant(1)]);
  const [picker, setPicker] = useState<{ key: number; kind: 'image' | 'video' } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    listLeadForms()
      .then((list) => {
        const active = list.filter((form) => form.status === 'ACTIVE');
        setForms(active);
        if (active[0]) setLeadFormId(active[0].id);
      })
      .catch(() => setForms([]));
  }, []);

  useEffect(() => setCallToAction(CALLS_TO_ACTION[goal][0]), [goal]);

  const updateVariant = (key: number, patch: Partial<Variant>) =>
    setVariants((prev) => prev.map((v) => (v.key === key ? { ...v, ...patch } : v)));

  const setMedia = (key: number, media: Variant['media']) =>
    setVariants((prev) => prev.map((v) => (v.key === key ? { ...v, media } : v)));

  /** Copies the picked Gallery item into the ad account; a video is then checked until Facebook has prepared it. */
  const prepare = async (key: number, picked: { id: string; url: string; name: string }, kind: 'image' | 'video') => {
    const base = { assetId: picked.id, name: picked.name, url: picked.url, kind, mediaToken: null, ready: false, error: null };
    setMedia(key, base);
    try {
      const prepared = await prepareAdMedia(picked.id);
      if (!mounted.current) return;
      setMedia(key, { ...base, mediaToken: prepared.mediaToken, ready: prepared.ready });
      if (prepared.ready) return;
      const giveUpAt = Date.now() + VIDEO_GIVE_UP_MS;
      while (mounted.current && Date.now() < giveUpAt) {
        await new Promise((resolve) => window.setTimeout(resolve, VIDEO_CHECK_MS));
        const state = await getAdVideoState(prepared.mediaToken);
        if (state.failed) throw new Error('Facebook could not use this video. Try another one.');
        if (state.ready) {
          if (mounted.current) setMedia(key, { ...base, mediaToken: prepared.mediaToken, ready: true });
          return;
        }
      }
      if (mounted.current) {
        setMedia(key, { ...base, mediaToken: prepared.mediaToken, error: 'Facebook is taking long to prepare this video. Pick it again later.' });
      }
    } catch (err) {
      if (mounted.current) setMedia(key, { ...base, error: errorText(err, 'Could not use this file.') });
    }
  };

  const currency = settings.currency;
  const stepProblem = (index: number): string | null => {
    if (index === 0) {
      if (name.trim().length < 3) return 'Give the campaign a name.';
      if (goal === 'instant_form' && !leadFormId) return 'Choose or create a lead form.';
      if (goal === 'website' && !settings.pixelId) return 'Website ads need your Meta pixel: choose it in Ads settings.';
      if (goal === 'website' && !/^https:\/\/\S+\.\S+/.test(websiteUrl.trim())) return 'Add your enquiry page address (https://...).';
    }
    if (index === 1) {
      if (audience.locations.length === 0) return 'Add at least one place.';
      if (audience.ageMin > audience.ageMax) return 'The first age is above the second.';
    }
    if (index === 2) {
      if (!(dailyBudget >= 1)) return 'Set a daily budget.';
      if (endDate && new Date(endDate) <= new Date(startDate || Date.now())) return 'The end date is before the start.';
    }
    if (index === 3) {
      for (const [i, v] of variants.entries()) {
        const which = variants.length > 1 ? ` in version ${i + 1}` : '';
        if (!v.media) return `Pick a picture or video${which}.`;
        if (v.media.error) return v.media.error;
        if (!v.media.ready) return `Wait until the ${v.media.kind}${which} is ready.`;
        if (!v.primaryText.trim()) return `Write the ad text${which}.`;
        if (!v.headline.trim()) return `Write the headline${which}.`;
      }
    }
    return null;
  };

  const problem = stepProblem(step);

  const create = async () => {
    setCreating(true);
    setError(null);
    try {
      const campaign = await createAdCampaign({
        name: name.trim(),
        goal,
        dailyBudget,
        audience: {
          ...audience,
          locations: audience.locations.map(({ key, type, name: placeName, radiusKm }) => ({ key, type, name: placeName, radiusKm })),
          interests: audience.interests.map(({ id, name: interestName }) => ({ id, name: interestName })),
        },
        callToAction,
        leadFormId: goal === 'instant_form' ? leadFormId : undefined,
        websiteUrl: goal === 'website' ? websiteUrl.trim() : undefined,
        whatsappGreeting: goal === 'whatsapp' ? whatsappGreeting : undefined,
        whatsappPrefill: goal === 'whatsapp' ? whatsappPrefill : undefined,
        startTime: startDate ? new Date(startDate).toISOString() : undefined,
        endTime: endDate ? new Date(endDate).toISOString() : undefined,
        ads: variants.map((v) => ({
          mediaToken: v.media?.mediaToken ?? '',
          primaryText: v.primaryText.trim(),
          headline: v.headline.trim(),
          description: v.description.trim() || undefined,
        })),
      });
      onCreated(campaign);
      onClose();
    } catch (err) {
      setError(errorText(err, 'Could not create the campaign.'));
    } finally {
      setCreating(false);
    }
  };

  const goalForm = forms?.find((f) => f.id === leadFormId);

  return (
    <Modal
      title="New campaign"
      subtitle={`${settings.adAccountName} · ${settings.pageName}${settings.instagramUsername ? ` + @${settings.instagramUsername}` : ''}`}
      onClose={onClose}
      wide
      escapeCloses={!picker && !newForm}
      footer={
        <>
          {problem && step < 4 && <p className="mr-auto text-[11px] text-slate-500">{problem}</p>}
          {step > 0 && (
            <button type="button" className={secondaryButton} onClick={() => setStep(step - 1)} disabled={creating}>
              Back
            </button>
          )}
          {step < STEPS.length - 1 ? (
            <button type="button" className={primaryButton} disabled={!!problem} onClick={() => setStep(step + 1)}>
              Next
            </button>
          ) : (
            <button type="button" className={primaryButton} disabled={creating} onClick={() => void create()}>
              {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Create campaign (paused)
            </button>
          )}
        </>
      }
    >
      <ol className="flex items-center gap-1 text-[10px] font-bold uppercase">
        {STEPS.map((s, i) => (
          <li
            key={s}
            className={`flex-1 text-center py-1 rounded-lg ${
              i === step
                ? 'bg-[#1877F2] text-white'
                : i < step
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                  : 'bg-slate-100 text-slate-400 dark:bg-slate-800'
            }`}
          >
            {s}
          </li>
        ))}
      </ol>
      {error && <Notice tone="error">{error}</Notice>}

      {step === 0 && (
        <div className="space-y-4">
          <div>
            <label className={label} htmlFor="nc-name">
              Campaign name (only you see it)
            </label>
            <input id="nc-name" className={input} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="Distributor leads - Punjab, Dec 2026" />
          </div>
          <div className="grid sm:grid-cols-3 gap-2">
            {(Object.keys(GOAL_LABELS) as AdGoal[]).map((g) => {
              const Icon = GOAL_ICON[g];
              return (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGoal(g)}
                  className={`text-left p-3 rounded-xl border-2 transition-all ${
                    goal === g ? 'border-[#1877F2] bg-blue-50/60 dark:bg-blue-950/30' : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <Icon className="w-4 h-4 text-[#1877F2] mb-1" />
                  <p className="text-xs font-bold text-slate-900 dark:text-white">{GOAL_LABELS[g].title}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">{GOAL_LABELS[g].description}</p>
                </button>
              );
            })}
          </div>

          {goal === 'instant_form' && (
            <div>
              <label className={label} htmlFor="nc-form">
                Lead form
              </label>
              <div className="flex gap-2">
                <select id="nc-form" className={input} value={leadFormId} onChange={(e) => setLeadFormId(e.target.value)} disabled={forms === null}>
                  {forms === null && <option>Loading forms...</option>}
                  {forms?.length === 0 && <option value="">No forms yet - create one</option>}
                  {forms?.map((form) => (
                    <option key={form.id} value={form.id}>
                      {form.name}
                    </option>
                  ))}
                </select>
                <button type="button" className={secondaryButton} onClick={() => setNewForm(true)}>
                  <Plus className="w-3.5 h-3.5" /> New form
                </button>
              </div>
            </div>
          )}

          {goal === 'website' && (
            <div>
              <label className={label} htmlFor="nc-url">
                Enquiry page on your website
              </label>
              <input id="nc-url" className={input} value={websiteUrl} onChange={(e) => setWebsiteUrl(e.target.value)} placeholder="https://yourbusiness.com/enquiry" />
              <p className="mt-1 text-[11px] text-slate-500">
                {settings.pixelId
                  ? `Leads are counted by the pixel "${settings.pixelName ?? settings.pixelId}" (its Lead event). Lumora adds utm tags to the link.`
                  : 'Choose your Meta pixel in Ads settings first.'}
              </p>
            </div>
          )}

          {goal === 'whatsapp' && (
            <div className="space-y-2">
              {!settings.whatsappNumber && (
                <Notice tone="info">
                  The chat opens with the WhatsApp number linked to your Page. Add it in Ads settings if the Page has
                  more than one.
                </Notice>
              )}
              <div>
                <label className={label} htmlFor="nc-greet">
                  Your first message in the chat
                </label>
                <input id="nc-greet" className={input} value={whatsappGreeting} maxLength={300} onChange={(e) => setWhatsappGreeting(e.target.value)} />
              </div>
              <div>
                <label className={label} htmlFor="nc-prefill">
                  The customer's message, ready to send
                </label>
                <input id="nc-prefill" className={input} value={whatsappPrefill} maxLength={300} onChange={(e) => setWhatsappPrefill(e.target.value)} />
              </div>
            </div>
          )}

          {goal !== 'whatsapp' && (
            <div>
              <label className={label} htmlFor="nc-cta">
                Button on the ad
              </label>
              <select id="nc-cta" className={input} value={callToAction} onChange={(e) => setCallToAction(e.target.value)}>
                {CALLS_TO_ACTION[goal].map((cta) => (
                  <option key={cta} value={cta}>
                    {CALL_TO_ACTION_LABELS[cta] ?? cta}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {step === 1 && <AudiencePicker value={audience} onChange={setAudience} />}

      {step === 2 && (
        <div className="space-y-4">
          <div>
            <label className={label} htmlFor="nc-budget">
              Daily budget ({currency})
            </label>
            <input
              id="nc-budget"
              type="number"
              min={1}
              step={50}
              className={input}
              value={dailyBudget}
              onChange={(e) => setDailyBudget(Number(e.target.value))}
            />
            <p className="mt-1 text-[11px] text-slate-500">
              About {formatMoney(dailyBudget * 30, currency)} over 30 days. Facebook may spend a little more on good days
              and less on others, averaging out over the week. Placements are automatic (Facebook, Instagram, Messenger).
            </p>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className={label} htmlFor="nc-start">
                Start (optional)
              </label>
              <input id="nc-start" type="datetime-local" className={input} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              <p className="mt-1 text-[11px] text-slate-500">Empty = as soon as you press Start.</p>
            </div>
            <div>
              <label className={label} htmlFor="nc-end">
                End (optional)
              </label>
              <input id="nc-end" type="datetime-local" className={input} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
              <p className="mt-1 text-[11px] text-slate-500">Empty = runs until you pause it.</p>
            </div>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-3">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Add up to {MAX_VARIANTS} versions - for example the same offer in English, Hindi and Punjabi - and Facebook
            shows more of the one that works best.
          </p>
          {variants.map((v, index) => (
            <div key={v.key} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-slate-900 dark:text-white">Version {index + 1}</p>
                {variants.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setVariants((prev) => prev.filter((x) => x.key !== v.key))}
                    className="p-1 text-slate-400 hover:text-red-500"
                    aria-label={`Remove version ${index + 1}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <div className="flex gap-3">
                <div className="w-28 shrink-0">
                  {v.media ? (
                    <div className="relative aspect-square rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800">
                      {v.media.kind === 'video' ? (
                        <video src={`${v.media.url}#t=0.5`} muted playsInline preload="metadata" className="w-full h-full object-cover" />
                      ) : (
                        <img src={v.media.url} alt={v.media.name} className="w-full h-full object-cover" />
                      )}
                      <span className="absolute inset-x-0 bottom-0 px-1 py-0.5 bg-black/60 text-white text-[9px] font-semibold flex items-center gap-1">
                        {v.media.error ? (
                          'Problem'
                        ) : v.media.ready ? (
                          <>
                            <Check className="w-3 h-3" /> Ready
                          </>
                        ) : (
                          <>
                            <Loader2 className="w-3 h-3 animate-spin" /> {v.media.mediaToken ? 'Facebook is preparing' : 'Uploading'}
                          </>
                        )}
                      </span>
                    </div>
                  ) : (
                    <div className="aspect-square rounded-lg border-2 border-dashed border-slate-200 dark:border-slate-700" />
                  )}
                  <div className="mt-1 grid grid-cols-2 gap-1">
                    <button type="button" className="text-[10px] font-bold py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1" onClick={() => setPicker({ key: v.key, kind: 'image' })}>
                      <ImageIcon className="w-3 h-3" /> Picture
                    </button>
                    <button type="button" className="text-[10px] font-bold py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1" onClick={() => setPicker({ key: v.key, kind: 'video' })}>
                      <Film className="w-3 h-3" /> Video
                    </button>
                  </div>
                </div>
                <div className="flex-1 space-y-2">
                  <textarea
                    className={input}
                    rows={3}
                    maxLength={2000}
                    value={v.primaryText}
                    onChange={(e) => updateVariant(v.key, { primaryText: e.target.value })}
                    placeholder="Ad text, e.g. Become an authorised distributor in your town. Good margins, fast delivery."
                  />
                  <input className={input} maxLength={100} value={v.headline} onChange={(e) => updateVariant(v.key, { headline: e.target.value })} placeholder="Headline, e.g. Distributors wanted in Punjab" />
                  <input className={input} maxLength={100} value={v.description} onChange={(e) => updateVariant(v.key, { description: e.target.value })} placeholder="Short description (optional)" />
                </div>
              </div>
              {v.media?.error && <p className="text-[11px] text-red-500">{v.media.error}</p>}
            </div>
          ))}
          {variants.length < MAX_VARIANTS && (
            <button
              type="button"
              className={secondaryButton}
              onClick={() =>
                setVariants((prev) => {
                  const last = prev[prev.length - 1];
                  const next = emptyVariant(Math.max(...prev.map((x) => x.key)) + 1);
                  // A new version starts with the last picture: most tests change the words, not the picture.
                  return [...prev, last?.media ? { ...next, media: last.media } : next];
                })
              }
            >
              <Plus className="w-3.5 h-3.5" /> Add another version
            </button>
          )}
        </div>
      )}

      {step === 4 && (
        <div className="space-y-3 text-xs text-slate-700 dark:text-slate-200">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
            <dt className="text-slate-400">Campaign</dt>
            <dd className="font-semibold">{name}</dd>
            <dt className="text-slate-400">Goal</dt>
            <dd>
              {GOAL_LABELS[goal].title}
              {goal === 'instant_form' && goalForm && ` - form "${goalForm.name}"`}
              {goal === 'website' && ` - ${websiteUrl}`}
            </dd>
            <dt className="text-slate-400">Where</dt>
            <dd>{audience.locations.map((l) => (l.type === 'city' ? `${l.name} (+${l.radiusKm ?? 25} km)` : l.name)).join(', ')}</dd>
            <dt className="text-slate-400">Who</dt>
            <dd>
              Ages {audience.ageMin}-{audience.ageMax === 65 ? '65+' : audience.ageMax}
              {audience.interests.length > 0 && `, interested in ${audience.interests.map((i) => i.name).join(', ')}`}
              {audience.advantageAudience && ' (Advantage+ audience: Facebook may go wider)'}
            </dd>
            <dt className="text-slate-400">Budget</dt>
            <dd className="font-semibold">{formatMoney(dailyBudget, currency)} a day</dd>
            <dt className="text-slate-400">Runs</dt>
            <dd>
              {startDate ? `from ${new Date(startDate).toLocaleString('en-IN')}` : 'from when you press Start'}
              {endDate ? ` until ${new Date(endDate).toLocaleString('en-IN')}` : ' until you pause it'}
            </dd>
            <dt className="text-slate-400">Ads</dt>
            <dd>
              {variants.length} version{variants.length > 1 ? 's' : ''}, button "
              {goal === 'whatsapp' ? CALL_TO_ACTION_LABELS.WHATSAPP_MESSAGE : CALL_TO_ACTION_LABELS[callToAction] ?? callToAction}"
            </dd>
          </dl>
          <Notice tone="info">
            The campaign is created <b>paused</b>: nothing is spent until you press Start on the Campaigns list. Facebook
            reviews new ads before they run, usually within a day.
          </Notice>
        </div>
      )}

      {picker && (
        <GalleryPicturePicker
          max={1}
          alreadyPicked={[]}
          mediaType={picker.kind}
          hint={picker.kind === 'video' ? 'Pick one video. Vertical videos suit Reels and Stories.' : 'Pick one picture. Square (1:1) or 4:5 works best.'}
          onClose={() => setPicker(null)}
          onPick={(picked) => {
            const first = picked[0];
            if (first) void prepare(picker.key, first, picker.kind);
          }}
        />
      )}
      {newForm && (
        <LeadFormModal
          onClose={() => setNewForm(false)}
          onCreated={(form) => {
            setForms((prev) => [form, ...(prev ?? [])]);
            setLeadFormId(form.id);
          }}
        />
      )}
    </Modal>
  );
};

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, FileText, Loader2, Plus, RefreshCw, Trash2 } from 'lucide-react';
import {
  createLeadForm,
  CreateLeadFormRequest,
  LeadFormSummary,
  LeadQuestion,
  LeadQuestionType,
  LeadRow,
  listLeadForms,
  listLeads,
} from '../../../lib/adsApi';
import { card, errorText, input, label, Modal, Notice, Pill, primaryButton, secondaryButton } from './adsUi';

const STANDARD_QUESTIONS: { type: Exclude<LeadQuestionType, 'CUSTOM'>; label: string }[] = [
  { type: 'FULL_NAME', label: 'Full name' },
  { type: 'PHONE', label: 'Phone number' },
  { type: 'EMAIL', label: 'Email' },
  { type: 'WHATSAPP_NUMBER', label: 'WhatsApp number' },
  { type: 'CITY', label: 'City' },
  { type: 'STATE', label: 'State' },
  { type: 'COMPANY_NAME', label: 'Business name' },
  { type: 'JOB_TITLE', label: 'Job title' },
];

function questionText(question: LeadQuestion): string {
  if (question.type === 'CUSTOM') return question.label || 'Custom question';
  return STANDARD_QUESTIONS.find((q) => q.type === question.type)?.label ?? question.type;
}

/** Starting points; every question can be changed before the form is made. */
const TEMPLATES: { id: string; name: string; description: string; questions: LeadQuestion[]; higherIntent: boolean }[] = [
  {
    id: 'contact',
    name: 'Contact details',
    description: 'Name, phone and city - quick to fill in, more leads.',
    questions: [{ type: 'FULL_NAME' }, { type: 'PHONE' }, { type: 'CITY' }],
    higherIntent: false,
  },
  {
    id: 'b2b',
    name: 'Business enquiry (B2B)',
    description: 'For shops and distributors: who they are, what they need, how soon. Fewer but better leads.',
    questions: [
      { type: 'FULL_NAME' },
      { type: 'PHONE' },
      { type: 'WHATSAPP_NUMBER' },
      { type: 'COMPANY_NAME' },
      { type: 'CITY' },
      {
        type: 'CUSTOM',
        label: 'What kind of business do you run?',
        options: ['Retail shop', 'Distributor / wholesaler', 'Salon or parlour', 'Other'],
      },
      {
        type: 'CUSTOM',
        label: 'Expected monthly order',
        options: ['Under ₹25,000', '₹25,000 - ₹1 lakh', 'Over ₹1 lakh'],
      },
      {
        type: 'CUSTOM',
        label: 'When do you want to start?',
        options: ['This month', 'In 1-3 months', 'Just exploring'],
      },
      { type: 'CUSTOM', label: 'Anything else we should know?' },
    ],
    higherIntent: true,
  },
];

interface LeadFormModalProps {
  onClose: () => void;
  onCreated: (form: LeadFormSummary) => void;
}

export const LeadFormModal: React.FC<LeadFormModalProps> = ({ onClose, onCreated }) => {
  const [form, setForm] = useState<CreateLeadFormRequest>({
    name: '',
    questions: TEMPLATES[0].questions,
    privacyPolicyUrl: '',
    privacyPolicyText: '',
    headline: '',
    thankYouTitle: 'Thank you! We will call you soon.',
    thankYouBody: '',
    thankYouButton: 'call',
    thankYouPhone: '',
    thankYouWebsiteUrl: '',
    higherIntent: false,
    locale: 'EN_US',
  });
  const [template, setTemplate] = useState(TEMPLATES[0].id);
  const [customLabel, setCustomLabel] = useState('');
  const [customOptions, setCustomOptions] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<CreateLeadFormRequest>) => setForm((prev) => ({ ...prev, ...patch }));

  const applyTemplate = (id: string) => {
    const chosen = TEMPLATES.find((t) => t.id === id);
    if (!chosen) return;
    setTemplate(id);
    update({ questions: chosen.questions, higherIntent: chosen.higherIntent });
  };

  const addCustom = () => {
    if (!customLabel.trim()) return;
    const options = customOptions
      .split(/[\n,]/)
      .map((o) => o.trim())
      .filter(Boolean);
    update({
      questions: [
        ...form.questions,
        { type: 'CUSTOM', label: customLabel.trim(), options: options.length > 0 ? options : undefined },
      ],
    });
    setCustomLabel('');
    setCustomOptions('');
  };

  const unusedStandard = STANDARD_QUESTIONS.filter((q) => !form.questions.some((existing) => existing.type === q.type));

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const request: CreateLeadFormRequest = {
        ...form,
        privacyPolicyText: form.privacyPolicyText?.trim() || undefined,
        headline: form.headline?.trim() || undefined,
        thankYouBody: form.thankYouBody?.trim() || undefined,
        thankYouPhone: form.thankYouButton === 'call' ? form.thankYouPhone?.replace(/[\s-]/g, '') : undefined,
        thankYouWebsiteUrl: form.thankYouButton === 'website' ? form.thankYouWebsiteUrl?.trim() : undefined,
      };
      onCreated(await createLeadForm(request));
      onClose();
    } catch (err) {
      setError(errorText(err, 'Could not create the form.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="New lead form"
      subtitle="An Instant Form on your Facebook Page. Facebook fills in name, phone and email from the person's profile."
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className={secondaryButton} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={primaryButton}
            disabled={saving || form.name.trim().length < 3 || !form.privacyPolicyUrl.trim()}
            onClick={() => void save()}
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Create form
          </button>
        </>
      }
    >
      {error && <Notice tone="error">{error}</Notice>}
      <div className="grid sm:grid-cols-2 gap-2">
        {TEMPLATES.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => applyTemplate(t.id)}
            className={`text-left p-3 rounded-xl border-2 transition-all ${
              template === t.id ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/30' : 'border-slate-200 dark:border-slate-700'
            }`}
          >
            <p className="text-xs font-bold text-slate-900 dark:text-white">{t.name}</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">{t.description}</p>
          </button>
        ))}
      </div>

      <div>
        <label className={label} htmlFor="lf-name">
          Form name (only you see it)
        </label>
        <input id="lf-name" className={input} value={form.name} onChange={(e) => update({ name: e.target.value })} placeholder="Distributor enquiry - Dec 2026" />
      </div>

      <div>
        <p className={label}>Questions</p>
        <ol className="space-y-1">
          {form.questions.map((question, index) => (
            <li
              key={`${question.type}-${index}`}
              className="flex items-start gap-2 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-xs"
            >
              <span className="text-slate-400 w-4">{index + 1}.</span>
              <span className="flex-1 text-slate-800 dark:text-slate-100">
                {questionText(question)}
                {question.options && <span className="block text-[11px] text-slate-500">{question.options.join(' / ')}</span>}
              </span>
              <button
                type="button"
                onClick={() => update({ questions: form.questions.filter((_, i) => i !== index) })}
                className="p-1 text-slate-400 hover:text-red-500"
                aria-label={`Remove ${questionText(question)}`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </li>
          ))}
        </ol>
        {unusedStandard.length > 0 && (
          <select
            className={`${input} mt-2`}
            value=""
            onChange={(e) =>
              e.target.value && update({ questions: [...form.questions, { type: e.target.value as LeadQuestionType }] })
            }
            aria-label="Add a standard question"
          >
            <option value="">+ Add a standard question (filled in by Facebook)</option>
            {unusedStandard.map((q) => (
              <option key={q.type} value={q.type}>
                {q.label}
              </option>
            ))}
          </select>
        )}
        <div className="mt-2 grid sm:grid-cols-[1fr_1fr_auto] gap-2">
          <input className={input} value={customLabel} onChange={(e) => setCustomLabel(e.target.value)} placeholder="Your own question" />
          <input
            className={input}
            value={customOptions}
            onChange={(e) => setCustomOptions(e.target.value)}
            placeholder="Answers, comma separated (optional)"
          />
          <button type="button" className={secondaryButton} onClick={addCustom} disabled={!customLabel.trim()}>
            <Plus className="w-3.5 h-3.5" /> Add
          </button>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <label className={label} htmlFor="lf-privacy">
            Your privacy policy link (required by Facebook)
          </label>
          <input
            id="lf-privacy"
            className={input}
            value={form.privacyPolicyUrl}
            onChange={(e) => update({ privacyPolicyUrl: e.target.value })}
            placeholder="https://yourbusiness.com/privacy"
          />
        </div>
        <div>
          <label className={label} htmlFor="lf-headline">
            Heading above the questions (optional)
          </label>
          <input id="lf-headline" className={input} value={form.headline} maxLength={60} onChange={(e) => update({ headline: e.target.value })} />
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <label className={label} htmlFor="lf-ty-title">
            Thank-you screen
          </label>
          <input id="lf-ty-title" className={input} value={form.thankYouTitle} maxLength={60} onChange={(e) => update({ thankYouTitle: e.target.value })} />
          <textarea
            className={`${input} mt-2`}
            rows={2}
            value={form.thankYouBody}
            maxLength={400}
            onChange={(e) => update({ thankYouBody: e.target.value })}
            placeholder="What happens next (optional)"
          />
        </div>
        <div>
          <label className={label} htmlFor="lf-ty-button">
            Thank-you button
          </label>
          <select
            id="lf-ty-button"
            className={input}
            value={form.thankYouButton}
            onChange={(e) => update({ thankYouButton: e.target.value as 'website' | 'call' })}
          >
            <option value="call">Call us</option>
            <option value="website">Visit website</option>
          </select>
          {form.thankYouButton === 'call' ? (
            <input
              className={`${input} mt-2`}
              value={form.thankYouPhone}
              onChange={(e) => update({ thankYouPhone: e.target.value })}
              placeholder="+919876543210"
              inputMode="tel"
            />
          ) : (
            <input
              className={`${input} mt-2`}
              value={form.thankYouWebsiteUrl}
              onChange={(e) => update({ thankYouWebsiteUrl: e.target.value })}
              placeholder="https://yourbusiness.com"
            />
          )}
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <label className={label} htmlFor="lf-locale">
            Form language
          </label>
          <select id="lf-locale" className={input} value={form.locale} onChange={(e) => update({ locale: e.target.value as CreateLeadFormRequest['locale'] })}>
            <option value="EN_US">English</option>
            <option value="EN_GB">English (UK)</option>
            <option value="HI_IN">Hindi</option>
          </select>
        </div>
        <label className="flex items-start gap-2 p-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
          <input type="checkbox" className="mt-0.5" checked={form.higherIntent} onChange={(e) => update({ higherIntent: e.target.checked })} />
          <span>
            <span className="font-bold block">Higher intent</span>
            People check their answers on a review screen before sending: fewer, more serious leads.
          </span>
        </label>
      </div>
    </Modal>
  );
};

const CSV_DANGEROUS_START = /^[=+\-@\t\r]/;

/** One CSV cell; text that a spreadsheet would run as a formula gets a leading apostrophe. */
function csvCell(value: string): string {
  const safe = CSV_DANGEROUS_START.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

const MAX_CSV_LEADS = 2000;

const LeadsTable: React.FC<{ form: LeadFormSummary; onBack: () => void }> = ({ form, onBack }) => {
  const [leads, setLeads] = useState<LeadRow[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    setLeads(null);
    try {
      const page = await listLeads(form.id);
      setLeads(page.leads);
      setCursor(page.nextCursor);
    } catch (err) {
      setLeads([]);
      setError(errorText(err, 'Could not read the leads.'));
    }
  }, [form.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadMore = async () => {
    if (!cursor) return;
    setBusy(true);
    try {
      const page = await listLeads(form.id, cursor);
      setLeads((prev) => [...(prev ?? []), ...page.leads]);
      setCursor(page.nextCursor);
    } catch (err) {
      setError(errorText(err, 'Could not read more leads.'));
    } finally {
      setBusy(false);
    }
  };

  const questions = useMemo(() => {
    const seen: string[] = [];
    for (const lead of leads ?? []) for (const a of lead.answers) if (!seen.includes(a.question)) seen.push(a.question);
    return seen;
  }, [leads]);

  const downloadCsv = async () => {
    setBusy(true);
    setError(null);
    try {
      let all = [...(leads ?? [])];
      let next = cursor;
      while (next && all.length < MAX_CSV_LEADS) {
        const page = await listLeads(form.id, next);
        all = [...all, ...page.leads];
        next = page.nextCursor;
      }
      const columns: string[] = [];
      for (const lead of all) for (const a of lead.answers) if (!columns.includes(a.question)) columns.push(a.question);
      const rows = [
        ['Received', ...columns].map(csvCell).join(','),
        ...all.map((lead) =>
          [
            new Date(lead.createdTime).toLocaleString('en-IN'),
            ...columns.map((c) => lead.answers.find((a) => a.question === c)?.answer ?? ''),
          ]
            .map(csvCell)
            .join(','),
        ),
      ];
      const blob = new Blob([`\uFEFF${rows.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${form.name.replace(/[^\w\- ]+/g, '').trim() || 'leads'}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(errorText(err, 'Could not download the leads.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`${card} p-4 space-y-3`}>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={secondaryButton} onClick={onBack}>
          All forms
        </button>
        <p className="text-sm font-bold text-slate-900 dark:text-white flex-1 min-w-0 truncate">{form.name}</p>
        <button type="button" className={secondaryButton} onClick={() => void load()} disabled={busy}>
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
        <button type="button" className={primaryButton} onClick={() => void downloadCsv()} disabled={busy || !leads?.length}>
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />} Download CSV
        </button>
      </div>
      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        Read live from Facebook; Lumora does not keep a copy. Facebook keeps leads for 90 days, so download them
        regularly. Call new leads quickly - they go cold within a day.
      </p>
      {error && <Notice tone="error">{error}</Notice>}
      {leads === null ? (
        <div className="flex justify-center py-10 text-slate-400">
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      ) : leads.length === 0 ? (
        <p className="py-8 text-center text-xs text-slate-500">No leads yet.</p>
      ) : (
        <div className="overflow-x-auto custom-scroll">
          <table className="min-w-full text-xs">
            <thead>
              <tr className="text-left text-[10px] uppercase text-slate-400">
                <th className="py-2 pr-4 font-bold">Received</th>
                {questions.map((q) => (
                  <th key={q} className="py-2 pr-4 font-bold whitespace-nowrap">
                    {q.replace(/_/g, ' ')}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {leads.map((lead) => (
                <tr key={lead.id} className="text-slate-800 dark:text-slate-100">
                  <td className="py-2 pr-4 whitespace-nowrap text-slate-500">
                    {new Date(lead.createdTime).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                  </td>
                  {questions.map((q) => {
                    const answer = lead.answers.find((a) => a.question === q)?.answer ?? '';
                    const phone = /phone|whatsapp/i.test(q) && answer;
                    return (
                      <td key={q} className="py-2 pr-4">
                        {phone ? (
                          <a href={`tel:${answer.replace(/[^\d+]/g, '')}`} className="text-blue-600 hover:underline">
                            {answer}
                          </a>
                        ) : (
                          answer
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {cursor && (
        <div className="flex justify-center">
          <button type="button" className={secondaryButton} onClick={() => void loadMore()} disabled={busy}>
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Show more
          </button>
        </div>
      )}
    </div>
  );
};

interface LeadFormsPanelProps {
  canCreate: boolean;
}

/** The Lead forms tab: the Page's forms, a new form, and each form's leads. */
export const LeadFormsPanel: React.FC<LeadFormsPanelProps> = ({ canCreate }) => {
  const [forms, setForms] = useState<LeadFormSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<LeadFormSummary | null>(null);

  const load = useCallback(() => {
    setError(null);
    listLeadForms()
      .then(setForms)
      .catch((err: unknown) => {
        setForms([]);
        setError(errorText(err, 'Could not list your lead forms.'));
      });
  }, []);

  useEffect(load, [load]);

  if (open) return <LeadsTable form={open} onBack={() => setOpen(null)} />;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Forms live on your Facebook Page and can be used by many campaigns.
        </p>
        {canCreate && (
          <button type="button" className={primaryButton} onClick={() => setCreating(true)}>
            <Plus className="w-3.5 h-3.5" /> New lead form
          </button>
        )}
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {forms === null ? (
        <div className="flex justify-center py-10 text-slate-400">
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      ) : forms.length === 0 ? (
        <div className={`${card} p-8 text-center text-xs text-slate-500`}>No lead forms on this Page yet.</div>
      ) : (
        <div className="grid sm:grid-cols-2 gap-3">
          {forms.map((form) => (
            <div key={form.id} className={`${card} p-4 flex items-start gap-3`}>
              <FileText className="w-5 h-5 text-blue-500 shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{form.name}</p>
                <p className="text-[11px] text-slate-500">
                  {form.leadsCount ?? 0} leads
                  {form.createdTime && ` · made ${new Date(form.createdTime).toLocaleDateString('en-IN', { dateStyle: 'medium' })}`}
                </p>
              </div>
              {form.status !== 'ACTIVE' && <Pill tone="slate">{form.status.toLowerCase()}</Pill>}
              <button type="button" className={secondaryButton} onClick={() => setOpen(form)}>
                Leads
              </button>
            </div>
          ))}
        </div>
      )}
      {creating && (
        <LeadFormModal onClose={() => setCreating(false)} onCreated={(form) => setForms((prev) => [form, ...(prev ?? [])])} />
      )}
    </div>
  );
};

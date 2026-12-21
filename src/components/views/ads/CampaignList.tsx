import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Pause, Pencil, Play, Plus, RefreshCw } from 'lucide-react';
import {
  AdsSettings,
  campaignStateLabel,
  CampaignSummary,
  formatMoney,
  GOAL_LABELS,
  InsightPeriod,
  listAdCampaigns,
  pauseAdCampaign,
  setAdCampaignBudget,
  startAdCampaign,
} from '../../../lib/adsApi';
import { NewCampaignModal } from './NewCampaignModal';
import { card, errorText, input, label, Modal, Notice, Pill, primaryButton, secondaryButton } from './adsUi';

const PERIODS: { id: InsightPeriod; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'last_7d', label: '7 days' },
  { id: 'last_30d', label: '30 days' },
  { id: 'maximum', label: 'All time' },
];

type Pending =
  | { kind: 'start'; campaign: CampaignSummary }
  | { kind: 'budget'; campaign: CampaignSummary; amount: number };

interface CampaignListProps {
  settings: AdsSettings;
  canCreate: boolean;
  canManage: boolean;
}

export const CampaignList: React.FC<CampaignListProps> = ({ settings, canCreate, canManage }) => {
  const [period, setPeriod] = useState<InsightPeriod>('last_7d');
  const [campaigns, setCampaigns] = useState<CampaignSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(() => {
    setError(null);
    setCampaigns(null);
    listAdCampaigns(period)
      .then(setCampaigns)
      .catch((err: unknown) => {
        setCampaigns([]);
        setError(errorText(err, 'Could not list your campaigns.'));
      });
  }, [period]);

  useEffect(load, [load]);

  const patch = (id: string, change: Partial<CampaignSummary>) =>
    setCampaigns((prev) => prev?.map((c) => (c.id === id ? { ...c, ...change } : c)) ?? prev);

  const pause = async (campaign: CampaignSummary) => {
    setBusyId(campaign.id);
    setError(null);
    try {
      await pauseAdCampaign(campaign.id);
      patch(campaign.id, { status: 'PAUSED', effectiveStatus: 'PAUSED' });
      setNotice(`"${campaign.name}" is paused. Nothing more is spent until you start it again.`);
    } catch (err) {
      setError(errorText(err, 'Could not pause the campaign.'));
    } finally {
      setBusyId(null);
    }
  };

  const confirmPending = async () => {
    if (!pending) return;
    const { campaign } = pending;
    setBusyId(campaign.id);
    setError(null);
    try {
      if (pending.kind === 'start') {
        await startAdCampaign(campaign.id);
        patch(campaign.id, { status: 'ACTIVE', effectiveStatus: 'IN_PROCESS' });
        setNotice(`"${campaign.name}" is starting. Facebook reviews new ads first, usually within a day.`);
      } else {
        await setAdCampaignBudget(campaign.id, pending.amount);
        patch(campaign.id, { dailyBudget: pending.amount });
        setNotice(`The budget of "${campaign.name}" is now ${formatMoney(pending.amount, campaign.currency)} a day.`);
      }
      setPending(null);
    } catch (err) {
      setError(errorText(err, 'Facebook did not accept the change.'));
      setPending(null);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80">
          {PERIODS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPeriod(p.id)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold ${
                period === p.id ? 'bg-white dark:bg-slate-900 text-[#1877F2] shadow-sm' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <button type="button" className={secondaryButton} onClick={load} aria-label="Refresh">
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
        <span className="flex-1" />
        {canCreate && (
          <button type="button" className={primaryButton} onClick={() => setCreating(true)}>
            <Plus className="w-3.5 h-3.5" /> New campaign
          </button>
        )}
      </div>

      {notice && <Notice tone="success">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}

      {campaigns === null ? (
        <div className="flex justify-center py-12 text-slate-400">
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      ) : campaigns.length === 0 ? (
        <div className={`${card} p-8 text-center`}>
          <p className="text-sm font-bold text-slate-900 dark:text-white">No campaigns in this ad account yet</p>
          <p className="mt-1 text-xs text-slate-500">
            Make one with New campaign. It is created paused, so nothing is spent until you press Start.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {campaigns.map((campaign) => {
            const state = campaignStateLabel(campaign);
            const running = campaign.status === 'ACTIVE';
            return (
              <div key={campaign.id} className={`${card} p-4`}>
                <div className="flex flex-wrap items-start gap-3">
                  <div className="flex-1 min-w-[200px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-slate-900 dark:text-white">{campaign.name}</p>
                      <Pill tone={state.tone}>{state.label}</Pill>
                      {!campaign.madeInLumora && <Pill tone="slate">Ads Manager</Pill>}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {campaign.goal ? GOAL_LABELS[campaign.goal].short : 'Other goal'}
                      {campaign.dailyBudget !== null && ` · ${formatMoney(campaign.dailyBudget, campaign.currency)} a day`}
                      {campaign.createdTime &&
                        ` · made ${new Date(campaign.createdTime).toLocaleDateString('en-IN', { dateStyle: 'medium' })}`}
                    </p>
                  </div>
                  {canManage && (
                    <div className="flex gap-2">
                      {campaign.budgetEditable && (
                        <button
                          type="button"
                          className={secondaryButton}
                          disabled={busyId === campaign.id}
                          onClick={() => setPending({ kind: 'budget', campaign, amount: campaign.dailyBudget ?? 0 })}
                        >
                          <Pencil className="w-3.5 h-3.5" /> Budget
                        </button>
                      )}
                      {running ? (
                        <button type="button" className={secondaryButton} disabled={busyId === campaign.id} onClick={() => void pause(campaign)}>
                          {busyId === campaign.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Pause className="w-3.5 h-3.5" />} Pause
                        </button>
                      ) : (
                        campaign.effectiveStatus !== 'ARCHIVED' && (
                          <button
                            type="button"
                            className={primaryButton}
                            disabled={busyId === campaign.id}
                            onClick={() => setPending({ kind: 'start', campaign })}
                          >
                            <Play className="w-3.5 h-3.5" /> Start
                          </button>
                        )
                      )}
                    </div>
                  )}
                </div>
                <dl className="mt-3 grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                  {[
                    ['Spent', formatMoney(campaign.spend, campaign.currency)],
                    [campaign.resultLabel ?? 'Results', campaign.results ?? '-'],
                    ['Cost per result', campaign.costPerResult !== null ? formatMoney(campaign.costPerResult, campaign.currency, 2) : '-'],
                    ['People reached', new Intl.NumberFormat('en-IN').format(campaign.reach)],
                    ['Click rate', campaign.ctr !== null ? `${campaign.ctr.toFixed(2)}%` : '-'],
                  ].map(([name, value]) => (
                    <div key={String(name)} className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
                      <dt className="text-[10px] uppercase font-bold text-slate-400">{name}</dt>
                      <dd className="font-bold text-slate-900 dark:text-white">{value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            );
          })}
        </div>
      )}

      {pending?.kind === 'start' && (
        <Modal
          title={`Start "${pending.campaign.name}"?`}
          onClose={() => setPending(null)}
          footer={
            <>
              <button type="button" className={secondaryButton} onClick={() => setPending(null)}>
                Not now
              </button>
              <button type="button" className={primaryButton} disabled={busyId !== null} onClick={() => void confirmPending()}>
                {busyId && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Start and spend
              </button>
            </>
          }
        >
          <p className="text-sm text-slate-700 dark:text-slate-200">
            Facebook will charge the ad account <b>{settings.adAccountName}</b> up to about{' '}
            <b>
              {pending.campaign.dailyBudget !== null
                ? `${formatMoney(pending.campaign.dailyBudget, pending.campaign.currency)} a day`
                : 'the budget set in Ads Manager'}
            </b>{' '}
            until you pause it or it reaches its end date.
          </p>
          <p className="text-xs text-slate-500">You can pause it here at any time.</p>
        </Modal>
      )}

      {pending?.kind === 'budget' && (
        <Modal
          title="Change the daily budget"
          subtitle={pending.campaign.name}
          onClose={() => setPending(null)}
          footer={
            <>
              <button type="button" className={secondaryButton} onClick={() => setPending(null)}>
                Cancel
              </button>
              <button
                type="button"
                className={primaryButton}
                disabled={busyId !== null || !(pending.amount >= 1)}
                onClick={() => void confirmPending()}
              >
                {busyId && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Save budget
              </button>
            </>
          }
        >
          <label className={label} htmlFor="budget-amount">
            Per day ({pending.campaign.currency})
          </label>
          <input
            id="budget-amount"
            type="number"
            min={1}
            step={50}
            className={input}
            value={pending.amount}
            onChange={(e) => setPending({ ...pending, amount: Number(e.target.value) })}
          />
          <p className="text-[11px] text-slate-500">
            Now {formatMoney(pending.campaign.dailyBudget, pending.campaign.currency)} a day. Big jumps (more than about
            20% at a time) can send the ads back into Facebook's learning phase.
          </p>
        </Modal>
      )}

      {creating && (
        <NewCampaignModal
          settings={settings}
          onClose={() => setCreating(false)}
          onCreated={(campaign) => {
            setCampaigns((prev) => [campaign, ...(prev ?? [])]);
            setNotice(`"${campaign.name}" is created and paused. Press Start when you are ready to spend.`);
          }}
        />
      )}
    </div>
  );
};

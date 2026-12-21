import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Loader2, RefreshCw, Wallet } from 'lucide-react';
import { AdAccountFunds, AdsSettings, billingUrl, formatMoney, getAdsFunds } from '../../../lib/adsApi';
import { card, errorText, Notice } from './adsUi';

/**
 * The ad account's money at a glance. Only figures Facebook documents are shown: Facebook gives apps no "funds left"
 * for prepaid accounts, so the payment method is shown in Facebook's own words (which may include it) and the
 * Billing link goes to the exact figure.
 */
export const AccountFunds: React.FC<{ settings: AdsSettings }> = ({ settings }) => {
  const [funds, setFunds] = useState<AdAccountFunds | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    getAdsFunds()
      .then(setFunds)
      .catch((err: unknown) => setError(errorText(err, "Could not read the ad account's billing details.")))
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load, settings.adAccountId]);

  const money = (amount: number | null) => formatMoney(amount, settings.currency, 2);

  const tiles: { label: string; value: string; note?: string }[] = [];
  if (funds) {
    tiles.push({
      label: 'Payment method',
      value: funds.paymentMethod ?? (funds.prepaid ? 'Prepaid funds' : funds.prepaid === false ? 'Pay later (card or bank)' : 'Not shown'),
      note:
        funds.prepaid === true
          ? 'Prepaid: ads stop when the funds run out.'
          : funds.paymentMethod
            ? undefined
            : 'Only ad account admins can see it.',
    });
    tiles.push(
      funds.spendingLimit !== null
        ? {
            label: 'Left under spending limit',
            value: money(funds.leftUnderLimit),
            note: `${funds.limitUsedPercent ?? 0}% of the ${money(funds.spendingLimit)} limit used`,
          }
        : { label: 'Spending limit', value: 'None set', note: 'Set one in Billing & payments to cap total spend.' },
    );
    if (funds.billDue !== null) {
      tiles.push({ label: 'Bill due now', value: money(funds.billDue), note: 'Charged at your next billing date or threshold.' });
    }
    tiles.push({ label: 'Spent (all time)', value: funds.spentAllTime !== null ? money(funds.spentAllTime) : '-' });
  }

  return (
    <div className={`${card} p-4 space-y-3`}>
      <div className="flex flex-wrap items-center gap-2">
        <Wallet className="w-4 h-4 text-[#1877F2]" />
        <p className="text-sm font-bold text-slate-900 dark:text-white flex-1">Ad account funds</p>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
          aria-label="Refresh funds"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
        </button>
        <a
          href={billingUrl(settings.adAccountId)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[11px] font-bold text-[#1877F2] hover:underline"
        >
          {funds?.prepaid ? 'Add funds' : 'Billing & payments'} <ExternalLink className="w-3 h-3" />
        </a>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {funds?.problem && <Notice tone="error">{funds.problem}</Notice>}
      {funds && (
        <dl className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
          {tiles.map((tile) => (
            <div key={tile.label} className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
              <dt className="text-[10px] uppercase font-bold text-slate-400">{tile.label}</dt>
              <dd className="font-bold text-slate-900 dark:text-white break-words">{tile.value}</dd>
              {tile.note && <dd className="text-[10px] text-slate-500 dark:text-slate-400">{tile.note}</dd>}
            </div>
          ))}
        </dl>
      )}
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import {
  AdsAccountOption,
  AdsPageOption,
  AdsSettings,
  getAdsOptions,
  getAdsPixels,
  saveAdsSettings,
} from '../../../lib/adsApi';
import { errorText, input, label, Notice, primaryButton, secondaryButton } from './adsUi';

interface AdsSetupProps {
  current: AdsSettings | null;
  onSaved: (settings: AdsSettings) => void;
  onCancel?: () => void;
}

/** Which ad account pays, which Page the ads run as, and (optional) the pixel and WhatsApp number. */
export const AdsSetup: React.FC<AdsSetupProps> = ({ current, onSaved, onCancel }) => {
  const [accounts, setAccounts] = useState<AdsAccountOption[] | null>(null);
  const [pages, setPages] = useState<AdsPageOption[]>([]);
  const [pixels, setPixels] = useState<{ id: string; name: string }[]>([]);
  const [adAccountId, setAdAccountId] = useState(current?.adAccountId ?? '');
  const [pageId, setPageId] = useState(current?.pageId ?? '');
  const [pixelId, setPixelId] = useState(current?.pixelId ?? '');
  const [whatsappNumber, setWhatsappNumber] = useState(current?.whatsappNumber ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getAdsOptions()
      .then((options) => {
        setAccounts(options.adAccounts);
        setPages(options.pages);
        if (!current) {
          const firstActive = options.adAccounts.find((account) => account.active);
          if (firstActive) setAdAccountId(firstActive.id);
          const firstPage = options.pages.find((page) => page.canAdvertise);
          if (firstPage) setPageId(firstPage.id);
        }
      })
      .catch((err: unknown) => {
        setAccounts([]);
        setError(errorText(err, 'Could not list your ad accounts.'));
      });
  }, [current]);

  useEffect(() => {
    setPixels([]);
    if (!adAccountId) return;
    getAdsPixels(adAccountId)
      .then(setPixels)
      .catch(() => setPixels([]));
  }, [adAccountId]);

  const page = pages.find((candidate) => candidate.id === pageId);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      onSaved(
        await saveAdsSettings({
          adAccountId,
          pageId,
          pixelId: pixelId || undefined,
          whatsappNumber: whatsappNumber.trim() || undefined,
        }),
      );
    } catch (err) {
      setError(errorText(err, 'Could not save.'));
    } finally {
      setSaving(false);
    }
  };

  if (accounts === null) {
    return (
      <div className="flex items-center justify-center py-12 text-slate-400">
        <Loader2 className="w-5 h-5 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {error && <Notice tone="error">{error}</Notice>}
      {accounts.length === 0 && !error && (
        <Notice tone="info">
          Your Facebook sign-in has no ad accounts. Create one in Facebook's Ads Manager (or ask the business owner to
          add you to theirs), then press Reconnect.
        </Notice>
      )}

      <div>
        <label className={label} htmlFor="ads-account">
          Ad account (who pays)
        </label>
        <select id="ads-account" className={input} value={adAccountId} onChange={(e) => setAdAccountId(e.target.value)}>
          <option value="">Choose an ad account</option>
          {accounts.map((account) => (
            <option key={account.id} value={account.id} disabled={!account.active}>
              {account.name} ({account.currency}){account.business ? ` - ${account.business}` : ''}
              {account.active ? '' : ' - not active'}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className={label} htmlFor="ads-page">
          Facebook Page (the ads run as this Page)
        </label>
        <select id="ads-page" className={input} value={pageId} onChange={(e) => setPageId(e.target.value)}>
          <option value="">Choose a Page</option>
          {pages.map((candidate) => (
            <option key={candidate.id} value={candidate.id} disabled={!candidate.canAdvertise}>
              {candidate.name}
              {candidate.canAdvertise ? '' : ' - you cannot advertise for this Page'}
            </option>
          ))}
        </select>
        {page && (
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {page.instagram
              ? `Ads also run on Instagram as @${page.instagram.username ?? 'your linked account'}.`
              : 'No Instagram account is linked to this Page, so ads show on Instagram under the Page name.'}
          </p>
        )}
      </div>

      <div>
        <label className={label} htmlFor="ads-pixel">
          Meta pixel (only for website ads)
        </label>
        <select id="ads-pixel" className={input} value={pixelId} onChange={(e) => setPixelId(e.target.value)}>
          <option value="">No pixel</option>
          {pixels.map((pixel) => (
            <option key={pixel.id} value={pixel.id}>
              {pixel.name} ({pixel.id})
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className={label} htmlFor="ads-whatsapp">
          Business WhatsApp number (only for WhatsApp ads)
        </label>
        <input
          id="ads-whatsapp"
          className={input}
          value={whatsappNumber}
          onChange={(e) => setWhatsappNumber(e.target.value)}
          placeholder="+919876543210"
          inputMode="tel"
        />
        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
          The number must be linked to the Page first (Facebook Page settings &gt; Linked accounts &gt; WhatsApp).
        </p>
      </div>

      <div className="flex justify-end gap-2">
        {onCancel && (
          <button type="button" className={secondaryButton} onClick={onCancel}>
            Cancel
          </button>
        )}
        <button
          type="button"
          className={primaryButton}
          disabled={!adAccountId || !pageId || saving}
          onClick={() => void save()}
        >
          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          Save
        </button>
      </div>
    </div>
  );
};

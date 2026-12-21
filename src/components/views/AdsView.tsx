import React, { useCallback, useEffect, useState } from 'react';
import { Facebook, Loader2, LogOut, Megaphone, Settings2 } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { AdsStatus, disconnectAds, getAdsConnectUrl, getAdsStatus } from '../../lib/adsApi';
import { AccountFunds } from './ads/AccountFunds';
import { AdsSetup } from './ads/AdsSetup';
import { CampaignList } from './ads/CampaignList';
import { LeadFormsPanel } from './ads/LeadForms';
import { card, errorText, Modal, Notice, primaryButton, secondaryButton } from './ads/adsUi';

type Tab = 'campaigns' | 'forms';

/** Facebook and Instagram ads in the workspace's own ad account (guide: docs/META-ADS.md). */
export const AdsView: React.FC = () => {
  const { user } = useAuth();
  const can = (permission: string) => Boolean(user?.permissions?.includes(permission));
  const [status, setStatus] = useState<AdsStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('campaigns');
  const [editing, setEditing] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  const load = useCallback(() => {
    getAdsStatus()
      .then(setStatus)
      .catch((err: unknown) => setError(errorText(err, 'Could not load your ads connection.')));
  }, []);

  useEffect(() => {
    // The Facebook sign-in comes back as /?ads_connected=1#ads or /?ads_error=...#ads; show it once, then tidy the URL.
    const params = new URLSearchParams(window.location.search);
    if (params.has('ads_connected') || params.has('ads_error')) {
      const failure = params.get('ads_error');
      if (failure) setError(failure);
      else setNotice('Facebook is connected. Choose your ad account and Page below.');
      params.delete('ads_connected');
      params.delete('ads_error');
      const query = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
    }
    load();
  }, [load]);

  const connect = async () => {
    setConnecting(true);
    setError(null);
    try {
      window.location.href = (await getAdsConnectUrl()).url;
    } catch (err) {
      setError(errorText(err, 'Could not start the Facebook sign-in.'));
      setConnecting(false);
    }
  };

  const disconnect = async () => {
    try {
      await disconnectAds();
      setConfirmDisconnect(false);
      setNotice('Disconnected. Your campaigns keep running in Facebook until you pause them there.');
      load();
    } catch (err) {
      setError(errorText(err, 'Could not disconnect.'));
    }
  };

  if (!status) {
    return (
      <div className="flex justify-center py-20 text-slate-400">
        {error ? <Notice tone="error">{error}</Notice> : <Loader2 className="w-6 h-6 animate-spin" />}
      </div>
    );
  }

  if (!status.enabled) {
    return (
      <div className={`${card} p-8 text-center max-w-xl mx-auto`}>
        <Megaphone className="w-8 h-8 mx-auto text-slate-300" />
        <p className="mt-2 text-sm font-bold text-slate-900 dark:text-white">Facebook and Instagram ads are coming soon</p>
        <p className="mt-1 text-xs text-slate-500">They are not switched on for your account yet.</p>
      </div>
    );
  }

  const settings = status.settings;
  const needsConnect = !status.connected || status.expired;

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      {notice && <Notice tone="success">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}

      {needsConnect ? (
        <div className={`${card} p-6 sm:p-8`}>
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-xl bg-[#1877F2] text-white flex items-center justify-center shrink-0">
              <Facebook className="w-6 h-6" />
            </div>
            <div className="flex-1 space-y-2">
              <p className="text-base font-bold text-slate-900 dark:text-white">
                {status.expired ? 'Reconnect Facebook to keep managing your ads' : 'Run Facebook and Instagram ads from Lumora'}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Create lead form, WhatsApp and website campaigns, see what they spend and what they bring, and download
                your leads. Lumora uses your own Facebook ad account: Facebook bills you directly, Lumora charges nothing
                for ads.
              </p>
              <ul className="text-xs text-slate-600 dark:text-slate-300 list-disc pl-4 space-y-0.5">
                <li>You need an ad account with a payment method, and admin or advertiser access to your Facebook Page.</li>
                <li>Facebook asks you to allow ads management, Page ads and lead access - allow all of them.</li>
                <li>New campaigns are always created paused. Nothing is spent until you press Start.</li>
              </ul>
              {!status.available && <Notice tone="info">Facebook is not set up on our side yet. Please try again later.</Notice>}
              {can('integrations.create') ? (
                <button type="button" className={primaryButton} disabled={connecting || !status.available} onClick={() => void connect()}>
                  {connecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Facebook className="w-3.5 h-3.5" />}
                  {status.expired ? 'Reconnect Facebook' : 'Connect Facebook ads'}
                </button>
              ) : (
                <p className="text-xs text-slate-500">Ask a workspace admin to connect Facebook ads.</p>
              )}
            </div>
          </div>
        </div>
      ) : !settings || editing ? (
        <div className={`${card} p-6 max-w-2xl`}>
          <p className="text-sm font-bold text-slate-900 dark:text-white mb-1">Ads settings</p>
          <p className="text-xs text-slate-500 mb-4">
            Signed in to Facebook as {status.facebookName ?? 'you'}. Choose where the ads are paid from and which Page they
            run as.
          </p>
          {can('campaigns.create') ? (
            <AdsSetup
              current={settings}
              onSaved={(saved) => {
                setStatus({ ...status, settings: saved });
                setEditing(false);
                setNotice('Saved.');
              }}
              onCancel={settings ? () => setEditing(false) : undefined}
            />
          ) : (
            <p className="text-xs text-slate-500">Ask a workspace admin to finish the ads settings.</p>
          )}
        </div>
      ) : (
        <>
          <div className={`${card} p-4 flex flex-wrap items-center gap-3`}>
            <div className="w-9 h-9 rounded-lg bg-[#1877F2] text-white flex items-center justify-center">
              <Megaphone className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-[200px]">
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                {settings.adAccountName} <span className="font-normal text-slate-400">({settings.currency})</span>
              </p>
              <p className="text-[11px] text-slate-500">
                Ads run as {settings.pageName}
                {settings.instagramUsername ? ` and @${settings.instagramUsername} on Instagram` : ''}
                {status.expiresAt &&
                  ` · Facebook sign-in valid until ${new Date(status.expiresAt).toLocaleDateString('en-IN', { dateStyle: 'medium' })}`}
              </p>
            </div>
            {can('campaigns.create') && (
              <button type="button" className={secondaryButton} onClick={() => setEditing(true)}>
                <Settings2 className="w-3.5 h-3.5" /> Settings
              </button>
            )}
            {can('integrations.create') && (
              <button type="button" className={secondaryButton} onClick={() => void connect()} disabled={connecting}>
                Reconnect
              </button>
            )}
            {can('integrations.delete') && (
              <button type="button" className={secondaryButton} onClick={() => setConfirmDisconnect(true)} aria-label="Disconnect">
                <LogOut className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Billing details: for people who can start campaigns (the server checks campaigns.update too). */}
          {can('campaigns.update') && <AccountFunds settings={settings} />}

          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 w-fit">
            {(
              [
                { id: 'campaigns', label: 'Campaigns' },
                { id: 'forms', label: 'Lead forms & leads' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-4 py-1.5 rounded-lg text-xs font-bold ${
                  tab === t.id ? 'bg-white dark:bg-slate-900 text-[#1877F2] shadow-sm' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'campaigns' ? (
            <CampaignList settings={settings} canCreate={can('campaigns.create')} canManage={can('campaigns.update')} />
          ) : (
            <LeadFormsPanel canCreate={can('campaigns.create')} />
          )}
        </>
      )}

      {confirmDisconnect && (
        <Modal
          title="Disconnect Facebook ads?"
          onClose={() => setConfirmDisconnect(false)}
          footer={
            <>
              <button type="button" className={secondaryButton} onClick={() => setConfirmDisconnect(false)}>
                Cancel
              </button>
              <button type="button" className={primaryButton} onClick={() => void disconnect()}>
                Disconnect
              </button>
            </>
          }
        >
          <p className="text-sm text-slate-700 dark:text-slate-200">
            Lumora forgets your Facebook sign-in for ads. Campaigns that are running keep running and spending in Facebook
            - pause them first if you want them to stop.
          </p>
        </Modal>
      )}
    </div>
  );
};


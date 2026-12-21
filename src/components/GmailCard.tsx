import { useEffect, useState } from 'react';
import { gmailConnectUrl, gmailDisconnect, gmailFinish, gmailStatus, type GmailStatus } from '../lib/api';
import { Button, Card, ErrorNote, InfoNote } from './ui';

/** Connect / disconnect Gmail. J can read mail and save drafts, but never sends. */
export function GmailCard() {
  const [status, setStatus] = useState<GmailStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const blob = params.get('gmail');
    const failed = params.get('gmail_error');
    if (blob || failed) {
      // Clean the address bar so the one-time bundle isn't kept in history.
      params.delete('gmail');
      params.delete('gmail_error');
      const rest = params.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${rest ? `?${rest}` : ''}`);
    }
    if (failed) setError(failed);

    (async () => {
      try {
        if (blob) {
          setBusy(true);
          const res = await gmailFinish(blob);
          setInfo(`Gmail jud gaya${res.email ? ` (${res.email})` : ''}! Ab chat mein J se poochho: "koi naya mail aaya?"`);
        }
        setStatus(await gmailStatus());
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Gmail status nahi mila.');
        setStatus((s) => s ?? { configured: true, connected: false });
      } finally {
        setBusy(false);
      }
    })();
  }, []);

  async function connect() {
    setBusy(true);
    setError('');
    try {
      const { url } = await gmailConnectUrl();
      window.location.href = url;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Connect shuru nahi ho paya.');
      setBusy(false);
    }
  }

  async function disconnect() {
    if (!confirm('Gmail ko J se hata dein? J phir aapke mail nahi padh payegi.')) return;
    setBusy(true);
    setError('');
    try {
      await gmailDisconnect();
      setStatus({ configured: true, connected: false });
      setInfo('Gmail hata diya gaya.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Disconnect nahi hua.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="📧 Gmail">
      <div className="space-y-3">
        <InfoNote>{info}</InfoNote>
        <ErrorNote>{error}</ErrorNote>
        {!status ? (
          <p className="text-sm text-lavender-200/60">Loading…</p>
        ) : !status.configured ? (
          <p className="text-sm text-lavender-200/60">Gmail abhi server par setup nahi hai (Google Client ID / Secret chahiye).</p>
        ) : status.connected ? (
          <>
            <p className="text-sm">
              <span className="mr-2 inline-block h-2 w-2 rounded-full bg-emerald-400" />
              Juda hua hai: <span className="font-semibold">{status.email}</span>
            </p>
            <p className="text-xs text-lavender-200/60">
              J naye mail padh kar bata sakti hai aur aapke kehne par reply ka <b>draft</b> bana sakti hai. Mail <b>kabhi khud send nahi</b> karegi: draft Gmail mein dekh kar Send aap dabaoge. OTP / bank wale mail J nahi padhti.
            </p>
            <Button variant="ghost" disabled={busy} onClick={() => void disconnect()}>
              Disconnect Gmail
            </Button>
          </>
        ) : (
          <>
            <p className="text-xs text-lavender-200/60">
              Jodne ke baad J: naye mail ki summary batayegi, aur aap bologe to reply ka draft Gmail mein rakh degi. Send aap khud karoge.
            </p>
            <Button variant="primary" disabled={busy} onClick={() => void connect()}>
              {busy ? 'Please wait…' : 'Connect Gmail'}
            </Button>
          </>
        )}
      </div>
    </Card>
  );
}

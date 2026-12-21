// Sends push notifications for due reminders. Called every minute by pg_cron (see README).
// Protected by the CRON_SECRET header; uses the service role key, which stays on the server.
//
// Required secrets: CRON_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (e.g. mailto:you@example.com)

import webpush from 'npm:web-push@3';
import { nextOccurrence, type Repeat } from '../_shared/time.ts';
import { getAdminClient, HttpError, json, serve } from '../_server/http.ts';

const MAX_ATTEMPTS = 3;

interface DueReminder {
  id: string;
  user_id: string;
  title: string;
  notes: string | null;
  remind_at: string;
  repeat: Repeat;
  attempts: number;
}

serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) throw new HttpError('Forbidden.', 403);

  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY');
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY');
  const subject = Deno.env.get('VAPID_SUBJECT');
  if (!publicKey || !privateKey || !subject) throw new HttpError('VAPID keys are not configured.', 500);
  webpush.setVapidDetails(subject, publicKey, privateKey);

  const admin = getAdminClient();
  const { data: due, error } = await admin
    .from('reminders')
    .select('id, user_id, title, notes, remind_at, repeat, attempts')
    .eq('status', 'scheduled')
    .lte('remind_at', new Date().toISOString())
    .lt('attempts', MAX_ATTEMPTS)
    .order('remind_at')
    .limit(100);
  if (error) throw new HttpError(error.message, 500);

  let sent = 0;
  let failed = 0;
  for (const reminder of (due ?? []) as DueReminder[]) {
    const { data: subs } = await admin
      .from('push_subscriptions')
      .select('id, endpoint, p256dh, auth')
      .eq('user_id', reminder.user_id);

    let delivered = false;
    let lastError: string | null = subs && subs.length ? null : 'No device has notifications turned on.';
    for (const sub of subs ?? []) {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          JSON.stringify({
            title: `⏰ ${reminder.title}`,
            body: reminder.notes ?? `J: Yaad dila rahi hoon, ${reminder.title} 💜 (Tap karo, main bol kar bataungi)`,
            url: '/?view=planner',
            tag: reminder.id,
          }),
          { TTL: 3600 },
        );
        delivered = true;
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        lastError = `Push failed (${status ?? 'network'})`;
        // 404/410 mean the browser unsubscribed; remove the dead subscription.
        if (status === 404 || status === 410) await admin.from('push_subscriptions').delete().eq('id', sub.id);
      }
    }

    const attempts = reminder.attempts + 1;
    const finished = delivered || attempts >= MAX_ATTEMPTS;
    await admin
      .from('reminders')
      .update(
        delivered
          ? { status: 'sent', sent_at: new Date().toISOString(), attempts, last_error: null }
          : { status: finished ? 'failed' : 'scheduled', attempts, last_error: lastError },
      )
      .eq('id', reminder.id);
    if (delivered) sent++;
    else if (finished) failed++;

    // Schedule the next occurrence of a repeating reminder once this one is finished.
    if (finished && reminder.repeat !== 'none') {
      const next = nextOccurrence(new Date(reminder.remind_at), reminder.repeat);
      if (next) {
        await admin.from('reminders').insert({
          user_id: reminder.user_id,
          title: reminder.title,
          notes: reminder.notes,
          remind_at: next.toISOString(),
          repeat: reminder.repeat,
        });
      }
    }
  }

  return json({ checked: due?.length ?? 0, sent, failed });
});

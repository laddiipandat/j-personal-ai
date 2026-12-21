// Gmail access for J: connect (OAuth), read recent mail, and create DRAFTS.
// J never sends email; the user reviews each draft in Gmail and presses Send.
//
// Required secrets: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET.
// Optional: GMAIL_SECRET (encryption/signing key; defaults to the service role key),
//           APP_URL (where to return after connecting; default https://j-personal-ai.vercel.app).

import { getAdminClient, HttpError } from './http.ts';

export const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
];

const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1/users/me';

export function gmailConfigured(): boolean {
  return Boolean(Deno.env.get('GOOGLE_CLIENT_ID') && Deno.env.get('GOOGLE_CLIENT_SECRET'));
}

export function gmailSettings() {
  const clientId = Deno.env.get('GOOGLE_CLIENT_ID');
  const clientSecret = Deno.env.get('GOOGLE_CLIENT_SECRET');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  if (!clientId || !clientSecret || !supabaseUrl) throw new HttpError('Gmail is not set up on the server yet.', 500);
  return {
    clientId,
    clientSecret,
    redirectUri: `${supabaseUrl}/functions/v1/gmail-callback`,
    appUrl: (Deno.env.get('APP_URL') || 'https://j-personal-ai.vercel.app').replace(/\/+$/, ''),
  };
}

// ---------------------------------------------------------------------------
// Encryption (AES-GCM) and signing (HMAC) with a server-only secret
// ---------------------------------------------------------------------------

const enc = new TextEncoder();
const dec = new TextDecoder();

function secretMaterial(): string {
  const s = Deno.env.get('GMAIL_SECRET') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!s) throw new HttpError('Server is missing its secret key.', 500);
  return s;
}

async function derive(purpose: string): Promise<ArrayBuffer> {
  return await crypto.subtle.digest('SHA-256', enc.encode(`j-gmail:${purpose}:${secretMaterial()}`));
}

function toB64Url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64Url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export async function encryptText(plain: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', await derive('aes'), 'AES-GCM', false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(plain)));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return toB64Url(out);
}

export async function decryptText(blob: string): Promise<string> {
  const data = fromB64Url(blob);
  const key = await crypto.subtle.importKey('raw', await derive('aes'), 'AES-GCM', false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, key, data.slice(12));
  return dec.decode(plain);
}

async function hmac(text: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', await derive('hmac'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toB64Url(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(text))));
}

/** OAuth "state": which J user started connecting, valid for 15 minutes. */
export async function makeState(userId: string): Promise<string> {
  const payload = toB64Url(enc.encode(JSON.stringify({ u: userId, e: Date.now() + 15 * 60_000 })));
  return `${payload}.${await hmac(payload)}`;
}

export async function readState(state: string): Promise<string | null> {
  const [payload, sig] = state.split('.');
  if (!payload || !sig || (await hmac(payload)) !== sig) return null;
  try {
    const { u, e } = JSON.parse(dec.decode(fromB64Url(payload))) as { u?: string; e?: number };
    return typeof u === 'string' && typeof e === 'number' && e > Date.now() ? u : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// OAuth tokens
// ---------------------------------------------------------------------------

export function authUrl(state: string): string {
  const { clientId, redirectUri } = gmailSettings();
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: GMAIL_SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

async function tokenRequest(body: Record<string, string>): Promise<{ access_token?: string; refresh_token?: string; error?: string }> {
  const { clientId, clientSecret } = gmailSettings();
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...body }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) console.error('Google token error', res.status, JSON.stringify(data).slice(0, 300));
  return data;
}

export async function exchangeCode(code: string) {
  const { redirectUri } = gmailSettings();
  return await tokenRequest({ code, grant_type: 'authorization_code', redirect_uri: redirectUri });
}

export async function revokeToken(token: string): Promise<void> {
  await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: 'POST' }).catch(() => {});
}

export async function profileEmail(accessToken: string): Promise<string> {
  const res = await fetch(`${GMAIL_API}/profile`, { headers: { Authorization: `Bearer ${accessToken}` } });
  const data = (await res.json().catch(() => ({}))) as { emailAddress?: string };
  return data.emailAddress ?? 'Gmail';
}

/** Whether this user has connected Gmail (cheap check, no Google call). */
export async function gmailLinked(userId: string): Promise<boolean> {
  if (!gmailConfigured()) return false;
  const { data } = await getAdminClient().from('gmail_connections').select('user_id').eq('user_id', userId).maybeSingle();
  return Boolean(data);
}

/** Access token for a connected user, or null when Gmail is not connected (or access was revoked). */
export async function accessTokenFor(userId: string): Promise<{ token: string; email: string } | null> {
  const admin = getAdminClient();
  const { data } = await admin.from('gmail_connections').select('email, refresh_token_enc').eq('user_id', userId).maybeSingle();
  if (!data) return null;
  let refresh: string;
  try {
    refresh = await decryptText(data.refresh_token_enc);
  } catch {
    return null;
  }
  const t = await tokenRequest({ refresh_token: refresh, grant_type: 'refresh_token' });
  if (!t.access_token) {
    if (t.error === 'invalid_grant') await admin.from('gmail_connections').delete().eq('user_id', userId);
    return null;
  }
  return { token: t.access_token, email: data.email };
}

// ---------------------------------------------------------------------------
// Reading mail
// ---------------------------------------------------------------------------

/** Mails like OTPs, passwords and bank alerts are never read out or sent to the AI. */
const SENSITIVE_MAIL = /\b(otp|one[- ]time|verification code|security code|passcode|password|pin|cvv|login code|2fa|debited|credited|transaction|account statement|a\/c|upi)\b/i;

interface Header {
  name: string;
  value: string;
}
interface Part {
  mimeType?: string;
  body?: { data?: string };
  parts?: Part[];
  headers?: Header[];
}
interface RawMessage {
  id: string;
  threadId: string;
  snippet?: string;
  labelIds?: string[];
  payload?: Part;
}

async function gmailFetch<T>(token: string, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${GMAIL_API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    console.error('Gmail API error', res.status, (await res.text().catch(() => '')).slice(0, 300));
    throw new Error(`Gmail did not respond (${res.status}).`);
  }
  return (await res.json()) as T;
}

function header(msg: RawMessage, name: string): string {
  return msg.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? '';
}

function decodePart(data: string): string {
  return dec.decode(fromB64Url(data));
}

function bodyText(part: Part | undefined): string {
  if (!part) return '';
  if (part.mimeType === 'text/plain' && part.body?.data) return decodePart(part.body.data);
  for (const p of part.parts ?? []) {
    const t = bodyText(p);
    if (t) return t;
  }
  if (part.mimeType === 'text/html' && part.body?.data) {
    return decodePart(part.body.data)
      .replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>');
  }
  return '';
}

/** Removes quoted older replies and extra blank lines so only the new text is kept. */
function cleanBody(text: string): string {
  const lines = text.replace(/\r/g, '').split('\n');
  const cut = lines.findIndex((l) => /^On .+wrote:$/.test(l.trim()) || /^-{2,}\s*Original Message/i.test(l.trim()));
  return (cut > 0 ? lines.slice(0, cut) : lines)
    .filter((l) => !l.trim().startsWith('>'))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface MailSummary {
  email_id: string;
  from: string;
  subject: string;
  date: string;
  unread: boolean;
  preview: string;
}

export async function listMail(token: string, opts: { query?: string; unreadOnly?: boolean; max?: number }): Promise<MailSummary[]> {
  const q = [opts.unreadOnly === false ? '' : 'is:unread', 'in:inbox', '-category:promotions', '-category:social', opts.query ?? '']
    .filter(Boolean)
    .join(' ');
  const max = Math.min(Math.max(opts.max ?? 8, 1), 15);
  const list = await gmailFetch<{ messages?: { id: string }[] }>(token, `/messages?maxResults=${max}&q=${encodeURIComponent(q)}`);
  const ids = (list.messages ?? []).map((m) => m.id);
  const msgs = await Promise.all(
    ids.map((id) =>
      gmailFetch<RawMessage>(token, `/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`),
    ),
  );
  return msgs.map((m) => {
    const subject = header(m, 'Subject') || '(no subject)';
    const sensitive = SENSITIVE_MAIL.test(`${subject} ${m.snippet ?? ''}`);
    return {
      email_id: m.id,
      from: header(m, 'From'),
      subject: sensitive ? '[hidden: OTP / bank / security mail]' : subject,
      date: header(m, 'Date'),
      unread: (m.labelIds ?? []).includes('UNREAD'),
      preview: sensitive ? '' : (m.snippet ?? '').slice(0, 160),
    };
  });
}

export async function readMail(token: string, id: string) {
  const m = await gmailFetch<RawMessage>(token, `/messages/${encodeURIComponent(id)}?format=full`);
  const subject = header(m, 'Subject') || '(no subject)';
  const text = cleanBody(bodyText(m.payload));
  if (SENSITIVE_MAIL.test(`${subject} ${text.slice(0, 500)}`)) {
    return { email_id: m.id, from: header(m, 'From'), subject: '[hidden]', note: 'This looks like an OTP / bank / security mail, so J does not read it. Ask the user to open it in Gmail.' };
  }
  return {
    email_id: m.id,
    from: header(m, 'From'),
    to: header(m, 'To'),
    subject,
    date: header(m, 'Date'),
    text: text.length > 2500 ? `${text.slice(0, 2500)}...` : text,
  };
}

// ---------------------------------------------------------------------------
// Drafts (never sends)
// ---------------------------------------------------------------------------

function encodeHeader(value: string): string {
  // Non-ASCII (Hindi, emoji) subjects must be encoded for email headers.
  return /^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${btoa(String.fromCharCode(...enc.encode(value)))}?=`;
}

function bodyBase64(text: string): string {
  const bytes = enc.encode(text);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/.{76}/g, '$&\r\n');
}

export async function createDraft(
  token: string,
  opts: { to?: string; subject?: string; body: string; replyToId?: string },
): Promise<{ draftId: string; to: string; subject: string }> {
  let to = opts.to?.trim() ?? '';
  let subject = opts.subject?.trim() ?? '';
  let threadId: string | undefined;
  const extra: string[] = [];

  if (opts.replyToId) {
    const orig = await gmailFetch<RawMessage>(
      token,
      `/messages/${encodeURIComponent(opts.replyToId)}?format=metadata&metadataHeaders=From&metadataHeaders=Reply-To&metadataHeaders=Subject&metadataHeaders=Message-ID&metadataHeaders=References`,
    );
    threadId = orig.threadId;
    to = to || header(orig, 'Reply-To') || header(orig, 'From');
    const origSubject = header(orig, 'Subject');
    subject = subject || (/^re:/i.test(origSubject) ? origSubject : `Re: ${origSubject}`);
    const messageId = header(orig, 'Message-ID');
    if (messageId) {
      extra.push(`In-Reply-To: ${messageId}`, `References: ${[header(orig, 'References'), messageId].filter(Boolean).join(' ')}`);
    }
  }
  if (!to) throw new Error('Who should the email go to? (to is missing)');

  const raw = [
    `To: ${to}`,
    `Subject: ${encodeHeader(subject || '(no subject)')}`,
    ...extra,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    bodyBase64(opts.body),
  ].join('\r\n');

  const draft = await gmailFetch<{ id: string }>(token, '/drafts', {
    method: 'POST',
    body: JSON.stringify({ message: { raw: toB64Url(enc.encode(raw)), ...(threadId ? { threadId } : {}) } }),
  });
  return { draftId: draft.id, to, subject: subject || '(no subject)' };
}

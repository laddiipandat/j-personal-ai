// Gmail connection for the signed-in user: status, connect, finish connecting, disconnect.
// The refresh token is stored encrypted and only the server can read it.

import { getAdminClient, getUserClient, HttpError, json, logAction, serve } from '../_server/http.ts';
import { accessTokenFor, authUrl, decryptText, encryptText, gmailConfigured, makeState, revokeToken } from '../_server/gmail.ts';

serve(async (req) => {
  const { supabase, user } = await getUserClient(req);
  const body = (await req.json().catch(() => ({}))) as { action?: string; blob?: string };
  const admin = getAdminClient();

  switch (body.action) {
    case 'status': {
      if (!gmailConfigured()) return json({ configured: false, connected: false });
      const { data } = await admin.from('gmail_connections').select('email').eq('user_id', user.id).maybeSingle();
      return json({ configured: true, connected: Boolean(data), email: data?.email ?? null });
    }

    case 'connect': {
      if (!gmailConfigured()) throw new HttpError('Gmail abhi server par setup nahi hai.', 400);
      return json({ url: authUrl(await makeState(user.id)) });
    }

    case 'finish': {
      // The callback hands back an encrypted bundle; it is only accepted by the same J user who
      // started connecting, so nobody can attach their Gmail to someone else's J (or the reverse).
      if (typeof body.blob !== 'string' || body.blob.length > 4000) throw new HttpError('Invalid request.', 400);
      let bundle: { u?: string; email?: string; rt?: string; e?: number };
      try {
        bundle = JSON.parse(await decryptText(body.blob));
      } catch {
        throw new HttpError('Gmail connect link kharab ho gaya. Dobara Connect dabao.', 400);
      }
      if (bundle.u !== user.id || !bundle.rt || !bundle.e || bundle.e < Date.now()) {
        throw new HttpError('Ye Gmail connect link aapke account ka nahi hai ya purana ho gaya. Dobara Connect dabao.', 400);
      }
      const { error } = await admin.from('gmail_connections').upsert({
        user_id: user.id,
        email: bundle.email ?? 'Gmail',
        refresh_token_enc: await encryptText(bundle.rt),
        updated_at: new Date().toISOString(),
      });
      if (error) throw new HttpError(`Gmail save nahi hua: ${error.message}`, 500);
      await logAction(supabase, user.id, 'gmail_connected', 'succeeded', null, { email: bundle.email });
      return json({ connected: true, email: bundle.email });
    }

    case 'disconnect': {
      const { data } = await admin.from('gmail_connections').select('refresh_token_enc').eq('user_id', user.id).maybeSingle();
      if (data) {
        try {
          await revokeToken(await decryptText(data.refresh_token_enc));
        } catch {
          // token unreadable; deleting the row is still enough on our side
        }
        await admin.from('gmail_connections').delete().eq('user_id', user.id);
        await logAction(supabase, user.id, 'gmail_disconnected', 'succeeded', null);
      }
      return json({ connected: false });
    }

    case 'test': {
      const access = await accessTokenFor(user.id);
      return json({ ok: Boolean(access), email: access?.email ?? null });
    }

    default:
      throw new HttpError('Unknown action.', 400);
  }
});

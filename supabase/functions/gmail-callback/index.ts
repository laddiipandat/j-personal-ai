// Google sends the user back here after they allow Gmail access (a browser GET, no J login header).
// We check the signed state, swap the code for tokens, and send the user back to J with an
// encrypted bundle. J's app then finishes the connection as the signed-in user (see ../gmail).

import { encryptText, exchangeCode, gmailSettings, profileEmail, readState } from '../_server/gmail.ts';

function back(appUrl: string, params: Record<string, string>): Response {
  const url = `${appUrl}/?${new URLSearchParams({ view: 'integrations', ...params })}`;
  return new Response(null, { status: 302, headers: { Location: url } });
}

Deno.serve(async (req) => {
  let appUrl = 'https://j-personal-ai.vercel.app';
  try {
    const settings = gmailSettings();
    appUrl = settings.appUrl;
    const url = new URL(req.url);
    const error = url.searchParams.get('error');
    if (error) return back(appUrl, { gmail_error: error === 'access_denied' ? 'Aapne permission nahi di.' : `Google error: ${error}` });

    const userId = await readState(url.searchParams.get('state') ?? '');
    if (!userId) return back(appUrl, { gmail_error: 'Link purana ho gaya. J mein dobara Connect Gmail dabao.' });

    const code = url.searchParams.get('code');
    if (!code) return back(appUrl, { gmail_error: 'Google ne code nahi bheja.' });

    const tokens = await exchangeCode(code);
    if (!tokens.refresh_token || !tokens.access_token) {
      return back(appUrl, {
        gmail_error: 'Google ne pakki permission nahi di. myaccount.google.com/permissions par J ko hata kar dobara Connect karo.',
      });
    }
    const email = await profileEmail(tokens.access_token);
    const blob = await encryptText(JSON.stringify({ u: userId, email, rt: tokens.refresh_token, e: Date.now() + 10 * 60_000 }));
    return back(appUrl, { gmail: blob });
  } catch (e) {
    console.error('gmail-callback failed', e);
    return back(appUrl, { gmail_error: 'Gmail connect nahi ho paya. Thodi der baad dobara try karo.' });
  }
});

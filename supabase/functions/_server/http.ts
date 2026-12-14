// Deno-only helpers shared by the edge functions.

import { createClient, type SupabaseClient, type User } from 'npm:@supabase/supabase-js@2';

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

export class HttpError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

/** Creates a Supabase client that acts as the signed-in user (Row Level Security applies). */
export async function getUserClient(req: Request): Promise<{ supabase: SupabaseClient; user: User }> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader) throw new HttpError('Please sign in first.', 401);
  // Prefer the public key the app itself sent (always a currently valid key for this project);
  // the env var can hold a legacy key that new projects have disabled.
  const anonKey = req.headers.get('apikey') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || Deno.env.get('SUPABASE_ANON_KEY');
  const url = Deno.env.get('SUPABASE_URL');
  if (!anonKey || !url) throw new HttpError('Server is missing Supabase settings.', 500);
  const supabase = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data, error } = await supabase.auth.getUser();
  if (error || !data?.user) throw new HttpError('Please sign in again.', 401);
  return { supabase, user: data.user };
}

/** Service-role client. Server-only; never send this key to the browser. */
export function getAdminClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new HttpError('Server is missing Supabase admin settings.', 500);
  return createClient(url, key, { auth: { persistSession: false } });
}

/** Wraps a handler with CORS, POST-only and error handling. */
export function serve(handler: (req: Request) => Promise<Response>): void {
  Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
    if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
    try {
      return await handler(req);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error('Unhandled error', e);
      return json({ error: 'Something went wrong on the server.' }, 500);
    }
  });
}

/** Writes an entry to the append-only audit log. Failures are logged, not thrown. */
export async function logAction(
  supabase: SupabaseClient,
  userId: string,
  action: string,
  status: 'requested' | 'approved' | 'succeeded' | 'failed' | 'rejected',
  target: string | null,
  details: Record<string, unknown> = {},
): Promise<void> {
  const { error } = await supabase.from('action_logs').insert({ user_id: userId, action, status, target, details });
  if (error) console.error('Could not write action log', error.message);
}

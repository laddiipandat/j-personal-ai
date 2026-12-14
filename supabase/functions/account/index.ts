// Data deletion controls.
// Body: { action: 'delete_data' }    removes all chats, memories, files, tasks... but keeps the login
//       { action: 'delete_account' } removes everything including the login (cannot be undone)

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { getAdminClient, getUserClient, HttpError, json, serve } from '../_server/http.ts';

const USER_TABLES = [
  'action_requests',
  'document_chunks',
  'documents',
  'notes',
  'messages',
  'conversations',
  'memories',
  'reminders',
  'tasks',
  'calendar_events',
  'push_subscriptions',
  'integrations',
];

async function removeStoredFiles(admin: SupabaseClient, userId: string): Promise<void> {
  // Files live at <user id>/<document id>/<file name>.
  const { data: folders } = await admin.storage.from('documents').list(userId, { limit: 1000 });
  for (const folder of folders ?? []) {
    const prefix = `${userId}/${folder.name}`;
    const { data: files } = await admin.storage.from('documents').list(prefix, { limit: 1000 });
    const paths = (files ?? []).map((f) => `${prefix}/${f.name}`);
    if (paths.length) {
      const { error } = await admin.storage.from('documents').remove(paths);
      if (error) throw new HttpError('Could not delete stored files.', 500);
    }
  }
}

serve(async (req) => {
  const { user } = await getUserClient(req);
  const body = await req.json().catch(() => ({}));
  const action = body?.action;
  if (action !== 'delete_data' && action !== 'delete_account') throw new HttpError('Unknown action.', 400);

  const admin = getAdminClient();
  await removeStoredFiles(admin, user.id);

  if (action === 'delete_account') {
    // Every table references auth.users with ON DELETE CASCADE, so this removes all rows too.
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) throw new HttpError('Could not delete the account.', 500);
    return json({ deleted: 'account' });
  }

  for (const table of USER_TABLES) {
    const { error } = await admin.from(table).delete().eq('user_id', user.id);
    if (error) throw new HttpError(`Could not delete ${table}.`, 500);
  }
  await admin.from('profiles').update({ display_name: null }).eq('id', user.id);
  // The audit log is kept as a record that the deletion happened.
  await admin.from('action_logs').insert({ user_id: user.id, action: 'delete_all_data', status: 'succeeded', target: null, details: {} });
  return json({ deleted: 'data' });
});

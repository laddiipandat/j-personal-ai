// Approve or reject an action J proposed (deleting or cancelling something).
// Body: { requestId: string, decision: 'approve' | 'reject' }

import { isApprovalTool } from '../_shared/events.ts';
import { executeApproved } from '../_server/actions.ts';
import { getUserClient, HttpError, json, logAction, serve } from '../_server/http.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

serve(async (req) => {
  const { supabase, user } = await getUserClient(req);
  const body = await req.json().catch(() => ({}));
  const requestId = body?.requestId;
  const decision = body?.decision;
  if (typeof requestId !== 'string' || !UUID_RE.test(requestId)) throw new HttpError('Invalid request id.', 400);
  if (decision !== 'approve' && decision !== 'reject') throw new HttpError('Decision must be approve or reject.', 400);

  const { data: request, error } = await supabase
    .from('action_requests')
    .select('id, tool, args, status, summary')
    .eq('id', requestId)
    .maybeSingle();
  if (error || !request) throw new HttpError('Request not found.', 404);
  if (request.status !== 'pending') throw new HttpError('This request was already decided.', 409);
  if (!isApprovalTool(request.tool)) throw new HttpError('Unknown action.', 400);
  const targetId = String((request.args as { id?: string })?.id ?? '');

  const decidedAt = new Date().toISOString();

  if (decision === 'reject') {
    const { error: updateError } = await supabase
      .from('action_requests')
      .update({ status: 'rejected', decided_at: decidedAt })
      .eq('id', requestId)
      .eq('status', 'pending');
    if (updateError) throw new HttpError('Could not save your decision.', 500);
    await logAction(supabase, user.id, request.tool, 'rejected', targetId, { request_id: requestId });
    return json({ status: 'rejected' });
  }

  await logAction(supabase, user.id, request.tool, 'approved', targetId, { request_id: requestId });
  let status: 'succeeded' | 'failed';
  let result: string;
  try {
    result = await executeApproved(supabase, request.tool, targetId);
    status = 'succeeded';
  } catch (e) {
    result = e instanceof Error ? e.message : 'Action failed.';
    status = 'failed';
  }
  await supabase
    .from('action_requests')
    .update({ status, result, decided_at: decidedAt })
    .eq('id', requestId)
    .eq('status', 'pending');
  await logAction(supabase, user.id, request.tool, status, targetId, { request_id: requestId, result });
  return json({ status, result }, status === 'succeeded' ? 200 : 422);
});

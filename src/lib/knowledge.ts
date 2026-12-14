import { chunkText } from '../../supabase/functions/_shared/chunk.ts';
import { extractText, MAX_FILE_BYTES } from './extract';
import { supabase } from './supabase';
import type { DocumentRecord } from './types';

const BUCKET = 'documents';

function fail(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

export async function listDocuments(): Promise<DocumentRecord[]> {
  const { data, error } = await supabase
    .from('documents')
    .select('id, name, mime_type, size_bytes, storage_path, status, error, char_count, truncated, created_at')
    .order('created_at', { ascending: false });
  fail(error);
  return (data ?? []) as DocumentRecord[];
}

function safeName(name: string): string {
  return name.replace(/[^\w.\- ]+/g, '_').slice(0, 120) || 'file';
}

/**
 * Uploads a file, extracts its text and stores searchable chunks.
 * The document is marked "ready" only after every chunk was saved.
 */
export async function uploadDocument(userId: string, file: File): Promise<void> {
  if (file.size > MAX_FILE_BYTES) throw new Error('File 20 MB se chhoti honi chahiye.');

  const docId = crypto.randomUUID();
  const path = `${userId}/${docId}/${safeName(file.name)}`;

  const { error: insertError } = await supabase.from('documents').insert({
    id: docId,
    name: file.name.slice(0, 255),
    mime_type: file.type || null,
    size_bytes: file.size,
    storage_path: path,
    status: 'processing',
  });
  fail(insertError);

  try {
    const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, file, {
      contentType: file.type || 'application/octet-stream',
      upsert: false,
    });
    if (uploadError) throw new Error(`Upload failed: ${uploadError.message}`);

    const text = await extractText(file);
    const { chunks, truncated } = chunkText(text);
    if (chunks.length === 0) throw new Error('Is file mein koi text nahi mila.');

    for (let i = 0; i < chunks.length; i += 50) {
      const rows = chunks.slice(i, i + 50).map((content, j) => ({ document_id: docId, chunk_index: i + j, content }));
      const { error } = await supabase.from('document_chunks').insert(rows);
      if (error) throw new Error(`Could not save document text: ${error.message}`);
    }

    const { error: doneError } = await supabase
      .from('documents')
      .update({ status: 'ready', char_count: text.length, truncated, error: null })
      .eq('id', docId);
    fail(doneError);
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Processing failed.';
    await supabase.from('documents').update({ status: 'failed', error: message.slice(0, 500) }).eq('id', docId);
    throw new Error(message);
  }
}

export async function deleteDocument(doc: DocumentRecord): Promise<void> {
  const { error: storageError } = await supabase.storage.from(BUCKET).remove([doc.storage_path]);
  if (storageError) throw new Error(`Could not delete the file: ${storageError.message}`);
  const { error } = await supabase.from('documents').delete().eq('id', doc.id);
  fail(error);
  await supabase.from('action_logs').insert({ action: 'delete_document', target: doc.id, status: 'succeeded' });
}

export async function downloadUrl(doc: DocumentRecord): Promise<string> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(doc.storage_path, 60);
  if (error || !data) throw new Error('Download link nahi ban paya.');
  return data.signedUrl;
}

export interface KnowledgeHit {
  source_type: 'document' | 'note';
  source_id: string;
  source_name: string;
  content: string;
}

export async function searchKnowledge(query: string): Promise<KnowledgeHit[]> {
  const { data, error } = await supabase.rpc('search_knowledge', { query, max_results: 20 });
  fail(error);
  return (data ?? []) as KnowledgeHit[];
}

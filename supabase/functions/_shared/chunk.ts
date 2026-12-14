// Splits document text into overlapping chunks for search. Pure; used by the app and tests.

export const CHUNK_SIZE = 1500;
export const CHUNK_OVERLAP = 200;
export const MAX_CHUNKS = 400;

export interface ChunkResult {
  chunks: string[];
  truncated: boolean;
}

export function chunkText(text: string, size = CHUNK_SIZE, overlap = CHUNK_OVERLAP, maxChunks = MAX_CHUNKS): ChunkResult {
  const clean = text.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length) {
    if (chunks.length >= maxChunks) return { chunks, truncated: true };
    let end = Math.min(start + size, clean.length);
    if (end < clean.length) {
      // Prefer to break at a paragraph, line or word boundary in the last third of the window.
      const window = clean.slice(start, end);
      const minBreak = Math.floor(size * 0.66);
      const breakAt = Math.max(window.lastIndexOf('\n\n'), window.lastIndexOf('\n'), window.lastIndexOf('. '), window.lastIndexOf(' '));
      if (breakAt >= minBreak) end = start + breakAt + 1;
    }
    const piece = clean.slice(start, end).trim();
    if (piece) chunks.push(piece);
    if (end >= clean.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return { chunks, truncated: false };
}

// Turns an uploaded file into plain text, in the browser (free; no server CPU limits).
// Heavy libraries are loaded only when a file of that type is uploaded.

import { invokeFunction } from './api';

export const ACCEPTED_FILES =
  '.pdf,.docx,.xlsx,.xls,.csv,.txt,.md,.json,.png,.jpg,.jpeg,.webp,.gif,application/pdf,image/*,text/*';

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

export class UnsupportedFileError extends Error {}

function extension(name: string): string {
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i + 1).toLowerCase() : '';
}

export function fileKind(file: File): 'pdf' | 'docx' | 'sheet' | 'text' | 'image' | 'unsupported' {
  const ext = extension(file.name);
  if (ext === 'pdf' || file.type === 'application/pdf') return 'pdf';
  if (ext === 'docx') return 'docx';
  if (ext === 'xlsx' || ext === 'xls' || ext === 'csv') return 'sheet';
  if (['txt', 'md', 'json'].includes(ext) || file.type.startsWith('text/')) return 'text';
  if (file.type.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) return 'image';
  return 'unsupported';
}

async function extractPdf(file: File): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const line = content.items.map((item) => ('str' in item ? item.str : '')).join(' ');
    pages.push(`[Page ${p}]\n${line}`);
  }
  const text = pages.join('\n\n');
  if (text.replace(/\[Page \d+\]/g, '').trim().length < 20) {
    throw new UnsupportedFileError('Is PDF mein padhne layak text nahi mila (shayad scan kiya hua hai). Page ki photo upload karke try karo.');
  }
  return text;
}

async function extractDocx(file: File): Promise<string> {
  const mammoth = (await import('mammoth')) as unknown as {
    extractRawText(input: { arrayBuffer: ArrayBuffer }): Promise<{ value: string }>;
    default?: { extractRawText(input: { arrayBuffer: ArrayBuffer }): Promise<{ value: string }> };
  };
  const lib = mammoth.default ?? mammoth;
  const result = await lib.extractRawText({ arrayBuffer: await file.arrayBuffer() });
  return result.value;
}

async function extractSheet(file: File): Promise<string> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(await file.arrayBuffer());
  return workbook.SheetNames.map((name) => `[Sheet: ${name}]\n${XLSX.utils.sheet_to_csv(workbook.Sheets[name])}`).join('\n\n');
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('File padhi nahi ja saki.'));
    reader.readAsDataURL(file);
  });
}

async function extractImage(file: File): Promise<string> {
  if (file.size > MAX_IMAGE_BYTES) throw new UnsupportedFileError('Image 4 MB se chhoti honi chahiye.');
  const dataUrl = await readAsDataUrl(file);
  const { text } = await invokeFunction<{ text: string }>('extract-image', { dataUrl, name: file.name });
  return text;
}

export async function extractText(file: File): Promise<string> {
  switch (fileKind(file)) {
    case 'pdf':
      return extractPdf(file);
    case 'docx':
      return extractDocx(file);
    case 'sheet':
      return extractSheet(file);
    case 'text':
      return file.text();
    case 'image':
      return extractImage(file);
    default:
      throw new UnsupportedFileError('Ye file type abhi support nahi hai. PDF, Word (.docx), Excel, CSV, text ya image upload karo.');
  }
}

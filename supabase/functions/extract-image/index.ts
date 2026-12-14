// Reads an uploaded image with the AI model's vision and returns its text and a description,
// so the image becomes searchable in the knowledge base.
// Body: { dataUrl: "data:image/png;base64,...", name: string }

import { AiError, chatCompletion, readAiConfig } from '../_shared/ai.ts';
import { getUserClient, HttpError, json, serve } from '../_server/http.ts';

const MAX_DATA_URL_CHARS = 6_000_000; // about 4.5 MB of image data
const DATA_URL_RE = /^data:image\/(png|jpeg|webp|gif|heic|heif);base64,[A-Za-z0-9+/=]+$/;

serve(async (req) => {
  const ai = readAiConfig((k) => Deno.env.get(k));
  if (!ai) throw new HttpError('AI is not configured on the server.', 500);
  await getUserClient(req);

  const body = await req.json().catch(() => ({}));
  const dataUrl = body?.dataUrl;
  const name = typeof body?.name === 'string' ? body.name.slice(0, 200) : 'image';
  if (typeof dataUrl !== 'string' || dataUrl.length > MAX_DATA_URL_CHARS || !DATA_URL_RE.test(dataUrl)) {
    throw new HttpError('Unsupported or too large image (max about 4.5 MB; PNG, JPEG, WebP, GIF or HEIC).', 400);
  }

  try {
    const res = await chatCompletion(ai, [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text:
              `This image is "${name}", uploaded by a user to their personal knowledge base. ` +
              'First write all readable text in it exactly as it appears (keep line breaks). ' +
              'Then, after a line "DESCRIPTION:", describe what the image shows in 2-5 sentences. ' +
              'If there is no text, write "(no text)" first. Do not guess at unreadable text.',
          },
          { type: 'image_url', image_url: { url: dataUrl } },
        ],
      },
    ]);
    const text = res.content?.trim();
    if (!text) throw new HttpError('The AI could not read this image.', 422);
    return json({ text });
  } catch (e) {
    if (e instanceof AiError) throw new HttpError(e.message, 502);
    throw e;
  }
});

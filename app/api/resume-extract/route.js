import { apiError, apiJSON, readBody, RequestError, requireRecruiterSession } from '@/lib/api';
import { extractResumeText, MAX_RESUME_BYTES } from '@/lib/extractResumeText';

export const runtime = 'nodejs';

export async function POST(request) {
  try {
    await requireRecruiterSession(request);
    const contentType = request.headers.get('content-type');
    if (!contentType?.startsWith('multipart/form-data;')) throw new RequestError(400, 'Choose a resume file.');

    const bytes = await readBody(request, MAX_RESUME_BYTES + 16_384);
    const multipart = new Request(request.url, {
      method: 'POST', headers: { 'content-type': contentType }, body: bytes,
    });
    const form = await multipart.formData().catch(() => null);
    const file = form?.get('file');
    if (typeof file?.arrayBuffer !== 'function') throw new RequestError(400, 'Choose a resume file.');
    if (file.size > MAX_RESUME_BYTES) throw new RequestError(413, 'File is too large. Max size is 5 MB.');

    let text;
    try {
      text = await extractResumeText(Buffer.from(await file.arrayBuffer()), file.name);
    } catch {
      throw new RequestError(422, 'Could not read this file. Use a text-based PDF, DOCX, TXT, or Markdown file.');
    }

    if (text.length < 40) throw new RequestError(422, 'Too little text was found. If this is a scan, paste the resume text.');
    return apiJSON({ text, chars: text.length });
  } catch (error) {
    return apiError(error, 'Could not read this file.');
  }
}

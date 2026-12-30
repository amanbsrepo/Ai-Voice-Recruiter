import axios from 'axios';
import { recruiterHeaders } from './supabaseClient';

export const resumeFileLimitMB = 5;
export const resumeFileTypes = '.pdf,.docx,.txt,.md';

export async function uploadResumeText(file) {
  if (file.size > resumeFileLimitMB * 1024 * 1024) throw new Error('Choose a resume of 5 MB or less.');
  const body = new FormData();
  body.append('file', file);
  const response = await axios.post('/api/resume-extract', body, { headers: await recruiterHeaders() });
  return response.data.text;
}

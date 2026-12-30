import { cookies } from 'next/headers';
import { demoCookie, demoEnabled, offlineMode } from './offline.js';

// For pages and layouts. API routes use demoRequest() instead.
export async function demoVisitor() {
  return offlineMode || (demoEnabled && (await cookies()).get(demoCookie)?.value === '1');
}

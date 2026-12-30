import { offlineEmailSchema } from './contracts.js';

export function simulateEmail(message) {
  offlineEmailSchema.parse(message);
  return { status: 'simulated', delivered: false };
}

import { phase5Enabled } from '@/lib/voice/service';
import { liveVoiceEnabled } from '@/lib/voice/liveConfig';
import { demoVisitor } from '@/lib/demoSession';
import JoinInterview from './JoinInterview';

export default async function InterviewPage() {
  if (await demoVisitor()) return <JoinInterview />;
  return <JoinInterview durable={phase5Enabled() || liveVoiceEnabled()} live={liveVoiceEnabled()} />;
}

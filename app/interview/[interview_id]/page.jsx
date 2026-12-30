import { phase5Enabled } from '@/lib/voice/service';
import { liveVoiceEnabled } from '@/lib/voice/liveConfig';
import JoinInterview from './JoinInterview';

export default function InterviewPage() {
  return <JoinInterview durable={phase5Enabled() || liveVoiceEnabled()} live={liveVoiceEnabled()} />;
}

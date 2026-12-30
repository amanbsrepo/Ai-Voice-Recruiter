import { phase5Enabled } from '@/lib/voice/service';
import DurableVoice from '../start/DurableVoice';
import LegacyCompletion from './LegacyCompletion';
import { liveVoiceEnabled } from '@/lib/voice/liveConfig';

export default function InterviewComplete() {
  if (liveVoiceEnabled()) return <DurableVoice live />;
  return phase5Enabled() ? <DurableVoice /> : <LegacyCompletion />;
}

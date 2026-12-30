import { phase5Enabled } from '@/lib/voice/service';
import DurableVoice from '../start/DurableVoice';
import LegacyCompletion from './LegacyCompletion';
import { demoVisitor } from '@/lib/demoSession';
import { liveVoiceEnabled } from '@/lib/voice/liveConfig';

export default async function InterviewComplete() {
  if (await demoVisitor()) return <LegacyCompletion />;
  if (liveVoiceEnabled()) return <DurableVoice live />;
  return phase5Enabled() ? <DurableVoice /> : <LegacyCompletion />;
}

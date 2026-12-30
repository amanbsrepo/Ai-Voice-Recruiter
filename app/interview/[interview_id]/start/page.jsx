import { phase5Enabled } from '@/lib/voice/service';
import DemoInterview from './DemoInterview';
import DurableVoice from './DurableVoice';
import LegacyVoice from './LegacyVoice';
import { liveVoiceEnabled } from '@/lib/voice/liveConfig';
import { demoVisitor } from '@/lib/demoSession';

export default async function StartInterview() {
  if (await demoVisitor()) return <DemoInterview />;
  const liveTest = process.env.NODE_ENV === 'development' && process.env.VOICE_STAGE4_LIVE_TEST === 'true';
  return phase5Enabled() ? <DurableVoice /> : <LegacyVoice liveTest={liveTest} liveWorkflow={liveVoiceEnabled()} />;
}

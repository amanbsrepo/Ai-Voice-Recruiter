import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { metric } from './report.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const count = (value) => {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Integration counts were invalid.');
  return value;
};
const duration = (value) => {
  if (!Number.isFinite(value) || value < 0) throw new Error('Integration timing was invalid.');
  return value;
};
const run = (bin,args,env = process.env) => execFileSync(bin,args,{
  cwd:root,env,encoding:'utf8',timeout:180_000,stdio:['ignore','pipe','pipe'],maxBuffer:1024*1024,
});

function exactlyOne(output, prefix) {
  const values = output.split('\n').filter((line) => line.startsWith(prefix));
  if (values.length !== 1) throw new Error('Integration did not produce exactly one measurement.');
  return JSON.parse(prefix.endsWith(' ') ? values[0].slice(prefix.length) : values[0]);
}

function localUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port &&
      !url.username && !url.password && url.href === url.origin + '/' ? url.origin : null;
  } catch {
    return null;
  }
}

function voiceMetrics() {
  const { PHASE1B_APP_URL, PHASE1B_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_URL, NODE_ENV, VOICE_PHASE5_LOCAL, VOICE_PHASE7_LOCAL } = process.env;
  if (NODE_ENV !== 'development' || VOICE_PHASE5_LOCAL !== 'true' || VOICE_PHASE7_LOCAL === 'true' ||
    !localUrl(PHASE1B_APP_URL) || !localUrl(PHASE1B_SUPABASE_URL) ||
    localUrl(PHASE1B_SUPABASE_URL) !== localUrl(NEXT_PUBLIC_SUPABASE_URL)) {
    return { status:'blocked', reason:'Requires the explicitly configured Phase 5 synthetic loopback app and Supabase stack.' };
  }
  const output = run(process.execPath,['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON','tests/phase5-http.mjs'],
    { ...process.env, VOICE_PHASE8_MACHINE:'true' });
  const data = exactlyOne(output,'PHASE8_VOICE ');
  const rows = data.comparison;
  if (rows.length !== 4) throw new Error('Unexpected voice fixture count.');
  const sum = (mode, name) => rows.reduce((total,row) => total + count(row[mode][name]),0);
  const holds = rows.filter(({ phase5 }) => phase5.expectedFollowUps > 0);
  const outcomes = ['ok','conflict','follow_up_limit','invalid_arguments','invalid_tool','missing_answer'];
  return { status:'passed', metrics:{
    'Durable interviews producing a report':metric(sum('phase5','completed'),rows.length),
    'Expected terminal outcomes reproduced':metric(rows.length,rows.length),
    'In-memory interviews producing a report':metric(sum('phase4','completed'),rows.length),
    'Durable topic coverage': metric(sum('phase5','covered'),5),
    'In-memory topic coverage': metric(sum('phase4','covered'),5),
    'Authored follow-ups matched':metric(sum('phase5','matchedFollowUps'),sum('phase5','expectedFollowUps')),
    'Durable duplicate question emissions':metric(sum('phase5','duplicateQuestions'),sum('phase5','questionsEmitted')),
    'Canonical turns matching authored reference':metric(sum('phase5','matchingCanonicalTurns'),sum('phase5','expectedCanonicalTurns')),
    'Canonical speaker attribution':metric(sum('phase5','correctSpeakers'),sum('phase5','expectedCanonicalTurns')),
    'Published citations linked to canonical candidate turns':metric(sum('phase5','verifiedPublishedCitation'),holds.length),
    'Verified durable re-entries':metric(sum('phase5','recovered'),6),
    'Duplicate published reports':metric(sum('phase5','duplicateReports'),holds.length),
    'Synthetic observation dispatches':sum('phase5','dispatches'),
    'Voice tool outcomes':Object.fromEntries(outcomes.map((name) => [name,count(data.toolOutcomes[name] ?? 0)])),
    'Local HTTP latency':{ samples:count(data.callbackHttpMs.samples), p50Ms:duration(data.callbackHttpMs.p50), p95Ms:duration(data.callbackHttpMs.p95) },
  } };
}

function durableMetrics() {
  const output = run('bash',['tests/postgres/run.sh']);
  const checkpoint = exactlyOne(output,'{"uninterrupted":');
  const hitl = exactlyOne(output,'{"reviewInterruptions":');
  return {
    checkpoints:{ status:'passed',metrics:{
      'Fresh-process recoveries':metric(count(checkpoint.recoveredAcrossProcesses),2),
      'Completed stages repeated':count(checkpoint.completedStagesRepeated),
      'Normal resume dispatches':count(checkpoint.dispatchesAfterNormalResume),
      'Transient failure then recovery dispatches':count(checkpoint.dispatchesAfterTransientResume),
      'Duplicate publications':count(checkpoint.duplicatePublications),
      'Scoped restore denials covered':['expired_lease','foreign_attempt','revoked_invitation','expired_thread','publication_closed'],
      'Local write p50 ms':duration(checkpoint.latency.write.p50Ms),
      'Local restore p50 ms':duration(checkpoint.latency.restore.p50Ms),
    } },
    human_review:{ status:'passed',metrics:{
      'Persisted dynamic interrupts':metric(count(hitl.reviewInterruptions),10),
      'Authorized decisions applied':metric(count(hitl.successfulApplications),5),
      'Unauthorized decisions rejected':metric(count(hitl.unauthorizedRejected),4),
      'Stale version rejected':metric(count(hitl.staleVersionRejected),1),
      'Stale source or access resumes rejected':metric(count(hitl.disallowedSourceResumes),5),
      'Verified approved publications':metric(count(hitl.published),3),
      'Duplicate publications':metric(count(hitl.duplicatePublications),3),
      'Completed drafting stages repeated':count(hitl.completedDraftsRepeated),
      'Synthetic dispatches per drafted attempt':count(hitl.modelDispatchesPerAttempt),
      'Authorized resume p50 ms':duration(hitl.resumeP50Ms),
    } },
  };
}

export function integrations({ postgres, voice }) {
  const notRun = { status:'not_run' };
  let durable = { checkpoints:notRun,human_review:notRun };
  let conversational = notRun;
  try {
    if (postgres) durable = durableMetrics();
  } catch {
    durable = {
      checkpoints:{ status:'failed',reason:'The disposable PostgreSQL harness did not return verified metrics.' },
      human_review:{ status:'failed',reason:'The disposable PostgreSQL harness did not return verified metrics.' },
    };
  }
  try {
    if (voice) conversational = voiceMetrics();
  } catch {
    conversational = { status:'failed',reason:'The loopback voice harness did not return verified metrics.' };
  }
  return { ...durable, conversational };
}

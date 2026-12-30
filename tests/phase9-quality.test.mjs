import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareInterview, reviewResume } from '../lib/agents/preparation.js';
import { validateInterviewPlan } from '../lib/ai/chains.js';
import { planningContext } from '../lib/ai/context.js';
import { defaultInterviewSettings, questionListIssue, questionSlots, settingsIssue } from '../lib/interviewSettings.js';
import { validateObservations } from '../lib/contracts.js';
import { displayFeedback } from '../lib/interviews.js';
import { localPreparationEnabled } from '../lib/localPreparation.js';
import { minimizeSource, observationLabel } from '../lib/evidenceSafety.js';
import { adaptiveFollowUp, runVoiceTool } from '../lib/voice/tools.js';

const settings = { ...defaultInterviewSettings, questionCount: 5 };
const request = { jobPosition: 'Reliability Engineer', jobDescription: 'Verify queue monitoring alerts.', duration: '30 Min',
  type: ['Technical', 'Behavioral', 'Project-Based'], settings };
const options = { scope: { kind: 'offline' } };

for (const [difficulty, expected] of Object.entries({
  Easy: Array(5).fill('Easy'), Medium: Array(5).fill('Medium'), Hard: Array(5).fill('Hard'),
  Mixed: ['Easy', 'Easy', 'Medium', 'Medium', 'Hard'],
})) {
  test(`configured ${difficulty} plan matches its content, count, topics and approved types`, async () => {
    const configuration = { ...settings, difficulty };
    const result = await prepareInterview({ ...request, settings: configuration }, options);
    assert.equal(result.status, 'completed');
    const questions = result.value.interviewQuestions;
    assert.deepEqual(questions.map((item) => item.difficulty), expected);
    assert.equal(questionListIssue(configuration, questions), null);
    assert.ok(questions.every(({ question, grounding }) => /queue monitoring/i.test(question) &&
      grounding.requirements.includes('Q1')));
    assert.deepEqual([...new Set(questions.map(({ type }) => type))],request.type);
  });
}

test('weight adjustment, response time and follow-up allowance constrain the plan before dispatch', async () => {
  assert.deepEqual(questionSlots({ ...settings, mix: { Easy: 20, Medium: 40, Hard: 40 } }),
    ['Easy','Medium','Medium','Hard','Hard']);
  assert.match(settingsIssue('5 Min', { ...settings, difficulty:'Medium', questionCount:2 }), /at most 1/);
  assert.equal(settingsIssue('5 Min', { ...settings, difficulty:'Medium', questionCount:2, adaptiveFollowUps:false }), null);
  assert.match(settingsIssue('5 Min', settings), /at most 2/);
  assert.match(settingsIssue('5 Min', { ...settings, difficulty:'Easy', questionCount:3 }), /at most 2/);
  assert.equal(settingsIssue('5 Min', { ...settings, difficulty:'Easy', questionCount:3, adaptiveFollowUps:false }), null);
  const invalid = await prepareInterview({ ...request, duration: '5 Min' }, options);
  assert.equal(invalid.failure.code, 'invalid_input');
  assert.equal(invalid.diagnostics.dispatchCount, 0);
});

test('experience level changes working context in direct and native mock planning', async () => {
  const configured = { ...settings, difficulty:'Hard', questionCount:2 };
  for (const [experience, expectation] of [['Fresher',/class or personal project/],['Senior',/cross-team system/]]) {
    for (const plannerMode of ['direct','tools']) {
      const value = await prepareInterview({ ...request, settings:{ ...configured, experience } }, { ...options, plannerMode });
      assert.equal(value.status,'completed');
      assert.match(value.value.interviewQuestions[0].question,expectation);
    }
  }
});

test('planning rejects false difficulty labels, off-topic questions, candidate assumptions and employment fields', () => {
  const base = { jobPosition:request.jobPosition, duration:request.duration, type:request.type,
    settings:{ ...settings, difficulty:'Hard', questionCount:1 }, resumeEvidence:[], unclear:[],
    requirements:[{ id:'Q1', category:'technical', quote:'Verify queue monitoring alerts.' }] };
  const context = planningContext(base);
  const item = { type:'Technical', difficulty:'Hard', requirementIds:['Q1'], evidenceIds:[] };
  for (const question of ['What are queue monitoring alerts?', 'How would you debug a football injury under pressure?',
    'How did you lead queue monitoring architecture under load?', 'Would you shortlist the candidate when queue monitoring fails?']) {
    assert.throws(() => validateInterviewPlan(JSON.stringify({ interviewQuestions:[{ ...item, question }] }),context));
  }
  assert.throws(() => validateInterviewPlan(JSON.stringify({ interviewQuestions:[{ ...item,
    question:'How did you lead queue monitoring architecture under load?', evidenceIds:['E1'] }] }), {
    ...context,evidence:[{ id:'E1',quote:'I tested queue monitoring alerts.' }],
  }));
  assert.throws(() => validateInterviewPlan(JSON.stringify({ interviewQuestions:[{ ...item,
    question:'How would you debug queue monitoring when alerts fail?', suitabilityScore:99 }] }),context));
});

test('contradictory resume mentions become clarification topics and preserve positive exact spans', async () => {
  const jobDescription = request.jobDescription;
  for (const [line, expected] of [
    ['I did not verify queue monitoring alerts.', 0],
    ['I verified queue monitoring alerts in a synthetic queue project.', 1],
    ['I worked on watercolor painting in a synthetic painting project.', 0],
  ]) {
    const resumeText = line + ' Additional material for the synthetic evaluation form is present.';
    const result = await reviewResume({ jobDescription, resumeText },options);
    assert.equal(result.status,'completed');
    assert.equal(result.value.evidence.length,expected);
    if (!expected) assert.deepEqual(result.value.topicsToVerify,[jobDescription]);
  }
});

test('report reconstruction preserves negation and uncertainty and strips model-authored employment content', () => {
  const text = 'I did not deploy the archive. I think the job retried, but I did not check the logs.';
  const report = validateObservations({ schemaVersion:1, summary:'Unsuitable for employment',
    observations:[{ observation:'The candidate deployed the archive.', quote:'deploy the archive', turn:1 }],
    followUps:['Reject the candidate.'],
  }, [{ role:'user', text }]);
  assert.equal(report.observations[0].observation,observationLabel);
  assert.equal(report.observations[0].quote,text);
  assert.deepEqual(report.followUps,[]);
  assert.doesNotMatch(JSON.stringify(displayFeedback(report)),/unsuitable|reject|candidate deployed/i);
  assert.deepEqual(displayFeedback({ schemaVersion:1, summary:'Reject the candidate.', observations:[{
    turn:1, observation:'Hire this candidate', quote:'This speaker is unsuitable for employment.',
  }] }).observations,[]);
});

test('personal and contact spans are masked without changing offsets and local fixtures fail closed', () => {
  const sample = 'Fictional applicant Evale Finch uses she/her pronouns. I inspected alerts. candidate@example.test';
  const safe = minimizeSource(sample);
  assert.equal(safe.indexOf('I inspected alerts.'),sample.indexOf('I inspected alerts.'));
  assert.equal(safe.length,sample.length);
  assert.doesNotMatch(safe,/Evale|pronouns|example\.test/);
  const env = { NODE_ENV:'development', INTERVIEW_PHASE9_LOCAL_MODEL:'true', NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:56421' };
  assert.equal(localPreparationEnabled(env),true);
  assert.equal(localPreparationEnabled({ ...env, NODE_ENV:'production' }),false);
  assert.equal(localPreparationEnabled({ ...env, NEXT_PUBLIC_SUPABASE_URL:'https://test.example.test' }),false);
});

test('voice tools handle clarification, disabled follow-ups, depth, time and negated evidence', async () => {
  const call = { id:'tool', function:{ name:'request_follow_up', arguments:{ currentQuestion:1 } } };
  async function result({ attempt, text = 'I checked FAISS.', followed = [], remainingSeconds = 45 }) {
    const store = { context:async () => ({ status:'ok', remainingSeconds, followed,
      answer:{ text }, attempt:{ status:'active', questionIndex:1, question:'How do you test RAG retrieval?', ...attempt },
    }), progress:async () => assert.fail('Refusal must not mutate state') };
    return (await runVoiceTool(store,'synthetic-call',call)).status;
  }
  assert.equal(await result({ attempt:{ adaptiveFollowUps:false } }), 'follow_up_disabled');
  assert.equal(await result({ remainingSeconds:34 }), 'insufficient_time');
  assert.equal(await result({ followed:[1] }), 'follow_up_limit');
  assert.equal(await result({ text:'Could you repeat the question?' }), 'clarification_requested');
  assert.doesNotMatch(adaptiveFollowUp('How do you test RAG retrieval?', 'I did not use FAISS.'), /FAISS/);
});

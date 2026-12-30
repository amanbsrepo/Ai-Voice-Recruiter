import { AIMessage } from '@langchain/core/messages';
import { RunnableLambda } from '@langchain/core/runnables';
import { demoQuestions } from '../offline.js';
import { evidenceExcerpt, sharesTopic } from '../evidenceSafety.js';
import { createOpenRouterToolTransport } from '../ai.js';

function sampleAnchor(blocks) {
  for (const block of blocks) {
    const quote = block.text.split('█').find((part) => part.trim().length >= 8)?.trim().slice(0, 250).trim();
    if (quote) return { sourceId: block.id, quote };
  }
  return null;
}

const angles = ['purpose', 'inputs', 'expected results', 'validation', 'edge cases', 'documentation',
  'maintenance', 'handoff', 'failure handling', 'monitoring', 'change control', 'data quality',
  'access controls', 'testability', 'rollback', 'resource use', 'integration', 'reproducibility',
  'operational support', 'design constraints'];
const setting = {
  Fresher: 'a class or personal project', Junior: 'a small team project',
  'Mid-level': 'a team implementation with existing dependencies', Senior: 'a cross-team system with shared ownership',
};

function fixturePlan({ maxQuestions, allowedTypes, requirements, slots, experience, evidence = [] }) {
  const legacyFit = !slots && (!requirements.length ||
    demoQuestions.slice(0, maxQuestions).every(({ question }) =>
      sharesTopic(question, requirements[0].quote ?? requirements[0].preview)));
  return {
    interviewQuestions: (legacyFit ? demoQuestions.slice(0, maxQuestions) :
      (slots ?? Array(Math.min(maxQuestions, 2)).fill(undefined))).map((entry, index) => {
      const requirement = requirements[index % requirements.length];
      const reference = requirement?.quote ?? requirement?.preview ?? '';
      const topic = reference.split(/[.!?](?:\s|$)|█/)[0].slice(0, 85).trim() || 'the responsibilities of this role';
      const type = allowedTypes[index % allowedTypes.length];
      const scope = setting[experience] ?? 'a small project';
      const angle = angles[index];
      const project = type === 'Project-Based' ? ` in ${scope}` : '';
      const clarification = !requirement ? 'Which responsibility should the interview clarify first? ' : '';
      const example = `What is a simple example of meeting the requirement “${topic}”${project}, with a focus on ${angle}?`;
      const applied = type === 'Behavioral'
        ? `How would you respond if teammates disagreed about “${topic}” while working on ${angle}?`
        : `How would you meet the requirement “${topic}” in ${scope}, and what steps would you use to check ${angle}?`;
      const complex = `How would you debug a failure involving “${topic}” in ${scope} under time pressure while accounting for ${angle}, and what trade-off would you make?`;
      const question = legacyFit ? entry.question : clarification && !entry
        ? `${clarification}Could you give one example involving ${angle}?` :
        (entry === 'Easy' ? example : entry === 'Hard' ? complex : applied);
      const related = evidence.find(({ quote }) => quote && sharesTopic(question, quote));
      return {
        question, type: legacyFit && allowedTypes.includes(entry.type) ? entry.type : type,
        ...(slots ? { difficulty: entry } : {}),
        requirementIds: requirement ? [requirement.id] : [],
        evidenceIds: related ? [related.id] : [],
      };
    }),
  };
}

const fixture = {
  requirements: ({ job }) => {
    const anchor = sampleAnchor(job);
    return { requirements: anchor ? [{ ...anchor, category: 'other' }] : [], unclear: [] };
  },
  resume: ({ job, resume }) => {
    const jobAnchor = sampleAnchor(job);
    const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });
    const resumeAnchor = jobAnchor && resume.flatMap(({ id, text }) =>
      [...sentences.segment(text)].map(({ segment }) => ({ sourceId: id, quote: segment.trim() }))
    ).find(({ quote }) => quote.length >= 8 && quote.length <= 400 && !quote.includes('█') &&
      sharesTopic(jobAnchor.quote, quote));
    return {
      evidence: jobAnchor && resumeAnchor ? [{ job: jobAnchor, resume: resumeAnchor }] : [],
      topicsToVerify: jobAnchor && !resumeAnchor ? [jobAnchor] : [],
    };
  },
  interview: fixturePlan,
  observations: ({ turns }) => {
    const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });
    // Quote each answer once: the whole visible part when it fits, otherwise its first usable sentence.
    const observations = turns.filter(({ role }) => role === 'user').flatMap(({ text, turn }) => {
      const parts = (text.match(/[^█]+/g) ?? []).flatMap((part) =>
        [part, ...[...sentences.segment(part)].map(({ segment }) => segment)]).map((part) => part.trim());
      const quote = parts.find((part) => part.length >= 8 && part.length <= 350 && evidenceExcerpt(text, part, 350, true));
      return quote ? [{ observation: 'Candidate response captured.', quote, turn }] : [];
    }).slice(0, 12);
    return {
      evidenceStatus: observations.length ? 'supported' : 'insufficient',
      observations,
      followUps: [],
    };
  },
};

export function createOfflineModel(task) {
  return RunnableLambda.from((prompt) => {
    const input = JSON.parse(prompt.toChatMessages().at(-1).content);
    return new AIMessage({ content: JSON.stringify(fixture[task](input)) });
  });
}

export function createOfflineToolTransport() {
  const client = { chat: { completions: { async create({ messages, tools = [] }) {
    const context = JSON.parse(messages[1].content);
    const received = messages.filter(({ role }) => role === 'tool');
    const callIds = tools.map(({ function: { name } }) => ({
      id: name === 'get_job_requirements' ? 'Q1' : 'E1', name,
    }));
    if (!received.length && callIds.length) {
      return { choices: [{ finish_reason: 'tool_calls', message: {
        role: 'assistant', content: null,
        tool_calls: callIds.map(({ id, name }) => ({
          id: 'offline-' + id, type: 'function', function: { name, arguments: JSON.stringify({ ids: [id] }) },
        })),
      } }] };
    }
    const returned = received.find((message) => message.tool_call_id === 'offline-E1');
    const result = returned && JSON.parse(returned.content);
    const plan = fixture.interview({ ...context, evidence: result?.ok ? result.items : [] });
    return { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(plan) } }] };
  } } } };
  return createOpenRouterToolTransport({ client, env: { OPENROUTER_TOOL_MODEL: 'offline-native-fixture' } });
}

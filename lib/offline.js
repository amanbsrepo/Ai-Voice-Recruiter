// The public demo runs on sample data only. It stays off whenever a real database is configured.
export function publicDemoEnabled(demo, supabaseUrl) {
  return demo === 'true' && !supabaseUrl;
}

// Next.js inlines these variables only when each name is written in full.
export const publicDemo = publicDemoEnabled(
  process.env.NEXT_PUBLIC_DEMO_MODE, process.env.NEXT_PUBLIC_SUPABASE_URL);

// The demo and the full version are separate deployments. The demo only links to the full one.
export function fullVersionSignIn(address) {
  const url = URL.parse(address ?? '');
  return url?.protocol === 'https:' && !url.username && !url.password ? url.origin + '/auth' : null;
}

export const fullSignInUrl = publicDemo ? fullVersionSignIn(process.env.NEXT_PUBLIC_FULL_APP_URL) : null;

export const offlineMode = publicDemo || (process.env.NODE_ENV === 'development' &&
  process.env.NEXT_PUBLIC_PHASE1A_OFFLINE === 'true');

export const demoUser = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'recruiter@example.test',
  user_metadata: { name: 'Demo Recruiter' },
};

export const demoQuestions = [
  { question: 'How did you verify that your change worked?', type: 'Technical' },
  { question: 'What would you do differently next time?', type: 'Behavioral' },
];

export const demoInterviewId = '00000000-0000-4000-8000-000000000002';

export function demoInterview() {
  return {
    interview_id: demoInterviewId,
    jobPosition: 'Demo Software Engineer',
    jobDescription: 'Maintain an application and verify changes with repeatable tests.',
    duration: '15 Min',
    type: ['Technical', 'Behavioral'],
    questionList: demoQuestions,
    userEmail: demoUser.email,
    created_at: new Date().toISOString(),
  };
}

export const demoConversation = [
  { role: 'assistant', text: demoQuestions[0].question },
  { role: 'user', text: 'I wrote a regression test and repeated the original workflow.' },
];

export const demoObservation = {
  schemaVersion: 1,
  summary: 'The candidate described how they verified a change.',
  observations: [{ observation: 'Described repeatable verification.', quote: demoConversation[1].text, turn: 2 }],
  followUps: ['Ask what the regression test covered.'],
};

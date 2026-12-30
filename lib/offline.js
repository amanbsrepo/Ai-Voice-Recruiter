// Without a database the whole site is a demo.
export function publicDemoEnabled(demo, supabaseUrl) {
  return demo === 'true' && !supabaseUrl;
}

// Next.js inlines these variables only when each name is written in full.
export const demoEnabled = process.env.NEXT_PUBLIC_DEMO_MODE === 'true';

export const offlineMode = publicDemoEnabled(
  process.env.NEXT_PUBLIC_DEMO_MODE, process.env.NEXT_PUBLIC_SUPABASE_URL) ||
  (process.env.NODE_ENV === 'development' && process.env.NEXT_PUBLIC_PHASE1A_OFFLINE === 'true');

// With a database, each visitor chooses. The cookie only selects sample behavior and grants no access.
export const demoCookie = 'demo_session';

export function hasDemoCookie(cookies) {
  return (cookies ?? '').split(';').some((item) => item.trim() === demoCookie + '=1');
}

// A request that carries a sign-in token is never treated as a demo.
export function demoRequest(request, enabled = demoEnabled) {
  return offlineMode || (enabled && !request.headers.has('authorization') &&
    hasDemoCookie(request.headers.get('cookie')));
}

// Browser only, fixed when the page loads. Use useDemo() for anything rendered on the server.
export const demoActive = offlineMode ||
  (demoEnabled && typeof document !== 'undefined' && hasDemoCookie(document.cookie));

// Load a new page after calling this, so that every module reads the new mode.
export function setDemoSession(on) {
  document.cookie = `${demoCookie}=1; path=/; max-age=${on ? 2_592_000 : 0}; samesite=lax` +
    (window.location.protocol === 'https:' ? '; secure' : '');
}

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

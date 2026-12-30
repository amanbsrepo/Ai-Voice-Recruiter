export const jobDescription = 'Operate a queue monitoring service. Explain incidents to the support team. Other duties are undecided.';
export const resumeText = 'Synthetic resume. Built a queue monitoring service in a training project. Wrote event summaries for a team exercise.';
export const questionInput = {
  jobPosition: 'Service Reliability Coordinator',
  jobDescription,
  duration: '15 Min',
  type: ['Technical', 'Behavioral'],
};
export const resumeInput = { jobPosition: questionInput.jobPosition, jobDescription, resumeText };
export const turns = [
  { role: 'assistant', text: 'How did you verify the notification?' },
  { role: 'user', text: 'I compared timestamps in the staging audit log.' },
];

export const outputs = {
  requirements: {
    requirements: [
      { sourceId: 'J1', quote: 'Operate a queue monitoring service', category: 'technical' },
      { sourceId: 'J1', quote: 'Explain incidents to the support team', category: 'behavioral' },
    ],
    unclear: [{ sourceId: 'J1', quote: 'Other duties are undecided' }],
  },
  evidence: {
    evidence: [{
      job: { sourceId: 'J1', quote: 'Operate a queue monitoring service' },
      resume: { sourceId: 'R1', quote: 'Built a queue monitoring service in a training project' },
    }],
    topicsToVerify: [{ sourceId: 'J1', quote: 'Explain incidents to the support team' }],
  },
  observations: {
    evidenceStatus: 'supported',
    observations: [{
      turn: 2,
      observation: 'The candidate reported checking staging timestamps.',
      quote: 'I compared timestamps in the staging audit log.',
    }],
    followUps: ['Ask which events were compared.'],
  },
};

export function taskOutput(context) {
  if (context.allowedTypes) return {
    interviewQuestions: [
      {
        question: 'How would you identify an unreadable queue metric?',
        type: 'Technical', requirementIds: ['Q1'], evidenceIds: context.evidence.length ? ['E1'] : [],
      },
      {
        question: 'How would you explain a queue incident to a support partner?',
        type: 'Behavioral', requirementIds: ['Q2'], evidenceIds: [],
      },
    ],
  };
  if (context.resume) return outputs.evidence;
  if (context.turns) return outputs.observations;
  return outputs.requirements;
}

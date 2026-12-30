// Authored demonstrations only. Regression inputs are maintained separately.
export const promptExamples = {
  requirements: [{
    input: { job: [{ id: 'J1', text: 'Calibrate color sensors. Duties may vary.' }] },
    output: {
      requirements: [{ sourceId: 'J1', quote: 'Calibrate color sensors', category: 'technical' }],
      unclear: [{ sourceId: 'J1', quote: 'Duties may vary' }],
    },
  }],
  resume: [{
    input: {
      job: [{ id: 'J1', text: 'Calibrate color sensors and lead a maintenance team.' }],
      resume: [{ id: 'R1', text: 'Calibrated two color sensors for a lab prototype.' }],
    },
    output: {
      evidence: [{
        job: { sourceId: 'J1', quote: 'Calibrate color sensors' },
        resume: { sourceId: 'R1', quote: 'Calibrated two color sensors for a lab prototype' },
      }],
      topicsToVerify: [{ sourceId: 'J1', quote: 'lead a maintenance team' }],
    },
  }, {
    input: {
      job: [{ id: 'J1', text: 'Maintain electronic test equipment.' }],
      resume: [{ id: 'R1', text: 'Interested in equipment maintenance.' }],
    },
    output: { evidence: [], topicsToVerify: [{ sourceId: 'J1', quote: 'Maintain electronic test equipment' }] },
  }],
  interview: [{
    input: {
      duration: '15 Min', allowedTypes: ['Technical', 'Behavioral'], maxQuestions: 2,
      experience: 'Junior', slots: ['Easy', 'Medium'],
      requirements: [
        { id: 'Q1', category: 'technical', quote: 'Maintain environmental sensors' },
        { id: 'Q2', category: 'behavioral', quote: 'Explain decisions to lab partners' },
      ],
      evidence: [{ id: 'E1', requirement: 'Maintain environmental sensors', quote: 'Replaced a faulty temperature probe.' }],
    },
    output: {
      interviewQuestions: [
        {
          question: 'What is a basic check for an environmental sensor after a temperature probe replacement like the one you described?',
          type: 'Technical', difficulty: 'Easy', requirementIds: ['Q1'], evidenceIds: ['E1'],
        },
        {
          question: 'What steps would you take to explain a technical decision to your lab partners?',
          type: 'Behavioral', difficulty: 'Medium', requirementIds: ['Q2'], evidenceIds: [],
        },
      ],
    },
  }, {
    input: {
      duration: '15 Min', allowedTypes: ['Technical'], maxQuestions: 2,
      experience: 'Fresher', slots: ['Medium', 'Medium'],
      requirements: [
        { id: 'Q1', category: 'technical', quote: 'Inspect a water filtration unit' },
        { id: 'Q2', category: 'technical', quote: 'Measure water pressure' },
      ],
      evidence: [],
    },
    output: {
      interviewQuestions: [
        { question: 'What steps would you take to inspect a water filtration unit?', type: 'Technical',
          difficulty: 'Medium', requirementIds: ['Q1'], evidenceIds: [] },
        { question: 'What steps would you take to measure water pressure?', type: 'Technical',
          difficulty: 'Medium', requirementIds: ['Q2'], evidenceIds: [] },
      ],
    },
  }, {
    input: { duration: '5 Min', allowedTypes: ['Experience'], maxQuestions: 2, requirements: [], evidence: [] },
    output: { interviewQuestions: [{
      question: 'Which experience would you discuss first to explain how you approach this role?',
      type: 'Experience', requirementIds: [], evidenceIds: [],
    }] },
  }],
  observations: [{
    input: { turns: [{ turn: 1, role: 'user', text: 'I compared the pressure reading with a calibrated gauge.' }] },
    output: {
      evidenceStatus: 'supported',
      observations: [{
        turn: 1, observation: 'Candidate response captured.',
        quote: 'I compared the pressure reading with a calibrated gauge.',
      }],
      followUps: [],
    },
  }, {
    input: { turns: [
      { turn: 1, role: 'assistant', text: 'Did you run the entire calibration program?' },
      { turn: 2, role: 'user', text: 'I am not sure.' },
    ] },
    output: { evidenceStatus: 'insufficient', observations: [], followUps: [] },
  }],
};

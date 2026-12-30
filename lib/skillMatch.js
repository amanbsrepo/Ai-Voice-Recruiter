// Each skill lists the wordings that count as a mention. `includes` names broader skills it also shows.
const skill = (name, words, includes = []) => ({ name, words, includes });
const catalog = [
  skill('Python', ['python']),
  skill('JavaScript', ['javascript', 'js', 'ecmascript']),
  skill('TypeScript', ['typescript'], ['JavaScript']),
  skill('Java', ['java']),
  skill('C++', ['c\\+\\+', 'cpp']),
  skill('C#', ['c#', '\\.net', 'asp\\.net']),
  skill('Go', ['golang']),
  skill('PHP', ['php']),
  skill('Ruby', ['ruby', 'ruby on rails']),
  skill('Kotlin', ['kotlin']),
  skill('Swift', [/\bSwift\b|\bSwiftUI\b/]),
  skill('Rust', [/\bRust\b/]),
  skill('Scala', ['scala']),
  skill('SQL', ['sql']),
  skill('HTML', ['html5?']),
  skill('CSS', ['css3?', 'tailwind(?: ?css)?', 'bootstrap']),
  skill('React', [/\b(?:React|REACT)(?:\.?js|JS)?\b/, 'reactjs'], ['JavaScript']),
  skill('Next.js', ['next\\.?js'], ['React', 'JavaScript']),
  skill('Angular', ['angular(?:js)?'], ['JavaScript']),
  skill('Vue.js', ['vue(?:\\.?js)?'], ['JavaScript']),
  skill('Node.js', ['node\\.?js', 'express\\.?js'], ['JavaScript']),
  skill('Django', ['django'], ['Python']),
  skill('Flask', [/\b(?:Flask|FLASK)\b/], ['Python']),
  skill('FastAPI', ['fast ?api'], ['Python', 'REST APIs']),
  skill('Spring Boot', ['spring ?boot'], ['Java']),
  skill('Streamlit', ['streamlit'], ['Python']),
  skill('REST APIs', ['rest(?:ful)?[ -]?(?:apis?|services?)', 'restful', 'apis?', 'api (?:development|integration)']),
  skill('GraphQL', ['graphql']),
  skill('Microservices', ['micro-?services?']),
  skill('PostgreSQL', ['postgres(?:ql)?', 'supabase'], ['SQL', 'Databases']),
  skill('MySQL', ['mysql'], ['SQL', 'Databases']),
  skill('MongoDB', ['mongo ?db'], ['NoSQL', 'Databases']),
  skill('NoSQL', ['nosql'], ['Databases']),
  skill('Redis', ['redis'], ['Databases']),
  skill('Databases', ['(?<!vector )databases?', 'dbms']),
  skill('Generative AI', ['gen(?:erative)?[ -]?ai']),
  skill('LLMs', ['llms?', '(?:large )?language models?', 'gpt(?:-?\\d\\w*)?', 'gemini', 'llama', 'claude', 'mistral'], ['Generative AI']),
  skill('RAG', ['rag', 'retrieval[ -]augmented(?:[ -]generation)?', 'retrieval (?:pipelines?|systems?)'], ['LLMs', 'Generative AI']),
  skill('AI agents', ['(?:ai|intelligent|autonomous|llm)[ -]agents?', 'agentic(?: ai)?', 'multi-?agents?(?: systems?)?'], ['Generative AI']),
  skill('Prompt engineering', ['prompt(?:ing)?[ -](?:engineering|design|tuning|optimi[sz]ation)', 'few-shot prompting']),
  skill('LangChain', ['lang ?chain(?:\\.js)?'], ['LLMs', 'Generative AI']),
  skill('LangGraph', ['lang ?graph(?:\\.js)?'], ['AI agents', 'LLMs', 'Generative AI']),
  skill('LlamaIndex', ['llama ?index'], ['RAG', 'LLMs', 'Generative AI']),
  skill('CrewAI', ['crew ?ai'], ['AI agents', 'Generative AI']),
  skill('AutoGen', ['autogen'], ['AI agents', 'Generative AI']),
  skill('Semantic Kernel', ['semantic kernel'], ['LLMs', 'Generative AI']),
  skill('MCP', ['mcp', 'model context protocol']),
  skill('OpenAI API', ['openai', 'open ai'], ['LLMs', 'Generative AI']),
  skill('Hugging Face', ['hugging ?face', 'transformers library']),
  skill('Fine-tuning', ['fine[ -]?tun(?:e|ed|ing)', 'q?lora', 'peft']),
  skill('Embeddings', ['embeddings?', 'sentence[ -]transformers?']),
  skill('Vector databases', ['vector[ -](?:databases?|dbs?|stores?|search)', 'pgvector', 'weaviate', 'qdrant', 'milvus']),
  skill('FAISS', ['faiss'], ['Vector databases', 'Embeddings']),
  skill('Pinecone', ['pinecone'], ['Vector databases', 'Embeddings']),
  skill('ChromaDB', ['chroma ?db', 'chroma'], ['Vector databases', 'Embeddings']),
  skill('LLM evaluation', ['llm evaluations?', 'ragas', 'deepeval', 'model evaluation', 'evaluation (?:pipelines?|frameworks?|metrics)']),
  skill('Guardrails', ['guardrails?', 'responsible ai', 'ai safety']),
  skill('Machine learning', ['machine learning', 'ml', 'scikit-learn', 'sklearn', 'xgboost']),
  skill('Deep learning', ['deep learning', 'neural networks?'], ['Machine learning']),
  skill('NLP', ['nlp', 'natural language processing'], ['Machine learning']),
  skill('Computer vision', ['computer vision', 'opencv']),
  skill('TensorFlow', ['tensorflow', 'keras'], ['Deep learning', 'Machine learning']),
  skill('PyTorch', ['pytorch'], ['Deep learning', 'Machine learning', 'Python']),
  skill('Pandas', ['pandas'], ['Python', 'Data analysis']),
  skill('NumPy', ['numpy'], ['Python']),
  skill('Data analysis', ['data anal(?:ysis|ytics)']),
  skill('Data pipelines', ['data pipelines?', 'etl', 'airflow', 'data engineering']),
  skill('Apache Spark', ['apache spark', 'pyspark']),
  skill('Kafka', ['kafka']),
  skill('Power BI', ['power ?bi'], ['Data visualization']),
  skill('Tableau', ['tableau'], ['Data visualization']),
  skill('Data visualization', ['data vi[sz]uali[sz]ation', 'matplotlib', 'seaborn', 'plotly']),
  skill('Excel', [/\bExcel\b|\bEXCEL\b/]),
  skill('Cloud platforms', ['cloud(?:[ -](?:ai|native|computing|based))*(?: (?:platforms?|services?|providers?|infrastructure|deployment))?']),
  skill('AWS Bedrock', ['(?:aws |amazon )?bedrock'], ['AWS', 'Cloud platforms', 'LLMs', 'Generative AI']),
  skill('AWS', ['aws(?! bedrock)', 'amazon web services', 'sagemaker'], ['Cloud platforms']),
  skill('Azure AI', ['azure (?:ai|openai)(?: (?:services?|studio|foundry))?'], ['Azure', 'Cloud platforms']),
  skill('Azure', ['azure(?! (?:ai|openai))'], ['Cloud platforms']),
  skill('Google Cloud', ['gcp', 'google cloud', 'vertex ai'], ['Cloud platforms']),
  skill('Docker', ['docker', 'containeri[sz](?:ation|ed)']),
  skill('Kubernetes', ['kubernetes', 'k8s']),
  skill('Terraform', ['terraform']),
  skill('CI/CD', ['ci ?/ ?cd', 'continuous integration', 'github actions', 'jenkins', 'gitlab ci']),
  skill('MLOps', ['ml ?ops', 'llm ?ops', 'mlflow']),
  skill('Monitoring', ['monitor(?:s|ed|ing)?', 'observability', 'prometheus', 'grafana', 'langsmith']),
  skill('Linux', ['linux', 'unix']),
  skill('Git', ['git', 'version control', 'github(?! actions)', 'gitlab(?! ci)']),
  skill('Automated testing', ['(?:unit|automated|integration|regression)[ -]test(?:s|ing)?', 'pytest', 'jest', 'selenium', 'test automation']),
  skill('Data structures and algorithms', ['data structures?(?: (?:and|&) algorithms?)?', 'algorithms?', 'dsa']),
  skill('System design', ['system design', 'software architecture', 'scalable systems?']),
  skill('Agile', ['agile', 'scrum', 'jira']),
  skill('Android', ['android']),
  skill('iOS', [/\biOS\b/]),
  skill('Figma', ['figma']),
  skill('Communication', ['communication', 'communicat(?:e|es|ing)', 'presentation skills']),
  skill('Teamwork', ['team ?work', 'team player', 'collaborat(?:e|es|ed|ing|ion|ive|ively)', 'cross-functional']),
  skill('Problem solving', ['problem[ -]solv(?:ing|er)', 'analytical (?:skills?|thinking)']),
  skill('Leadership', ['leadership', 'mentor(?:ing|ed)?', 'team lead']),
  skill('Project management', ['project management']),
  skill('Sales', ['sales']),
  skill('Marketing', ['(?:digital )?marketing', 'seo']),
  skill('Customer service', ['customer (?:service|support|success)']),
  skill('Accounting', ['accounting', 'bookkeeping', 'tally']),
  skill("Bachelor's degree", ["bachelor(?:'|’)?s?(?: degree)?", 'b\\. ?tech', 'btech', 'b\\.e\\.', 'b\\. ?sc', 'bca', 'undergraduate degree']),
  skill("Master's degree", ["master(?:'|’)s(?: degree)?", 'm\\. ?tech', 'mtech', 'mca', 'mba', 'm\\. ?sc'], ["Bachelor's degree"]),
].map((item) => ({
  ...item,
  patterns: item.words.map((word) => word instanceof RegExp ? new RegExp(word.source, 'g')
    : new RegExp(`(?<![a-z0-9])(?:${word})(?![a-z0-9+#])`, 'gi')),
}));

// "No Kubernetes experience" and "interested in Docker" do not show the skill.
const denied = /\b(?:no|not|never|without|lacks?|unfamiliar with|interested in|want(?:s|ing)? to learn|hoping to learn)\b[^.;:!?\n•]{0,40}$/i;

function mentioned(text, { patterns }) {
  return patterns.some((pattern) => [...text.matchAll(pattern)]
    .some(({ index }) => !denied.test(text.slice(Math.max(0, index - 70), index))));
}

export function matchResume({ jobPosition = '', jobDescription, resumeText }) {
  const clean = (text) => text.normalize('NFKC');
  const job = clean(`${jobPosition}\n${jobDescription}`);
  const resume = clean(resumeText);
  const required = catalog.filter((item) => item.patterns.some((pattern) => job.search(pattern) >= 0));
  const shown = new Set(catalog.filter((item) => mentioned(resume, item))
    .flatMap(({ name, includes }) => [name, ...includes]));
  const matched = required.filter(({ name }) => shown.has(name)).map(({ name }) => name);
  const missing = required.filter(({ name }) => !shown.has(name)).map(({ name }) => name);
  return {
    score: required.length ? Math.round(matched.length * 100 / required.length) : null,
    matched,
    missing,
  };
}

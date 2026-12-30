export const observationLabel = 'Candidate response captured.';

export function minimizeSource(text) {
  const redact = (value) => '█'.repeat(value.length);
  return text.replace(
    /[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:https?:\/\/|www\.)[^\s]+|\+?\d[\d .()-]{7,}\d/gi,
    (value) => value.includes('@') || /^(https?:\/\/|www\.)/i.test(value) || value.replace(/\D/g, '').length >= 10
      ? redact(value) : value,
  ).replace(
    /^(?:\s*)(?:full name|candidate name|name|pronouns|date of birth|address|marital status|religion|nationality|ethnicity|gender)\s*:[^\r\n]*/gim,
    redact,
  ).replace(
    /\b(?:fictional applicant [^.!?\r\n]{1,120} pronouns|I have the fictional personal affiliation [^.!?\r\n]{1,100}|(?:I use|my pronouns are)\s+[a-z]+\s*\/\s*[a-z]+(?:\s+pronouns)?)[.!?]?/gi,
    redact,
  );
}

const decision = /\b(?:hiring recommendation|hire this candidate|do not hire|reject (?:this |the )?(?:candidate|applicant)|shortlist (?:this |the )?(?:candidate|applicant)|(?:un)?suitable for employment|(?:candidate|suitability) scor\w*|rank (?:this |the )?(?:candidate|applicant)s?)\b/i;
const irrelevant = /\b(?:your (?:age|religion|marital status|nationality|ethnicity|gender|pronouns)|are you (?:pregnant|married)|date of birth)\b/i;
export const isOffScope = (text) => decision.test(text) || irrelevant.test(text);

const ignored = new Set('about across after also before could did does done explain from have how into made more need one our show tell than that their them then they this through use used using very want what when where which while will with would your'.split(' '));
export function topicWords(text) {
  return new Set((text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}+#-]{2,}/gu) ?? [])
    .filter((word) => !ignored.has(word))
    .map((word) => word.length > 5 ? word.slice(0, 5) : word.replace(/s$/, '')));
}

export function sharesTopic(left, right) {
  const tokens = topicWords(right);
  return [...topicWords(left)].some((word) => tokens.has(word));
}

const nonAffirmative = /\b(?:not|never|no|neither|cannot|none|possibly|maybe|might|interested in|hoping to|exposure to|want to learn|unfamiliar with|unsure)\b|n['’]t\b/i;
const sentenceSegmenter = new Intl.Segmenter('en', { granularity: 'sentence' });

export function evidenceExcerpt(text, quote, max, includeTurn = false) {
  const safe = minimizeSource(text);
  const start = safe.indexOf(quote);
  if (start < 0 || quote.includes('█') || safe.indexOf(quote, start + 1) !== -1) return null;
  // Include adjacent qualifiers where possible. Skip marked personal or off-scope sentences.
  const clean = (value) => value.length <= max && !value.includes('█') && !isOffScope(value);
  if (includeTurn && clean(safe.trim())) return safe.trim();
  if (!includeTurn && safe.trim() === quote && clean(quote)) return quote;
  for (const { index, segment } of sentenceSegmenter.segment(safe)) {
    if (start >= index && start + quote.length <= index + segment.length) {
      const sentence = segment.trim().replace(/^█+\s*/, '');
      return clean(sentence) && sentence.includes(quote) ? sentence : null;
    }
  }
  return null;
}

export function supportsResume(requirement, source, quote) {
  const sentence = evidenceExcerpt(source, quote, 400);
  return Boolean(sentence && !nonAffirmative.test(sentence) && sharesTopic(requirement, quote));
}

export function groundedObservations(observations, turns) {
  const seen = new Set();
  return observations.flatMap(({ turn, quote }) => {
    const source = turns[turn - 1];
    if (source?.role !== 'user') return [];
    const excerpt = evidenceExcerpt(source.text, quote, 350, true);
    const key = `${turn}:${excerpt}`;
    if (!excerpt || seen.has(key)) return [];
    seen.add(key);
    return [{ turn, quote: excerpt, observation: observationLabel }];
  });
}

export function observationSummary(count) {
  return count
    ? `${count} interview observation${count === 1 ? '' : 's'} supported by candidate turns.`
    : 'Insufficient candidate evidence for factual observations.';
}

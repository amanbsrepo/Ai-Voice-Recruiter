'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { recruiterRequest } from '@/services/recruiterInterviews';

const statusText = {
  preparing: 'Preparing evidence-backed observations.',
  pending: 'Pending recruiter review',
  approved: 'Approved and published',
  discarded: 'Draft discarded',
  expired: 'This review expired or access was revoked.',
  insufficient_evidence: 'Insufficient candidate evidence for an observation draft.',
  failed: 'Observation drafting failed.',
  retry_available: 'Draft recovery available.',
  stale_source: 'The source evidence changed. This draft cannot be approved.',
};
const actionText = { approve: 'Approval', discard: 'Discard', revise: 'Revision' };

export default function ObservationReview({ interviewId, onPublished }) {
  const [list, setList] = useState(null);
  const [selected, setSelected] = useState(null);
  const [review, setReview] = useState(null);
  const [note, setNote] = useState('');
  const [replacement, setReplacement] = useState('');
  const [busy, setBusy] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [recoveryNotice, setRecoveryNotice] = useState('');
  const [error, setError] = useState('');
  const endpoint = `/api/recruiter/interviews/${encodeURIComponent(interviewId)}/reviews`;
  const alternatives = review?.options?.filter((option) => !review.draft?.observations.some((item) =>
    item.turnId === option.turnId && item.quote === option.quote)) ?? [];

  useEffect(() => {
    const controller = new AbortController();
    recruiterRequest(endpoint, { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setList(data?.reviews ?? []);
    }).catch(() => { if (!controller.signal.aborted) setError('Could not load observation reviews.'); });
    return () => controller.abort();
  }, [endpoint]);

  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    recruiterRequest(endpoint + '/' + selected, { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setReview(data);
    }).catch(() => { if (!controller.signal.aborted) setError('Could not open the observation draft.'); });
    return () => controller.abort();
  }, [endpoint, selected]);

  async function decide(action) {
    setError('');
    setBusy(true);
    const path = endpoint + '/' + selected;
    try {
      const outcome = await recruiterRequest(path, { method: 'POST', body: {
        action, version: review.version, fingerprint: review.fingerprint,
        ...(action !== 'resume' && note.trim() ? { note: note.trim() } : {}),
        ...(action === 'revise' ? { replacement } : {}),
      } });
      if (!outcome) throw new Error();
      const data = await recruiterRequest(path);
      setReview(data);
      setList((rows) => rows.map((row) => row.id === selected ? { ...row, status: data.status, version: data.version } : row));
      setReplacement('');
      setNote('');
      if (outcome.status === 'approved') onPublished();
    } catch {
      setError('Could not apply the decision. Check the current draft before retrying.');
      await recruiterRequest(path).then(setReview).catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  async function recover(attemptId) {
    setError('');
    setRecoveryNotice('');
    setRecovering(true);
    try {
      const result = await recruiterRequest(endpoint + '/recovery', { method: 'POST', body: { attemptId } });
      if (!result) throw new Error();
      const message = {
        review_pending: 'The recovered draft is ready for review.',
        review_exists: 'An observation review already exists.',
        busy: 'Draft recovery is already in progress.',
        expired: 'This attempt has expired or access was revoked.',
        unavailable: 'This draft is unavailable for recovery.',
        stale_source: 'The verified transcript changed. Recovery stopped.',
        cooldown: 'The provider retry window is still active.',
        provider_rate_limited: 'The free observation provider is rate limited. Your remaining interview dispatch is unchanged.',
        provider_unavailable: 'The approved free observation route is unavailable. Your remaining interview dispatch is unchanged.',
        failed: 'Observation drafting failed after recovery.',
      }[result.status] ?? 'Reload the interview to check the draft status.';
      const retry = result.retryAt && new Date(result.retryAt);
      setRecoveryNotice(retry && Number.isFinite(retry.getTime()) ? `${message} Retry after ${retry.toLocaleTimeString()}.` : message);
      const data = await recruiterRequest(endpoint);
      setList(data?.reviews ?? []);
    } catch {
      setError('Could not recover this draft. Reload the interview before retrying.');
    } finally {
      setRecovering(false);
    }
  }

  if ((!list || !list.length) && !error) return null;
  return <section className='space-y-3 rounded-xl border bg-white p-5'>
    <h2 className='font-bold'>Observation reviews</h2>
    <ul className='space-y-2'>
      {list?.map((row) => <li key={row.attemptId} className='flex flex-wrap items-center gap-3'>
        <span>{statusText[row.status]}</span>
        {row.status === 'retry_available' && <Button size='sm' variant='outline' disabled={busy || recovering}
          onClick={() => recover(row.attemptId)}>Retry draft</Button>}
        {row.id && row.status !== 'preparing' && <Button size='sm' variant='outline' disabled={busy} onClick={() => {
          if (row.id === selected) return;
          setSelected(row.id); setReview(null); setNote(''); setReplacement(''); setError('');
        }}>Open observation review</Button>}
      </li>)}
    </ul>
    {selected && !review && !error && <p role='status'>Loading observation review…</p>}
    {review && <div className='space-y-3 border-t pt-4'>
      <p className='font-semibold'>{statusText[review.status]}{review.version && ` · Version ${review.version}`}</p>
      {review.draft?.observations.map((item) => <div key={item.turnId} className='rounded-md bg-secondary p-3'>
        <p>{item.observation}</p>
        <blockquote className='mt-1 text-sm'>Candidate turn {item.turn} · {item.quote}</blockquote>
      </div>)}
      {review.note && <p className='text-sm'>Reviewer note · {review.note}</p>}
      {review.status === 'pending' && (review.action ? <>
        <p>{actionText[review.action]} was recorded. Resume to apply it.</p>
        <Button disabled={busy} onClick={() => decide('resume')}>Resume recorded decision</Button>
      </> : <>
        <label className='block text-sm'>Reviewer note (optional)
          <textarea className='mt-1 block w-full rounded-md border p-2' value={note}
            maxLength={400} onChange={(event) => setNote(event.target.value)} disabled={busy} />
        </label>
        {alternatives.length > 0 && <label className='block text-sm'>Choose replacement evidence
          <select className='mt-1 block max-w-full rounded-md border p-2' value={replacement}
            onChange={(event) => setReplacement(event.target.value)} disabled={busy}>
            <option value=''>Select a candidate turn</option>
            {alternatives.map((item) => <option value={item.turnId} key={item.turnId}>Turn {item.turn} · {item.quote}</option>)}
          </select>
        </label>}
        <div className='flex flex-wrap gap-2'>
          <Button disabled={busy} onClick={() => decide('approve')}>Approve report</Button>
          <Button variant='outline' disabled={busy || !replacement} onClick={() => decide('revise')}>Request revision</Button>
          <Button variant='outline' disabled={busy} onClick={() => decide('discard')}>Discard draft</Button>
        </div>
      </>)}
    </div>}
    {busy && <p role='status'>Applying review decision…</p>}
    {recovering && <p role='status'>Recovering the observation draft…</p>}
    {recoveryNotice && <p role='status'>{recoveryNotice}</p>}
    {error && <p className='text-sm text-red-700' role='alert'>{error}</p>}
  </section>;
}

'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { invitationEmailDraft } from '@/lib/invitationDraft';
import { invitationRequest, recruiterRequest } from '@/services/recruiterInterviews';
import { copyToClipboard, getInterviewUrl } from '@/lib/utils';

export default function InterviewInvitations({ interviewId, manage = false }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [issued, setIssued] = useState(null);
  const [testRecipient, setTestRecipient] = useState('');
  const [testingEmail, setTestingEmail] = useState(false);
  const [showDraft, setShowDraft] = useState(false);
  const [invitations, setInvitations] = useState(null);

  const refresh = useCallback(async (signal) => {
    try {
      const data = await invitationRequest(interviewId, { signal });
      if (!signal?.aborted) setInvitations(data?.invitations ?? []);
    } catch {
      if (!signal?.aborted) setStatus('Could not load invitations.');
    }
  }, [interviewId]);

  useEffect(() => {
    if (!manage) return;
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [manage, refresh]);

  async function change(method, id) {
    if (busy) return;
    setBusy(true);
    setStatus('');
    try {
      const data = await invitationRequest(interviewId, { method, body: id ? { id } : undefined });
      if (!data) throw new Error();
      if (method === 'POST') {
        setShowDraft(false);
        const { token, ...metadata } = data.invitation;
        setIssued({ ...metadata, mockEmail: data.mockEmail === true, url: `${getInterviewUrl(interviewId)}#invite=${token}` });
      } else {
        if (issued?.id === id) setIssued(null);
        setStatus('Invitation revoked.');
      }
      if (manage) await refresh();
    } catch {
      setStatus('Could not update this interview’s invitations.');
    } finally {
      setBusy(false);
    }
  }

  const draft = issued && showDraft ? invitationEmailDraft(issued.url) : null;

  async function simulateDelivery() {
    if (!draft || !issued.mockEmail || testingEmail || !/^[^\s@]+@example\.test$/.test(testRecipient.trim())) return;
    setTestingEmail(true);
    try {
      const result = await recruiterRequest('/api/send-email', { method: 'POST', body: { ...draft, to: testRecipient.trim() } });
      if (result?.status !== 'simulated' || result.delivered !== false) throw new Error();
      setStatus('Simulated delivery complete. No email was sent.');
    } catch {
      setStatus('Could not simulate delivery.');
    } finally {
      setTestingEmail(false);
    }
  }

  return (
    <section className='space-y-3'>
      <Button variant='outline' disabled={busy} onClick={() => change('POST')}>Create single-use invitation</Button>
      {status && <p role='status' className='text-sm'>{status}</p>}
      {issued && (
        <div className='space-y-2'>
          <p className='text-sm'>This link can be redeemed once. It expires {new Date(issued.expires_at).toLocaleString()}.</p>
          <Input aria-label='New invitation link' value={issued.url} readOnly onFocus={(event) => event.target.select()} />
          <Button variant='outline' onClick={async () =>
            setStatus(await copyToClipboard(issued.url) ? 'Invitation copied.' : 'Select and copy the invitation manually.')
          }>Copy invitation</Button>
          <Button variant='outline' onClick={() => setShowDraft((current) => !current)}
            aria-expanded={showDraft}>{showDraft ? 'Close email draft' : 'Prepare invitation email'}</Button>
          {draft && <div className='space-y-2 rounded-md border p-3 text-sm'>
            <p>Review this draft and choose the recipient before sending it in your mail client.</p>
            <p className='font-medium'>{draft.subject}</p>
            <textarea aria-label='Invitation email body' className='min-h-36 w-full rounded-md border p-2' value={draft.body} readOnly />
            <Button variant='outline' onClick={async () => setStatus(
              await copyToClipboard(`${draft.subject}\n\n${draft.body}`) ? 'Email draft copied.' : 'Select and copy the draft manually.'
            )}>Copy email draft</Button>
            {issued.mockEmail && <div className='flex flex-wrap items-end gap-2'>
              <label className='text-sm'>Synthetic recipient
                <Input type='email' placeholder='candidate@example.test' value={testRecipient}
                  onChange={(event) => setTestRecipient(event.target.value)} />
              </label>
              <Button variant='outline' onClick={simulateDelivery}
                disabled={testingEmail || !/^[^\s@]+@example\.test$/.test(testRecipient.trim())}>Simulate delivery</Button>
            </div>}
          </div>}
          {!manage && <Button variant='outline' disabled={busy} onClick={() => change('DELETE', issued.id)}>Revoke invitation</Button>}
        </div>
      )}
      {manage && invitations && (
        invitations.length ? (
          <ul className='space-y-2'>
            {invitations.map((invitation) => {
              const expired = Date.parse(invitation.expires_at) <= Date.now();
              const state = invitation.revoked_at ? 'Revoked' : expired ? 'Expired' : invitation.redeemed_at ? 'Redeemed' : 'Unused';
              return (
                <li key={invitation.id} className='flex flex-wrap items-center gap-3 text-sm'>
                  <span>{new Date(invitation.created_at).toLocaleString()} · {state}</span>
                  {!invitation.revoked_at && !expired && (
                    <Button variant='outline' size='sm' disabled={busy} onClick={() => change('DELETE', invitation.id)}>Revoke</Button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : <p className='text-sm'>No invitations issued.</p>
      )}
    </section>
  );
}

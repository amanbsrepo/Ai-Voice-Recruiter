"use client";
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ArrowLeft, Check, Clock, Copy, ExternalLink, Info, List, Plus, FileSearch } from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'
import React, { useState } from 'react'
import { toast } from 'sonner'
import { useDemo } from '@/app/provider';
import { copyToClipboard, getInterviewUrl } from '@/lib/utils'
import InterviewInvitations from '../../_components/InterviewInvitations';

function InterviewLink({ interview_id, formData, questionCount, newInterviewHref = '/dashboard/create-interview', newInterviewLabel = 'Create New Interview' }) {
  const demo = useDemo();
  const [copied, setCopied] = useState(false);

  const url = getInterviewUrl(interview_id);
  const onCopyLink = async () => {
    const ok = await copyToClipboard(url);
    if (ok) {
      setCopied(true);
      toast.success('Interview link copied!');
      setTimeout(() => setCopied(false), 2000);
    } else {
      toast.error('Could not copy automatically. Select the link and press Ctrl/Cmd + C.');
    }
  }

  return (
    <div className='flex flex-col items-center justify-center mt-10'>
      <Image
        src={'/check.png'}
        alt="check"
        width={200}
        height={200}
        className="size-[50px] rounded-full object-cover"
      />

      <h2 className='font-bold text-lg mt-4'>Your AI Interview is Ready!</h2>
      <p className='mt-3'>
        {demo ? "Open the link to take the interview as a candidate." : "Create and share an invitation for each candidate."}
      </p>

      <div className='w-full p-7 mt-6 rounded-lg bg-white'>
        <div className='flex justify-between items-center'>
          <h2 className='font-bold'>Interview Link</h2>
        </div>

        {demo ? <>
        <div className='mt-3 flex flex-col sm:flex-row gap-3 sm:items-center'>
          <Input
            value={url}
            readOnly
            onFocus={(e) => e.target.select()}
            onClick={(e) => e.target.select()}
          />
          <div className='flex gap-3'>
            <Button onClick={onCopyLink}>
              {copied ? <Check /> : <Copy />}
              {copied ? 'Copied' : 'Copy Link'}
            </Button>
            <Button variant={'outline'} asChild>
              <a href={url} target='_blank' rel='noopener noreferrer'>
                <ExternalLink />Open Interview
              </a>
            </Button>
          </div>
        </div>

        <div className='mt-4 flex gap-2 items-start text-sm text-gray-500 bg-blue-50 rounded-lg p-3'>
          <Info className='h-4 w-4 mt-0.5 text-primary shrink-0' />
          <p>Demo interviews are saved only in this browser. Use <b>Open Interview</b> to try the candidate side.</p>
        </div>

        </> : <div className='mt-3'><InterviewInvitations interviewId={interview_id} /></div>}

        <hr className='my-5' />

        <div className='flex gap-5'>
          <h2 className='text-sm text-gray-500 flex gap-2 items-center'><Clock className='h-4 w-4' />{formData?.duration}</h2>
          <h2 className='text-sm text-gray-500 flex gap-2 items-center'><List className='h-4 w-4' />{questionCount ?? '-'} Questions</h2>
        </div>
      </div>

      <div className='flex w-full gap-5 justify-between mt-6'>
        <Link href={'/dashboard'}>
          <Button variant={'outline'}><ArrowLeft />Back to Dashboard</Button>
        </Link>

        <Link href={newInterviewHref}>
          <Button>{newInterviewHref.includes('resume') ? <FileSearch /> : <Plus />}{newInterviewLabel}</Button>
        </Link>
      </div>
    </div>
  )
}

export default InterviewLink

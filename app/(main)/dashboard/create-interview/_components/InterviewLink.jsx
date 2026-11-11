"use client";
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ArrowLeft, Check, Clock, Copy, ExternalLink, Info, List, Mail, Plus, MessageSquare, FileSearch } from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'
import React, { useState } from 'react'
import { toast } from 'sonner'
import { copyToClipboard, getInterviewUrl } from '@/lib/utils'

function InterviewLink({ interview_id, formData, questionCount, newInterviewHref = '/dashboard/create-interview', newInterviewLabel = 'Create New Interview' }) {
  const [copied, setCopied] = useState(false);

  const url = getInterviewUrl(interview_id);
  const isLocal = /localhost|127\.0\.0\.1/.test(url);
  const candidateName = formData?.candidateName;
  const shareText = `Check out this AI Interview for ${formData?.jobPosition || 'a position'}: ${url}`;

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

  const shareViaEmail = () => {
    const subject = encodeURIComponent(`AI Interview Link - ${formData?.jobPosition || 'Interview'}`);
    const body = encodeURIComponent(`Hi${candidateName ? ' ' + candidateName : ''},\n\nI'm sharing an AI interview link with you:\n\n${shareText}\n\nBest regards`);
    const to = formData?.candidateEmail ? encodeURIComponent(formData.candidateEmail) : '';
    window.location.href = `mailto:${to}?subject=${subject}&body=${body}`;
    toast.success('Opening email client...');
  }

  const shareViaWhatsApp = () => {
    const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
    window.open(whatsappUrl, '_blank');
    toast.success('Opening WhatsApp...');
  }

  return (
    <div className='flex flex-col items-center justify-center mt-10'>
      <Image
        src={'/check.png'}
        alt="check"
        width={200}
        height={200}
        className="w-[50px] h-[50px]"
      />

      <h2 className='font-bold text-lg mt-4'>Your AI Interview is Ready!</h2>
      <p className='mt-3'>
        {candidateName
          ? `Share this link with ${candidateName} (or open it yourself) to start the interview.`
          : 'Share this Link with your candidates to start the interview process'}
      </p>

      <div className='w-full p-7 mt-6 rounded-lg bg-white'>
        <div className='flex justify-between items-center'>
          <h2 className='font-bold'>Interview Link</h2>
          <h2 className='p-1 px-2 text-primary bg-blue-50 rounded-3xl'>Valid for 30 Days</h2>
        </div>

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

        {isLocal && (
          <div className='mt-4 flex gap-2 items-start text-sm text-gray-500 bg-blue-50 rounded-lg p-3'>
            <Info className='h-4 w-4 mt-0.5 text-primary shrink-0' />
            <p>
              This is a local link: it works in this browser on your computer, so use <b>Open Interview</b> to
              take the interview. To let candidates on other devices join, deploy the app (https) and set
              <code className='mx-1'>NEXT_PUBLIC_HOST_URL</code> to your live URL.
            </p>
          </div>
        )}

        <hr className='my-5' />

        <div className='flex gap-5'>
          <h2 className='text-sm text-gray-500 flex gap-2 items-center'><Clock className='h-4 w-4' />{formData?.duration}</h2>
          <h2 className='text-sm text-gray-500 flex gap-2 items-center'><List className='h-4 w-4' />{questionCount ?? '-'} Questions</h2>
        </div>
      </div>

      <div className='mt-7 bg-white p-5 rounded-lg w-full'>
        <h2 className='font-bold mb-4'>Share Via</h2>
        <div className='flex gap-4'>
          <Button variant={'outline'} className='flex items-center gap-2' onClick={shareViaEmail}>
            <Mail className='h-4 w-4' />
            <span>Email</span>
          </Button>
          <Button variant={'outline'} className='flex items-center gap-2' onClick={shareViaWhatsApp}>
            <MessageSquare className='h-4 w-4' />
            <span>WhatsApp</span>
          </Button>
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

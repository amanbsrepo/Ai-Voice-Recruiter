'use client'
import React, { useContext, useEffect, useState } from 'react'
import InterviewHeader from '../_components/InterviewHeader'
import Image from 'next/image'
import { Clock, Info, Loader2Icon, Video } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { useParams, useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { InterviewDataContext } from '@/context/InterviewDataContext'


function Interview() {
  
  const {interview_id}=useParams();
  console.log(interview_id);

  const [interviewData,setInterviewData]=useState();
  const [userName,setUserName]=useState();
  const [userEmail,setUserEmail]=useState();
  const [loading,setLoading]=useState(false);
  const [loadError,setLoadError]=useState('');
  const {interviewInfo,setInterviewInfo}=useContext(InterviewDataContext);
  const router =useRouter();


  useEffect(()=>{
    interview_id && GetInterviewDetails();

  },[interview_id])

  const GetInterviewDetails=async()=>{

    setLoading(true);
      
    try{
      const response = await fetch(`/api/interview/${encodeURIComponent(interview_id)}`, { cache: 'no-store' });
      const interview = await response.json();

      if (!response.ok) {
        if (response.status !== 404) console.error('Could not look up interview:', interview.error);
        setLoadError(interview.error || 'Could not load this interview.');
        toast.error(interview.error || 'Could not load this interview.');
        return;
      }
      setInterviewData(interview);
      // Interviews created from a resume already know who the candidate is
      if (interview.candidateName) setUserName(interview.candidateName);
      if (interview.candidateEmail) setUserEmail(interview.candidateEmail);
    } catch (error) {
      console.error('Could not look up interview:', error?.message || error);
      toast.error(error?.message || 'Could not load this interview.');
    } finally {
      setLoading(false);
    }
  }


const onJoinInterview=async()=>{
  setLoading(true);
  try {
    if (!interviewData) {
      toast.error('Interview details have not loaded. Please reload this link and try again.');
      return;
    }

    setInterviewInfo({
      userName,
      userEmail,
      interviewData,
    });
    router.push('/interview/' + interview_id + '/start');
  } catch (error) {
    console.error('Error joining interview:', error);
    toast.error(error?.message || 'Could not join this interview. Please try again.');
  } finally {
    setLoading(false);
  }
}





  return (
    <div className='px-10 md:px-28 lg:px-48 xl:px-64 mt-16 '>
        <div className='flex flex-col items-center justify-center border rounded-lg 
        bg-white p-7 lg:px-38 xl:px-52  mb-20'>
            <Image src={'/logo1.png'} alt='logo' width={200} height={100} className='w-[140px]'/>
            <h2 className='mt-3'>AI-Powered Interview Platform</h2>

            <Image src={'/interview.png'} alt='interview'  width={500} height={500} 
            className='w-[280px] my-6'/>

            <h2 className='font-bold text-xl'>{interviewData?.jobPosition}</h2>
            {loadError && <p className='text-red-600 text-sm mt-2 text-center'>{loadError}</p>}
            <h2 className='flex gap-2 items-center text-gray-500 mt-3'><Clock className='h-4 w-4 '/>{interviewData?.duration}</h2>

            <div className='w-full'>
              <h2>Enter your full name</h2>
              <Input placeholder='e.g. Aman B' value={userName||''} onChange={(event)=>setUserName(event.target.value)}/>
            </div>

                 <div className='w-full'>
              <h2>Enter your Email </h2>
              <Input placeholder='e.g. example@gmail.com' value={userEmail||''} onChange={(event)=>setUserEmail(event.target.value)}/>
            </div>

               
            <div className='p-3 bg-blue-100 flex gap-4 rounded-xl mt-3'>
              <Info className='text-primary'/>

              <div>
               <h2 className='font-bold'>Before you begin</h2>
               <ul className=''>
                <li className='text-sm text-primary'>-Test your camera and microphone</li>
                <li className='text-sm text-primary'>-Ensure you have a stable internet connection</li>               
                <li className='text-sm text-primary'>-Find a Quiet place for interview</li>
               </ul>
              </div>

            </div>

            <Button className={'mt-5 w-full font-bold'} 
            disabled={loading || !userName || !interviewData}
            onClick={()=>onJoinInterview()}
            ><Video/>{loading&&<Loader2Icon className='animate-spin'/>}Join Interview</Button>
        </div>
    </div>
  )
}

export default Interview

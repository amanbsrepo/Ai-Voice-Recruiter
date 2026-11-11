"use client";
import { ArrowLeft } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { useRouter } from "next/navigation";
import React, { useState } from "react";
import FormContainer from "./_components/FormContainer";
import QuestionList from "./_components/QuestionList";
import { toast } from "sonner";
import InterviewLink from "./_components/InterviewLink";

function CreateInterview() {
  const router = useRouter();
  const [step, setStep] = useState(1);

  const [formData, setFormData] = useState();
  const [interviewId,setInterviewId]=useState();
  const [questionCount,setQuestionCount]=useState();

  const onHandleInputChange = (field, value) => {
    setFormData((prev) => ({
      ...prev,
      [field]: value,
    }));

  };


const onGoToNext=()=>{
  if(!formData?.jobPosition || !formData?.jobDescription || !formData?.duration || !formData?.type?.length)
  {
    toast('Please enter all details (including at least one interview type)!')
    return ;
  }
  setStep(step+1);
}


const onCreateLink=(interview_id,count)=>{
   setInterviewId(interview_id);
   setQuestionCount(count);
   setStep(3);
}

  return (
    <div className="px-10 md:px-18 lg:px-30 xl:px-36">
      <div className="flex gap-4 items-center">
        <ArrowLeft onClick={() => router.back()} className="cursor-pointer" />
        <h2 className="font-bold text-2xl">Create New Interview</h2>
      </div>
      <Progress value={step * 33.33} className="my-5" />
      {step==1?<FormContainer  onHandleInputChange={onHandleInputChange} GoToNext={()=>onGoToNext()}/>
       :step==2?<QuestionList formData={formData} onCreateLink={onCreateLink}/>
       :step==3?<InterviewLink 
       interview_id={interviewId}
       formData={formData}
       questionCount={questionCount}
       />:null}
       
    </div>
  );
}

export default CreateInterview;

"use client";
import React, { useState } from "react";
import axios from "axios";
import { toast } from "sonner";
import { ArrowLeft, Loader2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { Progress } from "@/components/ui/progress";
import ResumeForm from "./_components/ResumeForm";
import MatchResult from "./_components/MatchResult";
import QuestionList from "../dashboard/create-interview/_components/QuestionList";
import InterviewLink from "../dashboard/create-interview/_components/InterviewLink";

const EMPTY_FORM = { jobPosition: "", jobDescription: "", resumeText: "" };

function ResumeMatch() {
  const router = useRouter();
  const [step, setStep] = useState(1); // 1 resume+job  2 match result  3 questions  4 link
  const [form, setForm] = useState(EMPTY_FORM);
  const [analysing, setAnalysing] = useState(false);
  const [result, setResult] = useState(null);
  const [interviewForm, setInterviewForm] = useState(null);
  const [interviewId, setInterviewId] = useState();
  const [questionCount, setQuestionCount] = useState();

  const onChange = (field, value) => setForm((prev) => ({ ...prev, [field]: value }));

  const onAnalyse = async () => {
    setAnalysing(true);
    try {
      const res = await axios.post("/api/resume-match", {
        resumeText: form.resumeText,
        jobPosition: form.jobPosition,
        jobDescription: form.jobDescription,
      });
      setResult(res.data);
      setStep(2);
    } catch (e) {
      toast.error(e?.response?.data?.error || "Could not analyse the resume. Please try again.");
    } finally {
      setAnalysing(false);
    }
  };

  const onCreateInterview = ({ candidateName, candidateEmail, duration, type }) => {
    if (!form.jobPosition.trim()) {
      toast("Please enter the job position first (go back and fill it in)");
      return;
    }
    setInterviewForm({
      jobPosition: form.jobPosition.trim(),
      jobDescription: form.jobDescription.trim(),
      duration,
      type,
      resume: form.resumeText,
      matchedSkills: result?.matchedSkills || [],
      missingSkills: result?.missingSkills || [],
      matchScore: result?.matchScore,
      candidateName,
      candidateEmail,
    });
    setStep(3);
  };

  const onCreateLink = (id, count) => {
    setInterviewId(id);
    setQuestionCount(count);
    setStep(4);
  };

  const startOver = () => {
    setForm(EMPTY_FORM);
    setResult(null);
    setInterviewForm(null);
    setInterviewId(undefined);
    setStep(1);
  };

  const goBack = () => {
    if (step === 1) router.back();
    else if (step === 4) router.push("/dashboard");
    else setStep(step - 1);
  };

  return (
    <div className="px-10 md:px-18 lg:px-30 xl:px-36">
      <div className="flex gap-4 items-center">
        <ArrowLeft onClick={goBack} className="cursor-pointer" />
        <h2 className="font-bold text-2xl">Resume Match & Interview</h2>
      </div>
      <Progress value={step * 25} className="my-5" />

      {step === 1 && (
        <>
          <p className="text-gray-500 mb-4">
            Upload a candidate&apos;s resume and the job description. We&apos;ll show how well they match and
            can create an interview based on the resume.
          </p>
          {analysing && (
            <div className="p-5 mb-4 bg-blue-50 rounded-xl border border-primary flex gap-5 items-center">
              <Loader2Icon className="animate-spin" />
              <div>
                <h2 className="font-medium">Analysing resume</h2>
                <p className="text-primary">Comparing the resume with the job description...</p>
              </div>
            </div>
          )}
          <ResumeForm values={form} onChange={onChange} onSubmit={onAnalyse} submitting={analysing} />
        </>
      )}

      {step === 2 && result && (
        <MatchResult
          result={result}
          jobPosition={form.jobPosition}
          onCreateInterview={onCreateInterview}
          onStartOver={startOver}
        />
      )}

      {step === 3 && interviewForm && <QuestionList formData={interviewForm} onCreateLink={onCreateLink} />}

      {step === 4 && (
        <InterviewLink
          interview_id={interviewId}
          formData={interviewForm}
          questionCount={questionCount}
          newInterviewHref="/resume-match"
          newInterviewLabel="Check Another Resume"
        />
      )}
    </div>
  );
}

export default ResumeMatch;

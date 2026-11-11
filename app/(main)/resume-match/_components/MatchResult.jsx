"use client";
import React, { useState } from "react";
import { toast } from "sonner";
import { ArrowRight, CircleCheck, Sparkles, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { InterviewType } from "@/services/Constants";

function scoreTone(score) {
  if (score >= 85) return { text: "text-green-600", bg: "bg-green-50", ring: "text-green-500" };
  if (score >= 65) return { text: "text-primary", bg: "bg-blue-50", ring: "text-primary" };
  if (score >= 45) return { text: "text-amber-600", bg: "bg-amber-50", ring: "text-amber-500" };
  return { text: "text-red-600", bg: "bg-red-50", ring: "text-red-500" };
}

function ScoreRing({ score }) {
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const tone = scoreTone(score);
  return (
    <div className="relative h-36 w-36 shrink-0">
      <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90">
        <circle cx="64" cy="64" r={radius} fill="none" strokeWidth="10" className="stroke-gray-200" />
        <circle
          cx="64"
          cy="64"
          r={radius}
          fill="none"
          strokeWidth="10"
          strokeLinecap="round"
          className={`stroke-current ${tone.ring} transition-all duration-700`}
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - score / 100)}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={`text-3xl font-bold ${tone.text}`}>{score}%</span>
        <span className="text-xs text-gray-500">match</span>
      </div>
    </div>
  );
}

function Chip({ children, kind }) {
  const style =
    kind === "good"
      ? "bg-green-50 text-green-700 border-green-200"
      : "bg-red-50 text-red-700 border-red-200";
  return <span className={`text-sm px-3 py-1 rounded-3xl border ${style}`}>{children}</span>;
}

function MatchResult({ result, jobPosition, onCreateInterview, onStartOver }) {
  const tone = scoreTone(result.matchScore);
  const [showSetup, setShowSetup] = useState(false);
  const [candidateName, setCandidateName] = useState(result.candidateName || "");
  const [candidateEmail, setCandidateEmail] = useState(result.candidateEmail || "");
  const [duration, setDuration] = useState("");
  const [types, setTypes] = useState(["Technical", "Behavioral"]);

  const toggleType = (title) =>
    setTypes((prev) => (prev.includes(title) ? prev.filter((t) => t !== title) : [...prev, title]));

  const submit = () => {
    if (!duration || types.length === 0) {
      toast("Please select the interview duration and at least one interview type");
      return;
    }
    onCreateInterview({
      candidateName: candidateName.trim(),
      candidateEmail: candidateEmail.trim(),
      duration,
      type: types,
    });
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Score card */}
      <div className="p-5 bg-white rounded-xl flex flex-col md:flex-row gap-6 items-center">
        <ScoreRing score={result.matchScore} />
        <div className="flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <span className={`px-3 py-1 rounded-3xl text-sm font-medium ${tone.bg} ${tone.text}`}>
              {result.verdict}
            </span>
            {result.experienceLevel && (
              <span className="text-sm text-gray-500">Experience: {result.experienceLevel}</span>
            )}
          </div>
          <h2 className="font-bold text-lg mt-2">
            {result.candidateName || "Candidate"}
            {jobPosition ? <span className="font-normal text-gray-500"> for {jobPosition}</span> : null}
          </h2>
          {result.candidateEmail && <p className="text-sm text-gray-500">{result.candidateEmail}</p>}
          {result.summary && <p className="mt-3 text-gray-700">{result.summary}</p>}
          {result.recommendation && (
            <p className={`mt-3 text-sm font-medium ${tone.text}`}>{result.recommendation}</p>
          )}
        </div>
      </div>

      {/* Skills */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="p-5 bg-white rounded-xl">
          <h2 className="font-bold flex items-center gap-2">
            <CircleCheck className="h-5 w-5 text-green-600" /> Matched skills
          </h2>
          <div className="flex flex-wrap gap-2 mt-3">
            {result.matchedSkills.length ? (
              result.matchedSkills.map((s, i) => (
                <Chip key={i} kind="good">
                  {s}
                </Chip>
              ))
            ) : (
              <p className="text-sm text-gray-500">No clear matches found.</p>
            )}
          </div>
        </div>

        <div className="p-5 bg-white rounded-xl">
          <h2 className="font-bold flex items-center gap-2">
            <TriangleAlert className="h-5 w-5 text-red-600" /> Missing skills
          </h2>
          <div className="flex flex-wrap gap-2 mt-3">
            {result.missingSkills.length ? (
              result.missingSkills.map((s, i) => (
                <Chip key={i} kind="bad">
                  {s}
                </Chip>
              ))
            ) : (
              <p className="text-sm text-gray-500">Nothing important is missing.</p>
            )}
          </div>
        </div>
      </div>

      {/* Strengths / gaps */}
      {(result.strengths.length > 0 || result.gaps.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="p-5 bg-white rounded-xl">
            <h2 className="font-bold">Strengths</h2>
            <ul className="mt-3 list-disc pl-5 space-y-1 text-gray-700">
              {result.strengths.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          </div>
          <div className="p-5 bg-white rounded-xl">
            <h2 className="font-bold">Gaps</h2>
            <ul className="mt-3 list-disc pl-5 space-y-1 text-gray-700">
              {result.gaps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Create interview */}
      <div className="p-5 bg-white rounded-xl border border-primary/30">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="font-bold flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-primary" /> Create interview according to resume
            </h2>
            <p className="text-gray-500 text-sm mt-1">
              The AI will ask about this candidate&apos;s real projects and also check the skills that are missing.
            </p>
          </div>
          <div className="flex gap-3">
            <Button variant={"outline"} onClick={onStartOver}>
              Check another resume
            </Button>
            {!showSetup && (
              <Button onClick={() => setShowSetup(true)}>
                Create Interview <ArrowRight />
              </Button>
            )}
          </div>
        </div>

        {showSetup && (
          <div className="mt-6 border-t pt-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <h2 className="text-sm font-medium">Candidate name</h2>
                <Input
                  className="mt-2"
                  placeholder="e.g. Aditya Singh"
                  value={candidateName}
                  onChange={(e) => setCandidateName(e.target.value)}
                />
              </div>
              <div>
                <h2 className="text-sm font-medium">Candidate email</h2>
                <Input
                  className="mt-2"
                  placeholder="e.g. adityasingh@gmail.com"
                  value={candidateEmail}
                  onChange={(e) => setCandidateEmail(e.target.value)}
                />
              </div>
            </div>

            <div className="mt-5">
              <h2 className="text-sm font-medium">Interview Duration</h2>
              <Select value={duration} onValueChange={setDuration}>
                <SelectTrigger className="w-full mt-2">
                  <SelectValue placeholder="Select Duration" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="5 Min">5 Min</SelectItem>
                  <SelectItem value="15 Min">15 Min</SelectItem>
                  <SelectItem value="30 Min">30 Min</SelectItem>
                  <SelectItem value="45 Min">45 Min</SelectItem>
                  <SelectItem value="60 Min">60 Min</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="mt-5">
              <h2 className="text-sm font-medium">Interview Type</h2>
              <div className="flex gap-3 flex-wrap mt-2">
                {InterviewType.map((type, index) => (
                  <div
                    key={index}
                    className={`flex items-center cursor-pointer gap-2 p-1 px-2 border border-gray-300 rounded-2xl hover:bg-secondary ${
                      types.includes(type.title) ? "bg-blue-100 text-primary" : "bg-white"
                    }`}
                    onClick={() => toggleType(type.title)}
                  >
                    <type.icon className="h-4 w-4" />
                    <span>{type.title}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-7 flex justify-end">
              <Button onClick={submit}>
                Generate Questions <ArrowRight />
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default MatchResult;

"use client";
import React, { useRef, useState } from "react";
import axios from "axios";
import { toast } from "sonner";
import { ArrowRight, FileText, Loader2, CloudUpload, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";

const MAX_MB = 5;

function ResumeForm({ values, onChange, onSubmit, submitting }) {
  const fileRef = useRef(null);
  const [reading, setReading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [fileName, setFileName] = useState("");

  const handleFile = async (file) => {
    if (!file) return;
    if (file.size > MAX_MB * 1024 * 1024) {
      toast.error(`File is too large. Max size is ${MAX_MB} MB.`);
      return;
    }

    setReading(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await axios.post("/api/resume-extract", body);
      onChange("resumeText", res.data.text);
      setFileName(file.name);
      toast.success("Resume read successfully");
    } catch (e) {
      toast.error(e?.response?.data?.error || "Could not read this file. Paste the resume text instead.");
    } finally {
      setReading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const clearResume = () => {
    onChange("resumeText", "");
    setFileName("");
  };

  const canSubmit =
    values.jobDescription?.trim().length >= 20 && values.resumeText?.trim().length >= 80;

  return (
    <div className="p-5 bg-white rounded-xl">
      <div>
        <h2 className="text-sm font-medium">Job Position</h2>
        <Input
          placeholder="e.g. Full Stack Developer"
          className="mt-2"
          value={values.jobPosition}
          onChange={(e) => onChange("jobPosition", e.target.value)}
        />
      </div>

      <div className="mt-5">
        <h2 className="text-sm font-medium">Job Description</h2>
        <Textarea
          placeholder="Paste the job description here"
          className="h-[200px] mt-2"
          value={values.jobDescription}
          onChange={(e) => onChange("jobDescription", e.target.value)}
        />
      </div>

      <div className="mt-5">
        <h2 className="text-sm font-medium">Candidate Resume</h2>

        <div
          className={`mt-2 flex flex-col items-center justify-center gap-2 text-center border-2 border-dashed rounded-xl p-6 cursor-pointer transition-colors ${
            dragOver ? "border-primary bg-blue-50" : "border-gray-300 hover:bg-secondary"
          }`}
          onClick={() => fileRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            handleFile(e.dataTransfer.files?.[0]);
          }}
        >
          {reading ? (
            <Loader2 className="h-8 w-8 text-primary animate-spin" />
          ) : fileName ? (
            <FileText className="h-8 w-8 text-primary" />
          ) : (
            <CloudUpload className="h-8 w-8 text-primary" />
          )}
          <p className="font-medium">
            {reading ? "Reading resume..." : fileName ? fileName : "Click to upload or drag & drop the resume"}
          </p>
          <p className="text-sm text-gray-500">PDF, DOCX or TXT - up to {MAX_MB} MB</p>
        </div>
        {/* kept outside the clickable zone, otherwise the programmatic click bubbles back up and loops */}
        <input
          ref={fileRef}
          type="file"
          accept=".pdf,.docx,.txt,.md"
          className="hidden"
          onChange={(e) => handleFile(e.target.files?.[0])}
        />

        <div className="flex items-center justify-between mt-4">
          <h2 className="text-sm font-medium">Resume text</h2>
          {values.resumeText && (
            <button
              type="button"
              onClick={clearResume}
              className="text-sm text-gray-500 hover:text-red-600 flex items-center gap-1"
            >
              <X className="h-4 w-4" /> Clear
            </button>
          )}
        </div>
        <Textarea
          placeholder="...or paste the resume text here. Text read from an uploaded file also appears here so you can check it."
          className="h-[220px] mt-2"
          value={values.resumeText}
          onChange={(e) => onChange("resumeText", e.target.value)}
        />
      </div>

      <div className="mt-7 flex justify-end">
        <Button onClick={onSubmit} disabled={!canSubmit || submitting || reading}>
          {submitting && <Loader2 className="animate-spin" />}
          Check Match <ArrowRight />
        </Button>
      </div>
    </div>
  );
}

export default ResumeForm;

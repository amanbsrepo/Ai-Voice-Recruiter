"use client";
import React, { useRef, useState } from "react";
import { toast } from "sonner";
import { resumeFileLimitMB, resumeFileTypes, uploadResumeText } from "@/services/resumeUpload";
import { ArrowRight, FileText, Loader2, CloudUpload, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";

function ResumeForm({ values, onChange, onSubmit, submitting }) {
  const fileRef = useRef(null);
  const [reading, setReading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [fileName, setFileName] = useState("");

  const handleFile = async (file) => {
    if (!file) return;
    setReading(true);
    try {
      onChange("resumeText", await uploadResumeText(file));
      setFileName(file.name);
      toast.success("Resume read successfully");
    } catch (e) {
      toast.error(e?.response?.data?.error || e.message || "Could not read this file. Paste the resume text instead.");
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
          maxLength={160}
          className="mt-2"
          value={values.jobPosition}
          onChange={(e) => onChange("jobPosition", e.target.value)}
        />
      </div>

      <div className="mt-5">
        <h2 className="text-sm font-medium">Job Description</h2>
        <Textarea
          placeholder="Paste the job description here"
          maxLength={6000}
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
          <p className="text-sm text-gray-500">PDF, DOCX or TXT - up to {resumeFileLimitMB} MB</p>
        </div>
        {/* kept outside the clickable zone, otherwise the programmatic click bubbles back up and loops */}
        <input
          ref={fileRef}
          type="file"
          accept={resumeFileTypes}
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
          maxLength={12000}
          placeholder="...or paste the resume text here. Text read from an uploaded file also appears here so you can check it."
          className="h-[220px] mt-2"
          value={values.resumeText}
          onChange={(e) => onChange("resumeText", e.target.value)}
        />
      </div>

      <div className="mt-7 flex justify-end">
        <Button onClick={onSubmit} disabled={!canSubmit || submitting || reading}>
          {submitting && <Loader2 className="animate-spin" />}
          Review Resume Evidence <ArrowRight />
        </Button>
      </div>
    </div>
  );
}

export default ResumeForm;

import { FileSearch, Phone, Video } from "lucide-react";
import Link from "next/link";
import React from "react";

function CreateOptions() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
      <Link
        href={"/dashboard/create-interview"}
        className="bg-white border border-gray-200 rounded-lg p-5 flex flex-col gap-2 cursor-pointer hover:shadow-md transition-shadow"
      >
        <Video className="p-3 text-primary bg-blue-50 rounded-lg h-12 w-12" />
        <h2 className="font-bold">Create New Interview</h2>
        <p className="text-gray-500">
          Create AI Interviews and schedule then with Candidates
        </p>
      </Link>

      <Link
        href={"/resume-match"}
        className="bg-white border border-gray-200 rounded-lg p-5 flex flex-col gap-2 cursor-pointer hover:shadow-md transition-shadow"
      >
        <div className="flex items-center justify-between">
          <FileSearch className="p-3 text-primary bg-blue-50 rounded-lg h-12 w-12" />
          <span className="text-xs font-medium text-primary bg-blue-50 rounded-3xl px-2 py-1">
            New
          </span>
        </div>
        <h2 className="font-bold">Resume Match & Interview</h2>
        <p className="text-gray-500">
          Upload a resume with a job description, see how well it matches, then
          create an interview based on the resume
        </p>
      </Link>

      <div className="bg-white border border-gray-200 rounded-lg p-5 flex flex-col gap-2">
        <Phone className="p-3 text-primary bg-blue-50 rounded-lg h-12 w-12" />
        <h2 className="font-bold">Create Phone Screening Call</h2>
        <p className="text-gray-500">
          Schedule phone screening calls with candidates
        </p>
      </div>
    </div>
  );
}

export default CreateOptions;

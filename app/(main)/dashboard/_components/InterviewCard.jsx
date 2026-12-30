import { Button } from "@/components/ui/button";
import { ArrowRight, Copy, Trash2 } from "lucide-react";
import moment from "moment";
import React, { useState } from "react";
import { toast } from "sonner";
import Link from "next/link";
import { deleteOwnedInterview } from "@/services/recruiterInterviews";
import { useDemo } from '@/app/provider';
import { copyToClipboard, getInterviewUrl as buildInterviewUrl } from "@/lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

function InterviewCard({ interview, viewDetail = false, onDelete }) {
  const demo = useDemo();
  const [showDeleteAlert, setShowDeleteAlert] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const getInterviewUrl = () => buildInterviewUrl(interview?.interview_id);

  const copyLink = async () => {
    const ok = await copyToClipboard(getInterviewUrl());
    if (ok) toast.success("Interview link copied!");
    else toast.error("Failed to copy link");
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      if (!await deleteOwnedInterview(interview.interview_id)) throw new Error();
      toast.success("Interview deleted successfully!");
      setShowDeleteAlert(false);

      // Call the onDelete callback to refresh the list
      if (onDelete) {
        onDelete();
      }
    } catch {
      toast.error("Failed to delete interview. Please try again.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <div className="p-4 sm:p-6 bg-white rounded-xl border border-gray-200 shadow-sm hover:shadow-md transition-all duration-200 w-full dark:bg-gray-800 dark:border-gray-700">
        {/* Header Section */}
       <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 w-full break-words">
          <div className="flex items-start gap-3 w-full">
            <div className="h-3 w-3 bg-blue-500 rounded-full mt-1.5 flex-shrink-0 dark:bg-blue-400" />
            <div className="flex-1 min-w-0">
              <h2 className="text-base sm:text-lg font-semibold text-gray-900 dark:text-white break-words whitespace-normal">
  {interview?.jobPosition}
</h2>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1">
                <span className="text-xs sm:text-sm text-gray-500 dark:text-gray-300">
                  {interview?.created_at ? moment(interview.created_at).format("DD MMM YYYY") : "Date unavailable"}
                </span>
                <span className="text-xs text-gray-300 dark:text-gray-500">
                  •
                </span>
                <span className="text-xs sm:text-sm text-gray-500 dark:text-gray-300">
                  {interview?.duration}
                </span>
                <span className="text-xs sm:text-sm bg-gray-100 px-2 py-0.5 rounded-full text-gray-700 dark:bg-gray-700 dark:text-gray-200">
                  {interview["interview_results"]?.length || 0} candidate
                  {interview["interview_results"]?.length !== 1 ? "s" : ""}
                </span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 self-start sm:self-auto mt-2 sm:mt-0">
            <span className="px-2 py-1 text-xs font-medium bg-blue-50 text-blue-600 rounded-full whitespace-nowrap dark:bg-blue-900 dark:text-blue-200">
              Scheduled
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowDeleteAlert(true)}
              className="p-1 h-8 w-8 text-red-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-900/20"
            >
              <Trash2 size={16} />
            </Button>
          </div>
        </div>

        {/* Action Buttons */}
        {!viewDetail && demo ? (
          <div className="flex flex-col sm:flex-row gap-2 sm:gap-3 mt-4 sm:mt-6">
            <Button
              variant="outline"
              className="flex-1 flex items-center justify-center gap-2 hover:bg-gray-50 dark:hover:bg-gray-700 dark:border-gray-600 dark:text-gray-200 py-2 text-sm sm:text-base"
              onClick={copyLink}
            >
              <Copy size={16} className="text-gray-600 dark:text-gray-300" />
              <span>Copy Link</span>
            </Button>
          </div>
        ) : (
          <Button asChild variant="outline" className="mt-4 w-full">
            <Link href={`/scheduled-interview/${interview.interview_id}/details`}>View Details <ArrowRight /></Link>
          </Button>
        )}
      </div>

      {/* Delete Alert Dialog */}
      <AlertDialog open={showDeleteAlert} onOpenChange={setShowDeleteAlert}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Interview</AlertDialogTitle>
            <div
              id="alert-description"
              className="text-muted-foreground text-sm"
            >
              Are you sure you want to delete the interview for{" "}
              <strong>{interview?.jobPosition}</strong>? This action cannot be
              undone and will permanently remove:
              <ul className="list-disc list-inside mt-2 space-y-1">
                <li>The interview link</li>
                <li>
                  All candidate responses (
                  {interview["interview_results"]?.length || 0} candidates)
                </li>
                <li>Saved interview observations</li>
              </ul>
            </div>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleting}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              {deleting ? (
                <>
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                  Deleting...
                </>
              ) : (
                "Delete Interview"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export default InterviewCard;

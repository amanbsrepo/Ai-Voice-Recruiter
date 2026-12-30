"use client";
import { useUser } from "@/app/provider";
import { Button } from "@/components/ui/button";
import Image from "next/image";
import { supabase } from "@/services/supabaseClient";
import { toast } from "sonner";
import React from "react";
import { demoActive, setDemoSession } from "@/lib/offline";

function WelcomeContainer() {
  const { user } = useUser();
  return (
    <div className="bg-white p-5 rounded-xl flex justify-between items-center">
      <div>
        <h2 className="text-lg font-bold">
          Welcome Back{user?.name ? `, ${user.name}` : ","}
        </h2>
        <h2 className="text-gray-500">
          AI-assisted interviews, reviewed by you
        </h2>
      </div>
      <div className="flex items-center gap-3">
        {/^https:\/\/lh3\.googleusercontent\.com\//.test(user?.picture || "") && (
          <Image src={user.picture} alt="Recruiter avatar" width={50} height={50} className="rounded-full" />
        )}
        <Button variant="outline" onClick={async () => {
          try {
            if (!demoActive) {
              const response = await fetch('/api/recruiter/session', { method: 'DELETE' });
              if (!response.ok) throw new Error();
            }
            const { error } = await supabase.auth.signOut();
            if (error) throw error;
            if (demoActive) {
              setDemoSession(false);
              window.location.assign('/auth');
            }
          } catch {
            toast.error("Could not sign out. Please try again.");
          }
        }}>Sign out</Button>
      </div>
    </div>
  );
}

export default WelcomeContainer;

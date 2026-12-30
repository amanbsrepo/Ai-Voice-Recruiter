"use client";
import { supabase } from "@/services/supabaseClient";
import { Button } from "@/components/ui/button";
import Image from "next/image";
import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { fullSignInUrl, offlineMode } from "@/lib/offline";
import { useUser } from "@/app/provider";

const setupGuide = "https://github.com/amanbsrepo/Ai-Voice-Recruiter#run-the-full-version";

function Login() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [setupNote, setSetupNote] = useState(false);
  const { user, loading, error: sessionError } = useUser();

  useEffect(() => {
    if (!offlineMode && user) router.replace("/dashboard");
  }, [user, router]);

  const signIn = async () => {
    setPending(true);
    setError("");
    try {
      const result = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/auth` },
      });
      if (result.error) throw result.error;
      if (offlineMode) router.replace("/dashboard");
    } catch {
      setError("Could not start sign-in. Please try again.");
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="flex flex-col items-center justify-center h-screen">
      <div className="flex flex-col items-center border rounded-2xl p-8">
        <Image
          src={"/logo1.png"}
          priority
          alt="logo"
          width={400}
          height={100}
          className="w-[180px]"
        />

        <div className="flex  items-center flex-col">
          <Image
            src={"/login.png"}
            alt="login"
            width={600}
            height={400}
            className="w-[350px] h-[200] rounded-2xl"
          />
          <h2 className="text-2xl font-bold text-center mt-5">
            AI Recruiter
          </h2>
          <p className="text-gray-500 text-center">
            {offlineMode ? "Try the demo, or sign in to the full version" : "Sign in with Google"}
          </p>
          <Button className="mt-7 w-full" onClick={signIn} disabled={pending || loading || !supabase}>
            {(pending || loading) ? "Connecting…" : offlineMode ? "Sign in as demo recruiter" : "Login with Google"}
          </Button>
          {offlineMode && (
            <Button className="mt-3 w-full" variant="outline" onClick={() => fullSignInUrl ? window.location.assign(fullSignInUrl) : setSetupNote(true)}>Login with Google</Button>
          )}
          {setupNote && (
            <p role="status" className="mt-3 max-w-[350px] text-center text-sm">
              Google sign-in is part of the full version, which needs your own API keys.{" "}
              <a className="underline" href={setupGuide} target="_blank" rel="noreferrer">See how to set it up</a>
            </p>
          )}
          {(error || sessionError || !supabase) && <p role="alert">{error || sessionError || "Supabase is not configured."}</p>}
        </div>
      </div>
    </div>
  );
}

export default Login;

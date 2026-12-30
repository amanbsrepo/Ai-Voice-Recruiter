"use client";
import { googleAvailable, signInDemo, signInGoogle } from "@/services/supabaseClient";
import { Button } from "@/components/ui/button";
import Image from "next/image";
import Link from "next/link";
import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { demoActive, demoEnabled, offlineMode, setDemoSession } from "@/lib/offline";
import { useUser } from "@/app/provider";

const setupGuide = "https://github.com/amanbsrepo/Ai-Voice-Recruiter#run-the-full-version";

function Login() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [setupNote, setSetupNote] = useState(false);
  const { user, loading, error: sessionError } = useUser();
  const showDemo = demoEnabled || offlineMode;
  const googleReady = googleAvailable && !offlineMode;

  useEffect(() => {
    if (!demoActive && user) router.replace("/dashboard");
  }, [user, router]);

  const start = async (demo) => {
    setPending(true);
    setError("");
    try {
      setDemoSession(demo);
      const result = await (demo ? signInDemo() : signInGoogle());
      if (result.error) throw result.error;
      if (demo) window.location.assign("/dashboard");
    } catch {
      setError("Could not start sign-in. Please try again.");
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
            {showDemo ? "Try the demo, or sign in to use the AI version" : "Sign in with Google"}
          </p>
          {showDemo && <>
            <Button className="mt-7 w-full" onClick={() => start(true)} disabled={pending}>
              Sign in as demo recruiter
            </Button>
            <p className="mt-2 text-center text-sm text-gray-600">No account needed. Uses sample questions.</p>
          </>}
          <Button className={showDemo ? "mt-5 w-full" : "mt-7 w-full"} variant={showDemo ? "outline" : "default"}
            onClick={() => googleReady ? start(false) : setSetupNote(true)}
            disabled={pending || loading || (!googleReady && !showDemo)}>
            {pending ? "Connecting…" : "Login with Google"}
          </Button>
          {showDemo && googleReady && (
            <p className="mt-2 text-center text-sm text-gray-600">AI writes the questions and your interviews are saved.</p>
          )}
          {setupNote && (
            <p role="status" className="mt-3 max-w-[350px] text-center text-sm">
              Google sign-in is part of the full version, which needs your own API keys.{" "}
              <a className="underline" href={setupGuide} target="_blank" rel="noreferrer">See how to set it up</a>
            </p>
          )}
          <Link className="mt-5 text-sm text-gray-600 underline" href="/privacy">Privacy</Link>
          {(error || sessionError || (!googleReady && !showDemo)) && (
            <p role="alert" className="mt-3 max-w-[350px] text-center text-sm text-red-700">{error || sessionError || "Supabase is not configured."}</p>
          )}
        </div>
      </div>
    </div>
  );
}

export default Login;

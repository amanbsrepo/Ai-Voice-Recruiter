"use client";
import { supabase } from "@/services/supabaseClient";
import { Button } from "@/components/ui/button";
import Image from "next/image";
import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { offlineMode } from "@/lib/offline";
import { useUser } from "@/app/provider";

function Login() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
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
            {offlineMode ? "Use the synthetic recruiter account" : "Sign in with Google"}
          </p>
          <Button className="mt-7 w-full" onClick={signIn} disabled={pending || loading || !supabase}>
            {(pending || loading) ? "Connecting…" : offlineMode ? "Sign in as demo recruiter" : "Login with Google"}
          </Button>
          {(error || sessionError || !supabase) && <p role="alert">{error || sessionError || "Supabase is not configured."}</p>}
        </div>
      </div>
    </div>
  );
}

export default Login;

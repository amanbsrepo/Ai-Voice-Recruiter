"use client";
import { useUser } from "@/app/provider";
import { Button } from "@/components/ui/button";
import Image from "next/image";
import Link from "next/link";
import React from "react";

function WelcomeContainer() {
  const { user } = useUser();
  return (
    <div className="bg-white p-5 rounded-xl flex justify-between items-center">
      <div>
        <h2 className="text-lg font-bold">
          Welcome Back{user?.name ? `, ${user.name}` : ","}
        </h2>
        <h2 className="text-gray-500">
          AI-Driven Interview,Hassel-Free Hiring
        </h2>
      </div>
      {user?.picture ? (
        <Image
          src={user.picture}
          alt="userAvatar"
          width={50}
          height={50}
          className="rounded-full"
        />
      ) : (
        !user && (
          <Button asChild variant={"outline"}>
            <Link href="/auth">Login</Link>
          </Button>
        )
      )}
    </div>
  );
}

export default WelcomeContainer;

"use client";
import { UserDetailContext } from "@/context/UserDetailContext";
import { supabase } from "@/services/supabaseClient";
import React, { useEffect, useState, useContext } from "react";

function AppProvider({ children }) {
  const [user, setUser] = useState(null);

  useEffect(() => {
    const initializeUser = async () => {
      const { data } = await supabase.auth.getUser();
      const authUser = data?.user;
      if (!authUser?.email) {
        setUser(null);
        return;
      }

      // Resolve profile fields from Google metadata.
      //these further line is add by cursor
      const metadata = authUser.user_metadata || {};
      const resolvedName = metadata.name || metadata.full_name || metadata.user_name || metadata.given_name || null;
      const resolvedPicture = metadata.picture || metadata.avatar_url || null;

      // Seed UI immediately so name shows without waiting for DB
      setUser((prev) => prev ?? { name: resolvedName, email: authUser.email, picture: resolvedPicture });

      // Check if user exists in "Users" table
      const { data: existingUsers, error: selectError } = await supabase
        .from("Users")
        .select("*")
        .eq("email", authUser.email);

      if (selectError) {
        console.error(selectError);
        return;
      }

      if (!existingUsers || existingUsers.length === 0) {
        // upsert: the login redirect triggers this function twice at the same time,
        // a plain insert made the second call fail with a duplicate-email error
        const { data: inserted, error: insertError } = await supabase
          .from("Users")
          .upsert(
            [{ name: resolvedName, email: authUser.email, picture: resolvedPicture }],
            { onConflict: "email" }
          )
          .select()
          .single();

        if (insertError) {
          console.error("Could not save user:", insertError.message, insertError.code, insertError.details);
          return;
        }

        setUser(inserted);
        return;
      }

      setUser(existingUsers[0]);
    };

    // Initialize on mount
    initializeUser();

    // Listen for auth state changes (e.g., after Google OAuth redirect)
    const { data: authListener } = supabase.auth.onAuthStateChange(() => {
      initializeUser();
    });

    return () => {
      authListener?.subscription?.unsubscribe?.();
    };
  }, []);

  return (
    <UserDetailContext.Provider value={{ user, setUser }}>
      <div>{children}</div>
    </UserDetailContext.Provider>
  );
}

export default AppProvider;

export const useUser = () => {
  const context = useContext(UserDetailContext);
  return context;
};
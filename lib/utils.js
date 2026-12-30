import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import { offlineMode } from "./offline.js";

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

/**
 * Base URL used to build interview links.
 * Uses NEXT_PUBLIC_HOST_URL when it is set, otherwise the URL the app is
 * currently opened on (so the copied link is always a full, working URL).
 */
export function getBaseUrl() {
  if (offlineMode) return typeof window === "undefined" ? "" : window.location.origin;
  const fromEnv = (process.env.NEXT_PUBLIC_HOST_URL || "").trim().replace(/\/+$/, "");
  if (fromEnv) return fromEnv;
  if (typeof window !== "undefined") return window.location.origin;
  return "";
}

export function getInterviewUrl(interview_id) {
  return `${getBaseUrl()}/interview/${interview_id}`;
}

/**
 * Copy text to the clipboard. Works on https/localhost (Clipboard API) and
 * falls back to execCommand for plain-http network URLs (e.g. 192.168.x.x:3000).
 * Returns true on success.
 */
export async function copyToClipboard(text) {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) {
    // fall through to the legacy path
  }

  try {
    const el = document.createElement("textarea");
    el.value = text;
    el.setAttribute("readonly", "");
    el.style.position = "fixed";
    el.style.opacity = "0";
    document.body.appendChild(el);
    el.select();
    el.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(el);
    return ok;
  } catch (e) {
    return false;
  }
}

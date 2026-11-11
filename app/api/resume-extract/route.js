import { NextResponse } from "next/server";
import { extractResumeText, MAX_RESUME_BYTES } from "@/lib/extractResumeText";

export const runtime = "nodejs";

export async function POST(req) {
  try {
    const form = await req.formData();
    const file = form.get("file");

    if (!file || typeof file === "string" || typeof file.arrayBuffer !== "function") {
      return NextResponse.json({ error: "Please choose a resume file." }, { status: 400 });
    }
    if (file.size > MAX_RESUME_BYTES) {
      return NextResponse.json({ error: "File is too large. Max size is 5 MB." }, { status: 413 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const text = await extractResumeText(buffer, file.name || "");

    if (!text || text.length < 40) {
      return NextResponse.json(
        {
          error:
            "Could not read any text from this file (it may be a scanned image). Please paste the resume text instead.",
        },
        { status: 422 }
      );
    }

    return NextResponse.json({ text, fileName: file.name, chars: text.length });
  } catch (e) {
    console.error("Resume extract failed:", e?.message || e);
    const missingPackage = /Cannot find module|Module not found/i.test(e?.message || "");
    return NextResponse.json(
      {
        error: missingPackage
          ? "PDF reader is not installed. Run `npm install` once (package: unpdf) and restart, or paste the resume text."
          : e?.message || "Could not read this file.",
      },
      { status: 422 }
    );
  }
}

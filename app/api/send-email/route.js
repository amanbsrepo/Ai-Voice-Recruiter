import { NextResponse } from "next/server";
import { sendEmail } from "@/lib/emailService";

export async function POST(req) {
  try {
    const { to, subject, body } = await req.json();

    if (!to || !subject || !body) {
      return NextResponse.json(
        { 
          success: false,
          error: "Missing required fields: to, subject, body" 
        },
        { status: 400 }
      );
    }

    const result = await sendEmail(to, subject, body);

    const statusCode = result.success ? 200 : 500;
    return NextResponse.json(result, { status: statusCode });
  } catch (error) {
    console.error("❌ Error in send-email route:", error);
    
    return NextResponse.json(
      {
        success: false,
        error: error?.message || "Failed to send email",
        errorName: error?.name || "UnknownError",
        details: error?.toString() || "Unknown error occurred"
      },
      { status: 500 }
    );
  }
}

import { FEEDBACK_PROMPT } from "@/services/Constants";
import { NextResponse } from "next/server";
import { askAIForJSON, fillPrompt } from "@/lib/ai";

export async function POST(req) {
    try {
        const { conversation } = await req.json();

        if (!conversation) {
            return NextResponse.json(
                { error: "Conversation data is required", content: null },
                { status: 400 }
            );
        }

        const FINAL_PROMPT = fillPrompt(FEEDBACK_PROMPT, {
            conversation: JSON.stringify(conversation),
        });

        // Uses the same model as question generation (OPENROUTER_MODEL, default "openrouter/free"),
        // retries when the free model returns broken JSON
        const parsed = await askAIForJSON(FINAL_PROMPT, {
            validate: (o) => o?.feedback?.rating || o?.rating,
        });

        return NextResponse.json({ content: JSON.stringify(parsed), error: null });
    } catch (e) {
        console.error("Error generating feedback:", e?.message || e);
        return NextResponse.json(
            { error: e?.message || "Failed to generate feedback", content: null },
            { status: 500 }
        );
    }
}
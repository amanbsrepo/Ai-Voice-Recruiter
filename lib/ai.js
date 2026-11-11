// Server-side helpers for calling the LLM (OpenRouter through the OpenAI SDK).
import OpenAI from "openai";

export const AI_MODEL = process.env.OPENROUTER_MODEL || "openrouter/free";

export function getAIClient() {
  return new OpenAI({
    baseURL: process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1",
    apiKey: process.env.OPENROUTER_API_KEY,
  });
}

/**
 * Fill {{placeholders}} in a prompt. Replaces EVERY occurrence and does not
 * interpret "$&" / "$1" inside the values (resumes can contain "$").
 */
export function fillPrompt(template, values) {
  let out = template;
  for (const [key, value] of Object.entries(values)) {
    out = out.split(`{{${key}}}`).join(String(value ?? ""));
  }
  return out;
}

/**
 * Parse JSON coming back from an LLM: tolerates ```json fences, text around the
 * object and trailing commas. Returns null when nothing parseable is found.
 */
export function parseJSONLoose(text) {
  if (!text || typeof text !== "string") return null;

  let cleaned = text.replace(/```json/gi, "").replace(/```/g, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  cleaned = cleaned.slice(start, end + 1);

  try {
    return JSON.parse(cleaned);
  } catch (e) {
    try {
      return JSON.parse(cleaned.replace(/,\s*([}\]])/g, "$1"));
    } catch (e2) {
      return null;
    }
  }
}

/**
 * Ask the model for a JSON answer. Free models sometimes return broken JSON or
 * an empty message, so retry a couple of times before giving up.
 * `validate(obj)` should return true when the parsed object has the shape we need.
 */
export async function askAIForJSON(prompt, { validate = () => true, attempts = 3 } = {}) {
  if (!process.env.OPENROUTER_API_KEY) {
    throw new Error("OPENROUTER_API_KEY is missing in .env");
  }

  const client = getAIClient();
  let lastError = null;

  for (let i = 0; i < attempts; i++) {
    try {
      const completion = await client.chat.completions.create({
        model: AI_MODEL,
        messages: [{ role: "user", content: prompt }],
      });

      const content = completion?.choices?.[0]?.message?.content;
      const parsed = parseJSONLoose(content);
      if (parsed && validate(parsed)) return parsed;

      lastError = new Error("The AI returned an invalid answer. Please try again.");
    } catch (e) {
      lastError = e;
    }
  }

  throw lastError || new Error("AI request failed");
}

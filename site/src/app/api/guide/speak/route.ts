import { GoogleGenAI } from "@google/genai";

export const maxDuration = 30;

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return new Response("Forbidden", { status: 403 });
  }
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    return new Response("GEMINI_API_KEY not configured", { status: 503 });
  }

  let body: { text?: string; voice?: string };
  try {
    body = await request.json();
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  const text = String(body.text ?? "").trim().slice(0, 900);
  if (!text) return new Response("Missing text", { status: 400 });

  try {
    // Gemini 3.8 TTS requires apiVersion v1beta per official docs.
    const ai = new GoogleGenAI({ apiKey: key, httpOptions: { apiVersion: "v1beta" } });
    const interaction = await ai.interactions.create({
      model: "gemini-3.8-flash-lite-tts",
      input: [
        {
          type: "user_input",
          content: [
            {
              type: "text",
              text,
              annotations: [
                {
                  type: "speech_metadata",
                  style: "warm, friendly, lively travel guide speaking right beside a visitor",
                },
              ],
            },
          ],
        },
      ],
      response_format: { type: "audio" },
      generation_config: {
        speech_config: [{ voice: body.voice ?? "Kore" }],
      },
    });

    const data = interaction.output_audio?.data;
    if (!data) {
      return new Response("No audio generated", { status: 502 });
    }
    const mime = interaction.output_audio?.mime_type ?? "audio/wav";
    const buf = Buffer.from(data, "base64");
    return new Response(buf, {
      status: 200,
      headers: {
        "Content-Type": mime,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("Guide TTS error:", err);
    return new Response(err instanceof Error ? err.message : "TTS failed", { status: 502 });
  }
}

// ----------------------------
// server.js (ESM) — Hugging Face Router version
// ----------------------------
import express from "express";
import cors from "cors";
import fetch from "node-fetch";
import bodyParser from "body-parser";
import dotenv from "dotenv";

// Load env vars from .env (must be in the same folder)
dotenv.config({ override: true });

// Read env vars
const HF_KEY = process.env.HF_KEY;
const HF_SUMMARY_MODEL = process.env.HF_SUMMARY_MODEL || "facebook/bart-large-cnn";
const HF_TTS_MODEL =
  process.env.HF_TTS_MODEL || "espnet/kan-bayashi_ljspeech_vits";

if (!HF_KEY) {
  console.error("❌ HF_KEY is missing in .env");
  process.exit(1);
}

console.log("HF_KEY length:", HF_KEY.length);
console.log("HF_SUMMARY_MODEL:", HF_SUMMARY_MODEL);
console.log("HF_TTS_MODEL:", HF_TTS_MODEL);

// Hugging Face Router endpoints (api-inference is deprecated)
const HF_SUMMARIZE_URL =
  `https://router.huggingface.co/hf-inference/models/${HF_SUMMARY_MODEL}`;
const HF_TTS_URL =
  `https://router.huggingface.co/hf-inference/models/${HF_TTS_MODEL}`;

const app = express();
app.use(cors());
app.use(bodyParser.json({ limit: "30mb" }));

// Small helper for text responses
async function fetchAndText(url, options = {}) {
  const resp = await fetch(url, options);
  const text = await resp.text();
  return { status: resp.status, text };
}

// ============================
// SUMMARIZE ROUTE
// ============================
app.post("/summarize", async (req, res) => {
  try {
    const { text } = req.body;
    if (!text) return res.status(400).json({ error: "text required" });

    const { status, text: bodyText } = await fetchAndText(HF_SUMMARIZE_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${HF_KEY}`,
        "Content-Type": "application/json",
        // Router-friendly extras (not strictly required but recommended)
        "x-use-cache": "false",
        "X-Requested-With": "XMLHttpRequest",
      },
      body: JSON.stringify({
        inputs: text,
        parameters: { max_new_tokens: 150 },
      }),
    });

    console.log("/summarize → HF status:", status);

    if (status >= 200 && status < 300) {
      // HF typically returns JSON like [{ summary_text: "..." }]
      return res.status(200).json(JSON.parse(bodyText));
    }

    // Bubble up HF error body + status
    return res.status(status).send(bodyText);
  } catch (err) {
    console.error("Summarize error:", err);
    return res.status(500).json({ error: err.message });
  }
});

// ============================
// TEXT TO SPEECH ROUTE
// ============================
// ============================
// TEXT TO SPEECH ROUTE (ElevenLabs model)
// ============================
app.post("/tts", async (req, res) => {
  try {
    const { text } = req.body;
    if (!text) return res.status(400).json({ error: "text required" });

    const apiKey = process.env.ELEVEN_API_KEY;
    const voiceId = process.env.ELEVEN_VOICE_ID;
    const modelId = process.env.ELEVEN_MODEL_ID || "eleven_multilingual_v2";

    if (!apiKey || !voiceId) {
      return res.status(500).json({ error: "ELEVEN_API_KEY or ELEVEN_VOICE_ID missing" });
    }

    const elevenUrl = `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`;

    const resp = await fetch(elevenUrl, {
      method: "POST",
      headers: {
        "xi-api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "audio/mpeg", // mp3
      },
      body: JSON.stringify({
        text,
        model_id: modelId,
      }),
    });

    console.log("/tts → ElevenLabs status:", resp.status);

    if (!resp.ok) {
      const bodyText = await resp.text();
      return res.status(resp.status).send(bodyText);
    }

    const audioBuf = Buffer.from(await resp.arrayBuffer());
    res.set("Content-Type", "audio/mpeg");
    return res.status(200).send(audioBuf);
  } catch (err) {
    console.error("TTS error:", err);
    return res.status(500).json({ error: err.message });
  }
});


// ============================
// START SERVER
// ============================
const PORT = 5000;
app.listen(PORT, () => {
  console.log(`🔥 Backend is RUNNING on http://localhost:${PORT}`);
});

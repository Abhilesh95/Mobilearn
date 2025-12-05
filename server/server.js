// ----------------------------
// WORKING SERVER.JS (ESM) - ROUTER ENDPOINTS
// ----------------------------
import express from "express";
import cors from "cors";
import fetch from "node-fetch";
import bodyParser from "body-parser";
import https from "https";
import dotenv from "dotenv";

dotenv.config();

const app = express();
app.use(cors());
app.use(bodyParser.json({ limit: "30mb" }));

// Hugging Face API config
const HF_SUMMARIZE_URL = "https://router.huggingface.co/hf-inference/models/facebook/bart-large-cnn";
const HF_TTS_URL = "https://router.huggingface.co/models/espnet/kan-bayashi_ljspeech_vits";
const HF_KEY = process.env.HF_KEY;

// Avoid SSL certificate issues
const httpsAgent = new https.Agent({ rejectUnauthorized: false });

// Utility: fetch text from Hugging Face
async function fetchAndText(url, options = {}) {
  const resp = await fetch(url, options);
  const text = await resp.text();
  return { status: resp.status, headers: resp.headers.raw(), text };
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
      agent: httpsAgent,
      headers: {
        Authorization: `Bearer ${HF_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        inputs: text,
        parameters: { max_new_tokens: 150 }, // optional: limit summary length
      }),
    });

    console.log("/summarize → HF status:", status);

    if (status >= 200 && status < 300) {
      return res.status(200).json(JSON.parse(bodyText));
    }

    return res.status(status).send(bodyText);
  } catch (err) {
    console.error("Summarize error:", err);
    return res.status(500).json({ error: err.message });
  }
});

// ============================
// TEXT TO SPEECH ROUTE
// ============================
app.post("/tts", async (req, res) => {
  try {
    const { text } = req.body;
    if (!text) return res.status(400).json({ error: "text required" });

    const response = await fetch(HF_TTS_URL, {
      method: "POST",
      agent: httpsAgent,
      headers: {
        Authorization: `Bearer ${HF_KEY}`,
        "Content-Type": "application/json",
        Accept: "audio/wav",
      },
      body: JSON.stringify({ inputs: text }),
    });

    console.log("/tts → HF status:", response.status);

    if (response.ok) {
      const audio = Buffer.from(await response.arrayBuffer());
      res.set("Content-Type", "audio/wav");
      return res.status(200).send(audio);
    }

    return res.status(response.status).send(await response.text());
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

import express from "express";
import cors from "cors";
import fetch from "node-fetch";
import bodyParser from "body-parser";

const app = express();
app.use(cors());
app.use(bodyParser.json({ limit: "30mb" }));

// === PUT YOUR HUGGING FACE KEY HERE (replace the string) ===
const HF_KEY = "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";

// Helper that fetches and returns raw text & status (avoid JSON parse errors)
async function fetchAndText(url, options = {}) {
  const resp = await fetch(url, options);
  const text = await resp.text();
  return { status: resp.status, headers: resp.headers.raw(), text };
}

// Summarization route: use HF Inference API `facebook/bart-large-cnn`
app.post("/summarize", async (req, res) => {
  try {
    const { text } = req.body;
    if (!text) return res.status(400).json({ error: "text required" });

    const { status, text: bodyText } = await fetchAndText(
      "https://router.huggingface.co/models/facebook/bart-large-cnn",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${HF_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ inputs: text }),
      }
    );

    console.log("/summarize -> HF status:", status);
    if (status >= 200 && status < 300) {
      // HF returns JSON (usually)
      try {
        const data = JSON.parse(bodyText);
        return res.status(200).json(data);
      } catch (err) {
        console.warn("summarize: HF 2xx but not JSON:", bodyText.slice(0, 500));
        return res.status(502).send(bodyText);
      }
    } else {
      console.warn("summarize: HF non-2xx:", status, bodyText.slice(0, 500));
      return res.status(status).send(bodyText);
    }
  } catch (err) {
    console.error("summarize error", err);
    res.status(500).json({ error: err.message });
  }
});

// TTS route: call HF Inference API with a TTS model that returns audio/wav
app.post("/tts", async (req, res) => {
  try {
    const { text } = req.body;
    if (!text) return res.status(400).json({ error: "text required" });

    // Use a known HF TTS model hosted on Inference API
    const url =
      "https://router.huggingface.co/models/espnet/kan-bayashi_ljspeech_vits";

    const resp = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${HF_KEY}`,
        "Content-Type": "application/json",
        Accept: "audio/wav",
      },
      body: JSON.stringify({ inputs: text }),
    });

    console.log("/tts -> HF status:", resp.status);

    if (resp.ok) {
      const buffer = await resp.buffer();
      res.set("Content-Type", "audio/wav");
      return res.status(200).send(buffer);
    }

    const errText = await resp.text();
    console.warn("tts: HF non-2xx:", resp.status, errText.slice(0, 500));
    return res.status(resp.status).send(errText);
  } catch (err) {
    console.error("tts error", err);
    res.status(500).json({ error: err.message });
  }
});

const PORT = 5000;
app.listen(PORT, () => {
  console.log(`Backend running on http://localhost:${PORT}`);
});

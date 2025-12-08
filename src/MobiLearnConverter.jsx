import React, { useState, useRef, useEffect } from "react";

// PDF.js (legacy build) + worker bundled for Vite
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf";
import pdfWorkerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.js?url";
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

import mammoth from "mammoth";

/**
 * MobiLearnConverter (frontend)
 * - Upload PDF/DOCX/TXT
 * - Extract text client-side
 * - POST text to local backend: /summarize and /tts
 * - Render slides to canvas and record WebM; embed audio if backend returns real audio
 * - If backend TTS unavailable, use SpeechSynthesis fallback (play-only)
 */

export default function MobiLearnConverter() {
  const [fileName, setFileName] = useState(null);
  const [rawText, setRawText] = useState("");
  const [summary, setSummary] = useState("");
  const [slides, setSlides] = useState([]);
  const [loading, setLoading] = useState(false);
  const [videoUrl, setVideoUrl] = useState(null);

  const canvasRef = useRef(null);
  const recordedChunksRef = useRef([]);
  const audioRef = useRef(null);

  // --------------------------
  // Text extraction
  // --------------------------
  async function extractTextFromPDF(file) {
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    let text = "";
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      const pageText = content.items.map((it) => it.str).join(" ");
      text += pageText + "\n\n";
    }
    return text;
  }

  async function extractTextFromDocx(file) {
    const arrayBuffer = await file.arrayBuffer();
    const { value } = await mammoth.extractRawText({ arrayBuffer });
    return value;
  }

  // --------------------------
  // File handler
  // --------------------------
  async function handleFile(e) {
    const file = e.target.files[0];
    if (!file) return;
    setFileName(file.name);
    setLoading(true);
    try {
      let text = "";
      if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
        text = await extractTextFromPDF(file);
        // text = 'abc';
      } else if (
        file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
        /\.docx$/i.test(file.name)
      ) {
        text = await extractTextFromDocx(file);
      } else {
        text = await file.text();
      }
      setRawText(text);
      await summarizeText(text);
    } catch (err) {
      console.error("handleFile ERROR:", err);
      alert("Failed to extract text from the file. Check console for details.");
    } finally {
      setLoading(false);
    }
  }

  // --------------------------
  // Backend calls (summarize + tts)
  // --------------------------
  async function summarizeText(text) {
    setLoading(true);
    setSummary("");
    try {
      const resp = await fetch("http://localhost:5000/summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });

      if (!resp.ok) {
        console.warn("Backend summarization failed, status:", resp.status);
        const fallback = text.split(/[\.\n]\s+/).slice(0, 6).join(". ");
        setSummary(fallback);
        makeSlidesFromSummary(fallback);
        return;
      }

      // Expecting JSON summary; backend will return JSON when 2xx
      const data = await resp.json().catch(() => null);
      const s =
        (Array.isArray(data) && data[0] && data[0].summary_text) || data?.summary_text || null;
      const trimmed = (s || "").slice(0, 2000);

      if (trimmed) {
        setSummary(trimmed);
        makeSlidesFromSummary(trimmed);
      } else {
        const fallback = text.split(/[\.\n]\s+/).slice(0, 6).join(". ");
        setSummary(fallback);
        makeSlidesFromSummary(fallback);
      }
    } catch (err) {
      console.error("summarizeText ERROR", err);
      const fallback = text.split(/[\.\n]\s+/).slice(0, 6).join(". ");
      setSummary(fallback);
      makeSlidesFromSummary(fallback);
    } finally {
      setLoading(false);
    }
  }

  // generateTTSAudio:
  // returns { type: "blob", blob } when backend returns real audio
  // returns { type: "synth" } when backend TTS is unavailable (fallback to SpeechSynthesis)
  async function generateTTSAudio(text) {
    try {
      console.log("Requesting TTS from backend...");
      const resp = await fetch("http://localhost:5000/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });

      console.log("TTS backend status:", resp.status, resp.headers.get("content-type"));
      if (resp.ok) {
        // backend returned audio
        const blob = await resp.blob();
        console.log("TTS blob size:", blob.size, "type:", blob.type);
        return { type: "blob", blob };
      } else {
        // backend TTS not available — fallback to synth
        const txt = await resp.text().catch(() => "");
        console.warn("Backend TTS failed:", resp.status, txt);
        return { type: "synth" };
      }
    } catch (err) {
      console.error("generateTTSAudio ERROR", err);
      return { type: "synth" };
    }
  }

  // --------------------------
  // Slides
  // --------------------------
  function makeSlidesFromSummary(text) {
    const words = text.split(/\s+/).filter(Boolean);
    const slideSize = 20;
    const s = [];
    for (let i = 0; i < words.length; i += slideSize) {
      s.push(words.slice(i, i + slideSize).join(" "));
    }
    setSlides(s.length ? s : [text.slice(0, 200)]);
  }

  // --------------------------
  // Video + audio recording
  // --------------------------
//   async function recordSlidesAsVideo() {
//     if (!slides || slides.length === 0) return alert("No slides to render.");
//     setLoading(true);
//     setVideoUrl(null);
//     recordedChunksRef.current = [];

//     const canvas = canvasRef.current;
//     const ctx = canvas.getContext("2d");
//     canvas.width = 1280;
//     canvas.height = 720;

//     // Prepare audio result from generateTTSAudio
//     const ttsResult = await generateTTSAudio(summary || slides.join(". "));
//     let audioStream = null;
//     let tempAudioEl = null;
//     let usingSynth = false;

//     if (ttsResult && ttsResult.type === "blob") {
//       // got real audio blob from backend
//       const audioURL = URL.createObjectURL(ttsResult.blob);
//       tempAudioEl = new Audio(audioURL);
//       tempAudioEl.crossOrigin = "anonymous";
//       tempAudioEl.style.display = "none";
//       document.body.appendChild(tempAudioEl);
//       try {
//         await tempAudioEl.play();
//         tempAudioEl.pause();
//       } catch (e) {
//         console.warn("prime failed", e);
//       }
//       audioStream = tempAudioEl.captureStream ? tempAudioEl.captureStream() : null;
//       audioRef.current = tempAudioEl;
//     } else if (ttsResult && ttsResult.type === "synth") {
//       usingSynth = true;
//       console.warn("Using SpeechSynthesis fallback for narration (not embedded into video).");
//     } else {
//       console.warn("No TTS available; producing silent slideshow.");
//     }

//     // Canvas stream
//     const canvasStream = canvas.captureStream(30); // 30 fps

//     // Combine tracks
//     const combinedStream = new MediaStream();
//     canvasStream.getVideoTracks().forEach((t) => combinedStream.addTrack(t));
//     if (audioStream) audioStream.getAudioTracks().forEach((t) => combinedStream.addTrack(t));

//     let recorder;
//     try {
//       recorder = new MediaRecorder(combinedStream, { mimeType: "video/webm;codecs=vp9,opus" });
//     } catch (err) {
//       recorder = new MediaRecorder(combinedStream);
//     }

//     recorder.ondataavailable = (e) => {
//       if (e.data && e.data.size > 0) recordedChunksRef.current.push(e.data);
//     };
//     recorder.onstop = () => {
//       const blob = new Blob(recordedChunksRef.current, { type: "video/webm" });
//       const url = URL.createObjectURL(blob);
//       setVideoUrl(url);
//       setLoading(false);
//       // cleanup temp audio element
//       if (tempAudioEl && tempAudioEl.parentNode) tempAudioEl.parentNode.removeChild(tempAudioEl);
//     };

//     recorder.start();

//     // Playback + slide timing
//     if (audioRef.current || usingSynth) {
//       if (usingSynth) {
//         // SpeechSynthesis fallback: estimate duration ~0.13s/word
//         const textToSpeak = summary || slides.join(". ");
//         const words = (textToSpeak || "").split(/\s+/).length || 1;
//         const estimatedDuration = Math.max(2, Math.round(words * 0.13));
//         const perSlide = estimatedDuration / slides.length;

//         const utter = new SpeechSynthesisUtterance(textToSpeak);
//         window.speechSynthesis.cancel();
//         window.speechSynthesis.speak(utter);

//         for (let i = 0; i < slides.length; i++) {
//           renderSlide(ctx, slides[i], i + 1, slides.length);
//           await wait(perSlide * 1000);
//         }
//         await wait(500);
//         window.speechSynthesis.cancel();
//         recorder.stop();
//       } else {
//         // use actual audio element from backend
//         const audio = audioRef.current;
//         try {
//           await audio.play();
//         } catch (e) {
//           console.warn("Play during recording failed:", e);
//         }
//         const maxWait = 5000;
//         const start = Date.now();
//         while (isNaN(audio.duration) && Date.now() - start < maxWait) await wait(100);
//         const duration = audio.duration && !isNaN(audio.duration) ? audio.duration : slides.length * 2;
//         const perSlide = duration / slides.length;
//         for (let i = 0; i < slides.length; i++) {
//           renderSlide(ctx, slides[i], i + 1, slides.length);
//           await wait(perSlide * 1000);
//         }
//         await wait(500);
//         try {
//           audio.pause();
//           audio.currentTime = 0;
//         } catch (e) {}
//         recorder.stop();
//       }
//     } else {
//       // silent fallback: 2s per slide
//       for (let i = 0; i < slides.length; i++) {
//         renderSlide(ctx, slides[i], i + 1, slides.length);
//         await wait(2000);
//       }
//       await wait(500);
//       recorder.stop();
//     }
//   }

async function recordSlidesAsVideo() {
  if (!slides || slides.length === 0) {
    alert("No slides to render.");
    return;
  }

  const canvas = canvasRef.current;
  const audioEl = audioRef.current;

  if (!canvas) {
    alert("Canvas not found.");
    return;
  }

  setLoading(true);
  setVideoUrl((old) => {
    if (old) URL.revokeObjectURL(old);
    return null;
  });
  recordedChunksRef.current = [];

  const ctx = canvas.getContext("2d");
  canvas.width = 1280;
  canvas.height = 720;

  // ---- 1) Get TTS audio from backend ----
  const ttsResult = await generateTTSAudio(summary || slides.join(". "));
  let audioStream = null;
  let usingSynth = false;
  let totalDurationSec = null;

  if (ttsResult && ttsResult.type === "blob") {
    // We have real audio; use <audio> from ref
    const audioBlob = ttsResult.blob;
    const audioUrl = URL.createObjectURL(audioBlob);

    if (!audioEl) {
      console.warn("audioRef is null, proceeding with silent video.");
    } else {
      audioEl.src = audioUrl;
      audioEl.crossOrigin = "anonymous";

      // Wait for metadata to know duration
      await new Promise((resolve) => {
        if (!isNaN(audioEl.duration) && audioEl.duration > 0) return resolve();
        const onMeta = () => {
          audioEl.removeEventListener("loadedmetadata", onMeta);
          resolve();
        };
        audioEl.addEventListener("loadedmetadata", onMeta);
      });

      totalDurationSec =
        !isNaN(audioEl.duration) && audioEl.duration > 0
          ? audioEl.duration
          : slides.length * 2;

      // Must be able to capture audio stream from the element
      if (audioEl.captureStream) {
        audioStream = audioEl.captureStream();
      } else if (audioEl.mozCaptureStream) {
        audioStream = audioEl.mozCaptureStream();
      } else {
        console.warn("captureStream not supported on audio element; video will be silent.");
      }
    }
  } else if (ttsResult && ttsResult.type === "synth") {
    usingSynth = true;
    console.warn("Using SpeechSynthesis fallback (audio NOT embedded in video).");
    const textToSpeak = summary || slides.join(". ");
    const wordCount = textToSpeak.split(/\s+/).filter(Boolean).length || 1;
    totalDurationSec = Math.max(2, Math.round(wordCount * 0.13));
    // Start speaking in parallel later
  } else {
    console.warn("No TTS available; producing silent video.");
    totalDurationSec = slides.length * 2;
  }

  // ---- 2) Setup canvas capture + MediaRecorder ----
  // Draw first slide before starting capture so first frame isn't blank
  renderSlide(ctx, slides[0], 1, slides.length);

  const canvasStream = canvas.captureStream(30); // 30fps
  const combinedStream = new MediaStream();

  // Video track
  canvasStream.getVideoTracks().forEach((t) => combinedStream.addTrack(t));
  // Audio track (if any)
  if (audioStream) {
    audioStream.getAudioTracks().forEach((t) => combinedStream.addTrack(t));
  }

  let recorder;
  try {
    recorder = new MediaRecorder(combinedStream, { mimeType: "video/webm" });
  } catch (err) {
    console.warn("MediaRecorder mimeType failed, falling back:", err);
    recorder = new MediaRecorder(combinedStream);
  }

  recordedChunksRef.current = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) {
      recordedChunksRef.current.push(e.data);
    }
  };

  recorder.onstop = () => {
    const blob = new Blob(recordedChunksRef.current, { type: "video/webm" });
    const url = URL.createObjectURL(blob);
    setVideoUrl(url);
    setLoading(false);
  };

  // ---- 3) Start recording + audio + slide animation ----
  recorder.start();

  // Start audio (if any) AFTER recorder starts
  if (audioEl && ttsResult && ttsResult.type === "blob") {
    try {
      audioEl.currentTime = 0;
      await audioEl.play();
    } catch (e) {
      console.warn("Could not auto-play audio:", e);
    }
  } else if (usingSynth) {
    const textToSpeak = summary || slides.join(". ");
    const utter = new SpeechSynthesisUtterance(textToSpeak);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utter);
  }

  // If for some reason totalDurationSec is still null, fallback
  if (!totalDurationSec) {
    totalDurationSec = slides.length * 2;
  }

  const perSlideMs = (totalDurationSec * 1000) / slides.length;

  // Animate slides while recording
  for (let i = 0; i < slides.length; i++) {
    renderSlide(ctx, slides[i], i + 1, slides.length);
    await wait(perSlideMs);
  }

  // Let last frame stay a bit
  await wait(500);

  // Stop everything
  if (audioEl && ttsResult && ttsResult.type === "blob") {
    try {
      audioEl.pause();
      audioEl.currentTime = 0;
    } catch {}
  }
  if (usingSynth) {
    window.speechSynthesis.cancel();
  }

  recorder.stop();
}


  function renderSlide(ctx, text, index, total) {
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 36px Arial";
    wrapText(ctx, text, 80, 140, w - 160, 38);

    ctx.font = "16px Arial";
    ctx.fillStyle = "#94a3b8";
    ctx.fillText(`Slide ${index} / ${total}`, 80, h - 60);
  }

  function wrapText(ctx, text, x, y, maxWidth, lineHeight) {
    const words = text.split(" ");
    let line = "";
    for (let n = 0; n < words.length; n++) {
      const testLine = line + words[n] + " ";
      const metrics = ctx.measureText(testLine);
      const testWidth = metrics.width;
      if (testWidth > maxWidth && n > 0) {
        ctx.fillText(line, x, y);
        line = words[n] + " ";
        y += lineHeight;
      } else {
        line = testLine;
      }
    }
    ctx.fillText(line, x, y);
  }

  function wait(ms) {
    return new Promise((res) => setTimeout(res, ms));
  }

  useEffect(() => {
    return () => {
      setVideoUrl((url) => {
        if (url) URL.revokeObjectURL(url);
        return null;
      });
    };
  }, []);

  return (
    <div className="p-6 max-w-3xl mx-auto">
      <h1 className="text-2xl font-bold mb-4">MobiLearn — Document → Microlearning Video (Prototype)</h1>

      <label className="block mb-2">Upload a PDF or DOCX</label>
      <input type="file" accept=".pdf,.docx,.txt" onChange={handleFile} />

      {fileName && (
        <div className="mt-3">
          Uploaded: <strong>{fileName}</strong>
        </div>
      )}

      <div className="mt-4">
        <button className="px-4 py-2 bg-blue-600 text-white rounded" onClick={() => summarizeText(rawText)} disabled={loading || !rawText}>
          Re-summarize / Refresh
        </button>
        <button className="ml-3 px-4 py-2 bg-green-600 text-white rounded" onClick={recordSlidesAsVideo} disabled={loading || slides.length === 0}>
          Render Video
        </button>
      </div>

      <div className="mt-6">
        <h2 className="font-semibold">Preview</h2>
        <div className="mt-2 bg-gray-100 p-3 rounded" style={{ maxHeight: 200, overflow: "auto" }}>
          <strong>Summary:</strong>
          <p>{summary || (rawText ? rawText.slice(0, 600) + "..." : "No text extracted yet.")}</p>
        </div>

        <div className="mt-3">
          <strong>Slides:</strong>
          <ol className="list-decimal ml-6">
            {slides.map((s, i) => (
              <li key={i} style={{ marginBottom: 6 }}>
                {s}
              </li>
            ))}
          </ol>
        </div>
      </div>

      <div className="mt-6">
        <canvas ref={canvasRef} style={{ width: "100%", border: "1px solid #e2e8f0" }} />
        <audio ref={audioRef} controls style={{ width: "100%", marginTop: 8 }} />
      </div>

      {videoUrl && (
        <div className="mt-4">
          <h3 className="font-semibold">Generated video</h3>
          <video src={videoUrl} controls style={{ width: "100%" }} />
          <a href={videoUrl} download={`${fileName || "mobi"}-microlearning.webm`} className="block mt-2 text-sm text-blue-600">
            Download video
          </a>
        </div>
      )}

      {loading && <div className="mt-3 text-sm text-gray-600">Working... this is a prototype and may take a few seconds.</div>}

      <div className="mt-6 text-xs text-gray-500">
        Notes: This is an early prototype. For production move heavy work server-side, secure keys, and use ffmpeg for reliable rendering.
      </div>
    </div>
  );
}

/* ---------------------- Small helpers ---------------------- */
const $ = (sel) => document.querySelector(sel);
const spokenEl = $("#spoken");
const translatedEl = $("#translated");
const micBtn = $("#mic");
const timerEl = $("#timer");
const hintEl = $("#hint");
const txStatus = $("#txStatus");
const audioEl = $("#audio");

const sourceSel = $("#sourceLang");
const targetSel = $("#targetLang");

const toast = (msg, ms = 2000) => {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), ms);
};
const clampSameLang = () => {
  if (sourceSel.value === targetSel.value) {
    const opts = [...targetSel.options]
      .map((o) => o.value)
      .filter((v) => v !== sourceSel.value);
    targetSel.value = opts[0];
    toast("Source and Target cannot be the same — adjusted.");
  }
};
sourceSel.addEventListener("change", clampSameLang);
targetSel.addEventListener("change", clampSameLang);
$("#swap").addEventListener("click", () => {
  const s = sourceSel.value;
  sourceSel.value = targetSel.value;
  targetSel.value = s;
  clampSameLang();
});

/* ---------------------- Waveform (live) ---------------------- */
const canvas = $("#wave");
const ctx = canvas.getContext("2d");
let analyser, dataArray, audioCtx, micStream, raf;
const resizeCanvas = () => {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = canvas.clientWidth * dpr;
  canvas.height = canvas.clientHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
};
addEventListener("resize", resizeCanvas);
resizeCanvas();

function drawWave() {
  if (!analyser) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    return;
  }
  const W = canvas.clientWidth,
    H = canvas.clientHeight;
  ctx.clearRect(0, 0, W, H);
  analyser.getByteTimeDomainData(dataArray);
  ctx.lineWidth = 2;
  ctx.beginPath();
  const slice = W / dataArray.length;
  for (let i = 0; i < dataArray.length; i++) {
    const x = i * slice;
    const v = (dataArray[i] - 128) / 128;
    const y = H / 2 + v * (H * 0.4);
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  }
  ctx.strokeStyle = "rgba(34,211,238,.95)";
  ctx.stroke();
  raf = requestAnimationFrame(drawWave);
}

/* ---------------------- Timer ---------------------- */
let t0 = 0,
  tickInt = null;
const startTimer = () => {
  t0 = Date.now();
  tickInt = setInterval(() => {
    const s = Math.floor((Date.now() - t0) / 1000);
    const m = String(Math.floor(s / 60)).padStart(2, "0");
    const ss = String(s % 60).padStart(2, "0");
    timerEl.textContent = `${m}:${ss}`;
  }, 250);
};
const stopTimer = () => {
  clearInterval(tickInt);
  tickInt = null;
};

/* ---------------------- Speech Recognition ---------------------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null,
  listening = false;

function startRec() {
  if (!SR) {
    toast("Speech recognition not supported. Use Chrome.");
    return;
  }
  if (listening) return;
  clampSameLang();
  const lang = sourceSel.value;
  rec = new SR();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;

  listening = true;
  micBtn.classList.add("rec");
  hintEl.textContent = "Listening…";
  startTimer();
  navigator.mediaDevices
    .getUserMedia({
      audio: true,
    })
    .then((stream) => {
      micStream = stream;
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const src = audioCtx.createMediaStreamSource(stream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 2048;
      dataArray = new Uint8Array(analyser.fftSize);
      src.connect(analyser);
      drawWave();
    })
    .catch(() => {
      /* ignore */
    });

  let finalText = "";
  let liveText = "";

  rec.onresult = (e) => {
    liveText = "";
    for (let i = 0; i < e.results.length; i++) {
      const t = e.results[i][0].transcript;
      if (e.results[i].isFinal) finalText += t + " ";
      else liveText += t;
    }
    spokenEl.textContent = "You said: " + (finalText || liveText || "—");
  };
  rec.onerror = (e) => {
    toast("Mic error: " + e.error, 3000);
    stopRec(false);
  };
  rec.onend = () => {
    stopRec(true);
    const text = (spokenEl.textContent || "")
      .replace(/^You said:\s*/i, "")
      .trim();
    if (text && text !== "—") {
      translate(text);
    } else toast("Didn’t catch that — try again.");
  };
  rec.start();
}

function stopRec(user = true) {
  if (!listening) return;
  listening = false;
  micBtn.classList.remove("rec");
  hintEl.textContent = user ? "Processing…" : "Stopped";
  stopTimer();
  if (rec) {
    try {
      rec.stop();
    } catch {}
    rec = null;
  }
  if (raf) cancelAnimationFrame(raf);
  raf = null;
  if (analyser) {
    analyser.disconnect();
    analyser = null;
  }
  if (micStream) {
    micStream.getTracks().forEach((t) => t.stop());
    micStream = null;
  }
  if (audioCtx) {
    try {
      audioCtx.close();
    } catch {}
    audioCtx = null;
  }
}
micBtn.addEventListener("mousedown", startRec);
micBtn.addEventListener(
  "touchstart",
  (e) => {
    e.preventDefault();
    startRec();
  },
  {
    passive: false,
  }
);
addEventListener("mouseup", () => stopRec(true));
addEventListener("touchend", () => stopRec(true));

/* ---------------------- Translation ---------------------- */
async function translate(text) {
  const src = sourceSel.value.split("-")[0]; // ha, yo, ig
  const tgt = targetSel.value.split("-")[0];
  txStatus.textContent = "Translating…";
  translatedEl.textContent = "Translation: …";

  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${src}&tl=${tgt}&dt=t&q=${encodeURIComponent(
    text
  )}`;
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error("HTTP " + r.status);
    const data = await r.json();
    const out = data[0].map((sentence) => sentence[0]).join("");
    translatedEl.textContent = "Translation: " + (out || "—");
    txStatus.textContent = "";
    setTTS(out, targetSel.value);
  } catch (err) {
    txStatus.textContent = "";
    translatedEl.textContent = "Translation: —";
    toast("Translation service unavailable. Try again.", 3000);
    console.warn(err);
  }
}

/* ---------------------- TTS (primary: Google TTS URL; fallback: SpeechSynthesis) ---------------------- */
function googleTTSUrl(text, bcp) {
  const tl = bcp;
  return `https://translate.google.com/translate_tts?ie=UTF-8&tl=${encodeURIComponent(
    tl
  )}&client=tw-ob&q=${encodeURIComponent(text)}`;
}

function setTTS(text, bcp) {
  if (!text) {
    audioEl.removeAttribute("src");
    return;
  }
  const url = googleTTSUrl(text, bcp);
  audioEl.src = url;
}

function speakViaSynthesis(text, bcp) {
  const synth = window.speechSynthesis;
  if (!synth) return false;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = bcp;
  u.rate = 1;
  u.pitch = 1;
  synth.cancel();
  synth.speak(u);
  return true;
}

$("#speak").addEventListener("click", () => {
  const text = (translatedEl.textContent || "")
    .replace(/^Translation:\s*/i, "")
    .trim();
  if (!text || text === "—") {
    toast("Nothing to speak yet.");
    return;
  }
  audioEl.currentTime = 0;
  audioEl.play().catch(() => {
    const ok = speakViaSynthesis(text, targetSel.value);
    if (!ok) toast("Autoplay blocked. Press play on the audio.", 3000);
  });
});
$("#downloadAudio").addEventListener("click", async () => {
  const text = (translatedEl.textContent || "")
    .replace(/^Translation:\s*/i, "")
    .trim();
  if (!text || text === "—") {
    toast("No audio to download.");
    return;
  }
  const url = googleTTSUrl(text, targetSel.value);
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    a.download = `tts-${stamp}.mp3`;
    a.click();
    URL.revokeObjectURL(a.href);
  } catch {
    toast("Download blocked by source. Try the audio control menu.", 3000);
  }
});

/* Copy + Clear */
$("#copySpoken").addEventListener("click", () => {
  const text = (spokenEl.textContent || "")
    .replace(/^You said:\s*/i, "")
    .trim();
  if (!text || text === "—") {
    toast("Nothing to copy.");
    return;
  }
  document.execCommand("copy");
  toast("Original copied ✅");
});
$("#copyTranslated").addEventListener("click", () => {
  const text = (translatedEl.textContent || "")
    .replace(/^Translation:\s*/i, "")
    .trim();
  if (!text || text === "—") {
    toast("Nothing to copy.");
    return;
  }
  document.execCommand("copy");
  toast("Translation copied ✅");
});
$("#clear").addEventListener("click", () => {
  spokenEl.textContent = "You said: —";
  translatedEl.textContent = "Translation: —";
  audioEl.removeAttribute("src");
  toast("Cleared.");
});

/* Initial */
toast("Tip: Use Chrome. Allow mic access. Pick different source/target.");

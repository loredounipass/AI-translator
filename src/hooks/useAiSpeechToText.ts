import { useState, useRef, useCallback, useEffect } from "react";
import { useApiKey } from "../contexts/ApiKeyContext";
import { showWarningToast, showErrorToast, showAsrDesktopOnlyNotification } from "../components/AppNotifications";
import { samplesToWavBase64, extractSamples, computeRms, isFatalError, isMobileDevice } from "../utils/aiSttLogic";

const STORAGE_KEY = "aiSttEnabled";

// STREAMING CHUNK TUNING (AI STT).
// The mic is captured CONTINUOUSLY as raw PCM (no MediaRecorder). Every
// CHUNK_SEND_INTERVAL_MS — or earlier when the lightweight VAD detects a
// natural pause — a chunk of strictly NEW audio (no overlap) is carved from the
// rolling buffer and transcribed by the SAME /api/completions ASR endpoint, then
// appended on screen (text is never erased). There is deliberately NO overlap:
// re-sending a tail made the model transcribe the same audio twice, and when the
// two transcriptions differed the text dedup failed and words got duplicated.
const AI_STT_SAMPLE_RATE = 16000;
const CHUNK_SEND_INTERVAL_MS = 2000;   // timer heartbeat: bounds worst-case latency
const MIN_CHUNK_SAMPLES = 1600;        // ~0.1s: below this a chunk is noise, skip it
const VOICE_RMS_THRESHOLD = 0.01;      // captured-sample RMS above this = voice active
const VOICE_END_SILENT_BLOCKS = 4;     // consecutive silent blocks (~1s) closes a chunk
const CAPTURE_BUFFER_SIZE = 4096;      // ScriptProcessor block size (~256ms @16kHz)


// LOG TO CONSOLE IN DEVELOPMENT MODE
const logDev = (...args: any[]) => {
  if (process.env.NODE_ENV === "development") {
    console.log(...args);
  }
};


// LOG ERROR TO CONSOLE IN DEVELOPMENT MODE
const errorDev = (...args: any[]) => {
  if (process.env.NODE_ENV === "development") {
    console.error(...args);
  }
};


// MAIN HOOK FOR AI SPEECH TO TEXT (STREAMING)
export const useAiSpeechToText = (
  onChunk: (text: string) => void,
  sourceLang: string,
  mediaStream: MediaStream | null,
  onStopRequest?: () => void
) => {
  const [isAiStt, setIsAiStt] = useState(() => {
    try { return localStorage.getItem(STORAGE_KEY) === "true"; } catch { return false; }
  });
  const [selectedModel, setSelectedModel] = useState(() => {
    try { return localStorage.getItem("aiSttModel") || "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning"; } catch { return "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning"; }
  });
  const [isRecording, setIsRecording] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { getKey } = useApiKey();
  const onStopRequestRef = useRef(onStopRequest);
  onStopRequestRef.current = onStopRequest;
  // TRACK WHETHER THE CURRENT CHUNK CONTAINS ACTUAL VOICE (vs wind/noise).
  // Set true by handleVoiceActivity when RMS exceeds threshold; reset when a
  // chunk is sent. This keeps wind-only chunks out of the ASR without depending
  // on the external isVoiceActive state (which can lag behind chunk boundaries).
  const hasVoiceInChunkRef = useRef(false);
  // SERIAL QUEUE: CHUNKS MUST LAND IN SPOKEN ORDER, NOT IN FETCH-RESOLUTION ORDER
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  // CONTINUOUS CAPTURE STATE (replaces MediaRecorder)
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const segmentsRef = useRef<Float32Array[]>([]);   // rolling PCM buffer
  const totalSamplesRef = useRef<number>(0);
  const lastSentSampleRef = useRef<number>(0);
  const sendIntervalRef = useRef<number | null>(null);
  const isRecordingRef = useRef<boolean>(false);
  // Lightweight VAD over the captured samples (pause -> close chunk early)
  const voiceActiveRef = useRef<boolean>(false);
  const silentBlocksRef = useRef<number>(0);

  // Latest callbacks/values without rebuilding the capture graph mid-session
  const onChunkRef = useRef(onChunk);
  onChunkRef.current = onChunk;
  const selectedModelRef = useRef(selectedModel);
  selectedModelRef.current = selectedModel;
  const sourceLangRef = useRef(sourceLang);
  sourceLangRef.current = sourceLang;


  // PERSIST AI SPEECH TO TEXT TOGGLE STATE
  const setAiStt = useCallback((value: boolean) => {
    setIsAiStt(value);
    try { localStorage.setItem(STORAGE_KEY, value ? "true" : "false"); } catch { }
  }, []);


  // PERSIST SELECTED AI MODEL
  const handleSetModel = useCallback((model: string) => {
    setSelectedModel(model);
    try { localStorage.setItem("aiSttModel", model); } catch { }
  }, []);


  // TOGGLE AI SPEECH TO TEXT STATE — ASR is desktop-only: block activation on
  // mobile devices and inform the user; disabling is always allowed.
  const toggleAiStt = useCallback(() => {
    if (!isAiStt && isMobileDevice()) {
      showAsrDesktopOnlyNotification();
      return;
    }
    setAiStt(!isAiStt);
  }, [isAiStt, setAiStt]);


  // TRANSCRIBE ONE PCM CHUNK VIA THE EXISTING ASR ENDPOINT AND EMIT THE TEXT
  const sendAudioSamples = useCallback(async (samples: Float32Array) => {
    const model = selectedModelRef.current;
    const provider = model.includes("google") ? "google" : "nvidia";
    const apiKey = getKey(provider);
    logDev("[AI-STT:send] samples:", samples.length, "provider:", provider);

    if (!apiKey) {
      showErrorToast("Error de API Key", `No API key configured for ${provider}`);
      setError(`No API key for ${provider}`);
      return;
    }

    if (samples.length < MIN_CHUNK_SAMPLES) {
      logDev("[AI-STT:send] Skipping tiny chunk (no speech detected)");
      return;
    }

    setIsProcessing(true);
    try {
      const base64 = samplesToWavBase64(samples, AI_STT_SAMPLE_RATE);
      const cleanLang = (sourceLangRef.current || "auto").split("-")[0].toLowerCase();

      const res = await fetch("/api/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          _type: "asr",
          apiKey,
          provider,
          audio: base64,
          language: cleanLang,
          mime: "audio/wav",
          model,
        }),
      });

      logDev("[AI-STT:send] Response status:", res.status);

      const responseText = await res.text();
      let data;
      try {
        data = JSON.parse(responseText);
      } catch {
        errorDev("[AI-STT:send] Invalid JSON:", responseText.substring(0, 300));
        showWarningToast("Error", "Error al procesar respuesta del servidor");
        return;
      }

      if (data.text && data.text.trim()) {
        logDev("[AI-STT:send] Transcription:", data.text.substring(0, 100));
        setError(null);
        const chunk = data.text.trim();
        onChunkRef.current(chunk);
      } else {
        let errorMsg = "";
        if (data.error) {
          errorMsg = typeof data.error === 'object' ? data.error.message || JSON.stringify(data.error) : data.error;
        } else if (data.detail) {
          errorMsg = typeof data.detail === 'object' ? JSON.stringify(data.detail) : data.detail;
        } else if (data.message) {
          errorMsg = data.message;
        }

        if (errorMsg && isFatalError(errorMsg)) {
          showErrorToast("Error", errorMsg);
          setError(errorMsg);
        }
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      errorDev("[AI-STT:send] Error:", errorMessage);

      if (errorMessage.includes("Unable to decode audio data")) {
        return;
      }

      if (isFatalError(errorMessage)) {
        showErrorToast("Error", errorMessage);
        setError(errorMessage);
      } else {
        showWarningToast("Aviso", "Fallo temporal de conexión con IA");
      }
    } finally {
      setIsProcessing(false);
    }
  }, [getKey]);


  // CHAIN A CHUNK ONTO THE SERIAL QUEUE (spoken order preserved)
  const enqueueSend = useCallback((samples: Float32Array) => {
    queueRef.current = queueRef.current
      .then(() => sendAudioSamples(samples))
      .catch(() => { });
  }, [sendAudioSamples]);


  // CARVE THE NEXT CHUNK (strictly new audio, no overlap) AND ENQUEUE IT.
  // minNewSamples guards against sending noise / tiny fragments.
  const sendChunkIfAny = useCallback((minNewSamples: number) => {
    const newSamples = totalSamplesRef.current - lastSentSampleRef.current;
    if (newSamples < minNewSamples) return;

    // GATE: drop chunks with no detected voice (wind/noise) so the ASR doesn't
    // hallucinate text out of silence. The rolling buffer is reset as well so
    // wind does not accumulate into the next chunk.
    if (!hasVoiceInChunkRef.current) {
      segmentsRef.current = [];
      totalSamplesRef.current = 0;
      lastSentSampleRef.current = 0;
      return;
    }

    const chunkStart = lastSentSampleRef.current;
    const samples = extractSamples(segmentsRef.current, chunkStart, totalSamplesRef.current);

    enqueueSend(samples);

    // Everything up to totalSamples has now been handed to the queue. Reset the
    // rolling buffer so it does not grow unbounded (there is no time limit).
    segmentsRef.current = [];
    totalSamplesRef.current = 0;
    lastSentSampleRef.current = 0;
  }, [enqueueSend]);

  const sendChunkIfAnyRef = useRef(sendChunkIfAny);
  sendChunkIfAnyRef.current = sendChunkIfAny;


  // LIGHTWEIGHT VAD OVER CAPTURED SAMPLES: a natural pause closes the chunk
  // early (cleaner boundary). Best-effort — the timer heartbeat is the fallback.
  const handleVoiceActivity = useCallback((block: Float32Array) => {
    const rms = computeRms(block);
    if (rms > VOICE_RMS_THRESHOLD) {
      voiceActiveRef.current = true;
      hasVoiceInChunkRef.current = true;
      silentBlocksRef.current = 0;
    } else if (voiceActiveRef.current) {
      silentBlocksRef.current += 1;
      if (silentBlocksRef.current >= VOICE_END_SILENT_BLOCKS) {
        voiceActiveRef.current = false;
        silentBlocksRef.current = 0;
        sendChunkIfAnyRef.current(MIN_CHUNK_SAMPLES);
      }
    }
  }, []);

  const handleVoiceActivityRef = useRef(handleVoiceActivity);
  handleVoiceActivityRef.current = handleVoiceActivity;


  // TEAR DOWN THE CAPTURE GRAPH AND THE TIMER HEARTBEAT
  const stopAudioCapture = useCallback(() => {
    if (sendIntervalRef.current) {
      window.clearInterval(sendIntervalRef.current);
      sendIntervalRef.current = null;
    }
    if (processorRef.current) {
      try { processorRef.current.onaudioprocess = null; } catch { }
      try { processorRef.current.disconnect(); } catch { }
      processorRef.current = null;
    }
    if (sourceNodeRef.current) {
      try { sourceNodeRef.current.disconnect(); } catch { }
      sourceNodeRef.current = null;
    }
    if (silentGainRef.current) {
      try { silentGainRef.current.disconnect(); } catch { }
      silentGainRef.current = null;
    }
    if (audioContextRef.current) {
      try { audioContextRef.current.close(); } catch { }
      audioContextRef.current = null;
    }
  }, []);


  // STOP RECORDING: flush the tail, tear down capture, await the queue
  const stopRecording = useCallback(async () => {
    const wasActive = isRecordingRef.current;
    isRecordingRef.current = false;

    // FLUSH: send any speech captured since the last chunk before stopping
    if (wasActive) {
      sendChunkIfAnyRef.current(MIN_CHUNK_SAMPLES);
    }

    stopAudioCapture();
    setIsRecording(false);

    // LET QUEUED TRANSCRIPTIONS FLUSH SO LATE WORDS ARE NOT SILENTLY DROPPED
    await queueRef.current.catch(() => { });
    if (wasActive && onStopRequestRef.current) onStopRequestRef.current();
  }, [stopAudioCapture]);


  // START CONTINUOUS CAPTURE FROM THE PROVIDED MEDIA STREAM
  const startRecording = useCallback((streamOverride?: MediaStream) => {
    const stream = streamOverride || mediaStream;
    if (!stream) {
      setError("No media stream available");
      return;
    }
    setError(null);

    // Reset the rolling buffer and chunk cursors
    segmentsRef.current = [];
    totalSamplesRef.current = 0;
    lastSentSampleRef.current = 0;
    voiceActiveRef.current = false;
    silentBlocksRef.current = 0;

    const AudioCtx = (window.AudioContext || (window as any).webkitAudioContext) as any;
    const audioContext = new AudioCtx({ sampleRate: AI_STT_SAMPLE_RATE });
    audioContextRef.current = audioContext;
    if (audioContext.state === "suspended") {
      audioContext.resume().catch(() => { });
    }

    const source = audioContext.createMediaStreamSource(stream);
    sourceNodeRef.current = source;

    const processor = audioContext.createScriptProcessor(CAPTURE_BUFFER_SIZE, 1, 1);
    processorRef.current = processor;

    // Mute the graph: the ScriptProcessor must reach the destination to run,
    // but we never want the mic played back (feedback).
    const silentGain = audioContext.createGain();
    silentGain.gain.value = 0;
    silentGainRef.current = silentGain;

    processor.onaudioprocess = (event: AudioProcessingEvent) => {
      const inputData = event.inputBuffer.getChannelData(0);
      const copy = new Float32Array(inputData);
      segmentsRef.current.push(copy);
      totalSamplesRef.current += copy.length;
      handleVoiceActivityRef.current(copy);
    };

    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(audioContext.destination);

    isRecordingRef.current = true;
    setIsRecording(true);

    // Timer heartbeat: guarantees bounded latency even without a VAD pause
    sendIntervalRef.current = window.setInterval(() => {
      if (!isRecordingRef.current) return;
      sendChunkIfAnyRef.current(MIN_CHUNK_SAMPLES);
    }, CHUNK_SEND_INTERVAL_MS);

    logDev("[AI-STT:start] Streaming capture started, sampleRate:", AI_STT_SAMPLE_RATE);
  }, [mediaStream]);


  useEffect(() => {
    if (!isAiStt && isRecording) {
      stopRecording();
    }
  }, [isAiStt, isRecording, stopRecording]);


  // Cleanup on unmount uses the latest stopRecording without re-running on every
  // render (stopRecording identity can change as its deps change).
  const stopRecordingRef = useRef(stopRecording);
  stopRecordingRef.current = stopRecording;
  useEffect(() => () => {
    stopRecordingRef.current();
  }, []);

  return {
    isAiStt, setAiStt, toggleAiStt,
    isRecording, isProcessing,
    error, startRecording, stopRecording,
    selectedModel, setSelectedModel: handleSetModel,
  };
};
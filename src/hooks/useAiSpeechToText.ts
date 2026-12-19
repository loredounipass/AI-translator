import { useState, useRef, useCallback, useEffect } from "react";
import { useApiKey } from "../contexts/ApiKeyContext";
import { showInfoToast, showWarningToast, showErrorToast, showAsrDesktopOnlyNotification } from "../components/AppNotifications";
import { blobToWavBase64, isFatalError, isMobileDevice } from "../utils/aiSttLogic";

const STORAGE_KEY = "aiSttEnabled";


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


// MAIN HOOK FOR AI SPEECH TO TEXT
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

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const { getKey } = useApiKey();
  const maxDurationTimeoutRef = useRef<number | null>(null);
  const onStopRequestRef = useRef(onStopRequest);
  onStopRequestRef.current = onStopRequest;
  // SERIAL QUEUE: CHUNKS MUST LAND IN SPOKEN ORDER, NOT IN FETCH-RESOLUTION ORDER
  const queueRef = useRef<Promise<void>>(Promise.resolve());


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


  // STOP RECORDING AUDIO AND TRIGGER STOP CALLBACK (AFTER PENDING TRANSCRIPTIONS SETTLE)
  const stopRecording = useCallback(async () => {
    if (maxDurationTimeoutRef.current) {
      window.clearTimeout(maxDurationTimeoutRef.current);
      maxDurationTimeoutRef.current = null;
    }

    const recorder = mediaRecorderRef.current;
    const wasActive = recorder && recorder.state !== "inactive";
    if (wasActive) {
      try { recorder.stop(); } catch { }
    }

    mediaRecorderRef.current = null;
    setIsRecording(false);
    // LET QUEUED TRANSCRIPTIONS FLUSH SO LATE WORDS ARE NOT SILENTLY DROPPED
    await queueRef.current.catch(() => { });
    if (wasActive && onStopRequestRef.current) onStopRequestRef.current();
  }, []);


  // CONVERT AUDIO BLOB SEND TO API FOR TRANSCRIPTION AND PROCESS RESPONSE
  const sendAudioChunk = useCallback(async (blob: Blob) => {
    const provider = selectedModel.includes("google") ? "google" : "nvidia";
    const apiKey = getKey(provider);
    logDev("[AI-STT:send] blob size:", blob.size, "mime:", blob.type, "provider:", provider);

    if (!apiKey) {
      showErrorToast("Error de API Key", `No API key configured for ${provider}`);
      setError(`No API key for ${provider}`);
      return;
    }

    if (blob.size < 1000) {
      logDev("[AI-STT:send] Skipping tiny blob (no speech detected)");
      return;
    }

    setIsProcessing(true);
    try {
      const base64 = await blobToWavBase64(blob);
      const cleanLang = (sourceLang || "auto").split("-")[0].toLowerCase();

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
          model: selectedModel,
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
        onChunk(chunk);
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
  }, [getKey, onChunk, selectedModel, sourceLang]);


  // START RECORDING USING THE PROVIDED MEDIA STREAM
  const startRecording = useCallback((streamOverride?: MediaStream) => {
    const stream = streamOverride || mediaStream;
    if (!stream) {
      setError("No media stream available");
      return;
    }
    setError(null);

    let mimeType = "audio/webm;codecs=opus";
    if (!MediaRecorder.isTypeSupported(mimeType)) mimeType = "audio/webm";
    if (!MediaRecorder.isTypeSupported(mimeType)) mimeType = "audio/mp4";
    if (!MediaRecorder.isTypeSupported(mimeType)) mimeType = "";

    const recorderOptions: MediaRecorderOptions = {};
    if (mimeType) recorderOptions.mimeType = mimeType;

    const recorder = new MediaRecorder(stream, recorderOptions);
    mediaRecorderRef.current = recorder;

    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        // Chain sequentially: a fast-resolving chunk must never overtake a slower one
        queueRef.current = queueRef.current
          .then(() => sendAudioChunk(event.data))
          .catch(() => { });
      }
    };

    recorder.onerror = () => {
      showErrorToast("Error", "Error en la grabación");
      stopRecording();
    };

    recorder.start();
    setIsRecording(true);

    maxDurationTimeoutRef.current = window.setTimeout(() => {
      showWarningToast("Límite de tiempo", "Tiempo máximo de grabación (60s) alcanzado.");
      stopRecording();
    }, 60000);

    logDev("[AI-STT:start] Recording started (continuous, send on stop), mime:", mimeType || "default");
  }, [mediaStream, sendAudioChunk, stopRecording]);


  useEffect(() => {
    if (!isAiStt && isRecording) {
      stopRecording();
    }
  }, [isAiStt, isRecording, stopRecording]);


  useEffect(() => () => {
    stopRecording();
  }, [stopRecording]);

  return {
    isAiStt, setAiStt, toggleAiStt,
    isRecording, isProcessing,
    error, startRecording, stopRecording,
    selectedModel, setSelectedModel: handleSetModel,
  };
};

// PURE / I-O HELPERS FOR THE AI SPEECH-TO-TEXT (ASR) PIPELINE.
// Extracted from useAiSpeechToText so they can be unit-tested in isolation
// (no React / context imports). The hook consumes these.

// INITIALIZE OFFLINE AUDIO CONTEXT FOR DECODING
export const getOfflineAudioContext = (): any => {
  const OfflineAudioCtx = (window as any).OfflineAudioContext || (window as any).webkitOfflineAudioContext;
  if (OfflineAudioCtx) {
    return new OfflineAudioCtx(1, 1, 16000);
  }
  const AudioCtx = (window.AudioContext || (window as any).webkitAudioContext) as any;
  return new AudioCtx({ sampleRate: 16000 });
};

let sharedAudioContext: AudioContext | null = null;

// CONVERT AUDIO BLOB TO MONO WAV BASE64 STRING
export const blobToWavBase64 = async (blob: Blob): Promise<string> => {
  if (!sharedAudioContext) {
    sharedAudioContext = getOfflineAudioContext();
  }
  const audioContext = sharedAudioContext!;
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);

    const numChannels = audioBuffer.numberOfChannels;
    const sampleRate = audioBuffer.sampleRate;
    const monoLength = audioBuffer.length;
    const monoData = new Float32Array(monoLength);

    if (numChannels === 1) {
      monoData.set(audioBuffer.getChannelData(0));
    } else {
      for (let ch = 0; ch < numChannels; ch++) {
        const channelData = audioBuffer.getChannelData(ch);
        for (let i = 0; i < monoLength; i++) {
          monoData[i] += channelData[i] / numChannels;
        }
      }
    }

    return samplesToWavBase64(monoData, sampleRate);
  } catch (err) {
    sharedAudioContext = null;
    throw err;
  }
};

// ENCODE MONO FLOAT32 PCM SAMPLES AS 16-BIT WAV, RETURNED AS BASE64.
// PURE (no AudioContext / network). Shared by blob decoding above and by the
// streaming chunk pipeline, which already holds raw PCM samples.
export const samplesToWavBase64 = (monoData: Float32Array, sampleRate: number): string => {
  const monoLength = monoData.length;
  const dataLength = monoLength * 2;
  const bufferLength = 44 + dataLength;
  const wavBuffer = new ArrayBuffer(bufferLength);
  const view = new DataView(wavBuffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, dataLength, true);

  let offset = 44;
  for (let i = 0; i < monoLength; i++) {
    const sample = Math.max(-1, Math.min(1, monoData[i]));
    const int16 = sample < 0 ? sample * 0x8000 : sample * 0x7FFF;
    view.setInt16(offset, int16, true);
    offset += 2;
  }

  const bytes = new Uint8Array(wavBuffer);
  const chunkSize = 8192;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    parts.push(String.fromCharCode.apply(null, Array.from(chunk)));
  }
  return btoa(parts.join(""));
};

// EXTRACT SAMPLES IN [start, end) FROM A LIST OF CONSECUTIVE PCM SEGMENTS.
// Segments are the non-overlapping buffers produced by the capture node. Used
// to carve a chunk window (including its overlap tail) out of the rolling
// capture buffer without copying the whole session.
export const extractSamples = (
  segments: Float32Array[],
  start: number,
  end: number
): Float32Array => {
  let total = 0;
  for (const seg of segments) total += seg.length;
  const clampedEnd = Math.max(start, Math.min(end, total));
  const result = new Float32Array(Math.max(0, clampedEnd - start));
  let writePos = 0;
  let pos = 0;
  for (const seg of segments) {
    const segStart = pos;
    const segEnd = pos + seg.length;
    pos = segEnd;
    if (segEnd <= start) continue;
    if (segStart >= clampedEnd) break;
    const copyStart = Math.max(start, segStart) - segStart;
    const copyEnd = Math.min(clampedEnd, segEnd) - segStart;
    result.set(seg.subarray(copyStart, copyEnd), writePos);
    writePos += copyEnd - copyStart;
  }
  return result;
};

// ROOT-MEAN-SQUARE OF A PCM BUFFER. Drives the lightweight voice-activity
// check that decides when a pause is long enough to close a chunk early.
export const computeRms = (samples: Float32Array): number => {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i] * samples[i];
  }
  return Math.sqrt(sum / samples.length);
};

// CHECK IF ERROR MESSAGE IS FATAL
export const isFatalError = (errorMsg: string): boolean => {
  const fatalPatterns = [
    "API key", "api key", "401", "403", "Unauthorized", "Forbidden",
    "key requerida",
  ];
  return fatalPatterns.some(p => errorMsg.includes(p));
};

// DETECT MOBILE DEVICES (PHONES/TABLETS): AI transcription (ASR) is desktop-only.
// Covers Android phones/tablets, iPhone/iPod, Windows Phone and iPad (including
// iPadOS 13+, which reports as a Mac with multi-touch). Touch-screen Windows
// laptops are NOT matched (their UA has no "Mac"/mobile tokens), so they stay allowed.
export const isMobileDevice = (): boolean => {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (/Android|iPhone|iPod|Windows Phone|IEMobile|Opera Mini/i.test(ua)) return true;
  if (/iPad/i.test(ua)) return true;
  if (/Mac/.test(ua) && navigator.maxTouchPoints > 1) return true;
  return false;
};
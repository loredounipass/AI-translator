import { samplesToWavBase64, extractSamples, computeRms } from "../aiSttLogic";

// ---------------------------------------------------------------------------
// AI STT STREAMING — pure helpers that back the chunked capture pipeline:
//  - samplesToWavBase64: encode raw PCM samples to a WAV (base64) for the ASR
//  - extractSamples:     carve a chunk window (with overlap) out of segments
//  - computeRms:         drive the lightweight voice-activity pause detection
// These mirror the logic in useAiSpeechToText without React / audio hardware.
// ---------------------------------------------------------------------------

const decodeBase64 = (b64: string): Uint8Array => {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
};

// ---------------------------------------------------------------------------
describe("samplesToWavBase64: WAV container", () => {
  it("writes a valid RIFF/WAVE/fmt/data header", () => {
    const samples = new Float32Array([0, 0.5, -0.5, 1, -1]);
    const bytes = decodeBase64(samplesToWavBase64(samples, 16000));
    const tag = (o: number) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
    expect(tag(0)).toBe("RIFF");
    expect(tag(8)).toBe("WAVE");
    expect(tag(12)).toBe("fmt ");
    expect(tag(36)).toBe("data");
  });

  it("sizes the buffer as a 44-byte header plus 16-bit samples", () => {
    const samples = new Float32Array(100);
    const bytes = decodeBase64(samplesToWavBase64(samples, 16000));
    expect(bytes.length).toBe(44 + 100 * 2);
  });

  it("records PCM format, mono, sample rate and bit depth in the fmt chunk", () => {
    const bytes = decodeBase64(samplesToWavBase64(new Float32Array([0.1]), 16000));
    const view = new DataView(bytes.buffer);
    expect(view.getUint16(20, true)).toBe(1);   // audio format = PCM
    expect(view.getUint16(22, true)).toBe(1);   // 1 channel (mono)
    expect(view.getUint32(24, true)).toBe(16000); // sample rate
    expect(view.getUint16(34, true)).toBe(16);  // 16-bit
  });

  it("encodes samples as 16-bit little-endian PCM", () => {
    const bytes = decodeBase64(samplesToWavBase64(new Float32Array([1, -1]), 16000));
    const view = new DataView(bytes.buffer);
    expect(view.getInt16(44, true)).toBe(32767);  // +1.0 -> 0x7FFF
    expect(view.getInt16(46, true)).toBe(-32768); // -1.0 -> -0x8000
  });

  it("clamps out-of-range samples before encoding", () => {
    const bytes = decodeBase64(samplesToWavBase64(new Float32Array([2, -2]), 16000));
    const view = new DataView(bytes.buffer);
    expect(view.getInt16(44, true)).toBe(32767);
    expect(view.getInt16(46, true)).toBe(-32768);
  });

  it("round-trips: decoded data length matches the sample count", () => {
    const n = 257;
    const bytes = decodeBase64(samplesToWavBase64(new Float32Array(n), 16000));
    const view = new DataView(bytes.buffer);
    expect(view.getUint32(40, true)).toBe(n * 2); // data chunk size
    expect(bytes.length).toBe(44 + view.getUint32(40, true));
  });
});

// ---------------------------------------------------------------------------
describe("extractSamples: chunk window carving", () => {
  it("extracts a range that spans multiple segments", () => {
    const seg1 = new Float32Array([1, 2, 3, 4]);
    const seg2 = new Float32Array([5, 6, 7, 8]);
    const seg3 = new Float32Array([9, 10, 11, 12]);
    const result = extractSamples([seg1, seg2, seg3], 2, 10);
    expect(Array.from(result)).toEqual([3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("extracts from the middle of a single segment", () => {
    const seg = new Float32Array([1, 2, 3, 4, 5]);
    expect(Array.from(extractSamples([seg], 1, 4))).toEqual([2, 3, 4]);
  });

  it("clamps the end to the total available samples", () => {
    const seg = new Float32Array([1, 2, 3]);
    expect(Array.from(extractSamples([seg], 0, 100))).toEqual([1, 2, 3]);
  });

  it("returns empty when start equals end", () => {
    const seg = new Float32Array([1, 2, 3]);
    expect(extractSamples([seg], 2, 2).length).toBe(0);
  });

  it("returns empty when start is beyond the total", () => {
    const seg = new Float32Array([1, 2, 3]);
    expect(extractSamples([seg], 10, 20).length).toBe(0);
  });

  it("isolates the overlap tail (last N samples)", () => {
    const seg = new Float32Array([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(Array.from(extractSamples([seg], 8 - 3, 8))).toEqual([6, 7, 8]);
  });
});

// ---------------------------------------------------------------------------
describe("chunk window sequencing (no overlap -> no duplication)", () => {
  it("consecutive windows are disjoint: every sample is covered exactly once", () => {
    // 100 samples built in 10-sample segments; value at index i is i.
    const segments: Float32Array[] = [];
    for (let i = 0; i < 100; i += 10) {
      const seg = new Float32Array(10);
      for (let j = 0; j < 10; j++) seg[j] = i + j;
      segments.push(seg);
    }

    // Current hook behavior: chunkStart = lastSent (NO overlap), buffer resets.
    let lastSent = 0;
    const chunks: number[][] = [];
    for (let end = 20; end <= 100; end += 20) {
      const chunkStart = lastSent; // no overlap: start exactly where we left off
      chunks.push(Array.from(extractSamples(segments, chunkStart, end)));
      lastSent = end;
    }

    // First window: [0, 20)
    expect(chunks[0]).toEqual(Array.from({ length: 20 }, (_, i) => i));
    // Second window starts exactly where the first ended -> [20, 40), no re-send
    expect(chunks[1][0]).toBe(20);

    // No sample appears in more than one chunk (this is what prevented the
    // duplicated-text bug: the old overlap re-sent audio and the model
    // transcribed the same region twice).
    const counts = new Map<number, number>();
    chunks.forEach((c) => c.forEach((v) => counts.set(v, (counts.get(v) || 0) + 1)));
    const duplicated = Array.from(counts.entries()).filter(([, n]) => n > 1);
    expect(duplicated).toEqual([]);

    // Union still covers every sample exactly once (no gaps)
    for (let i = 0; i < 100; i++) expect(counts.get(i)).toBe(1);
  });
});

// ---------------------------------------------------------------------------
describe("computeRms: voice-activity signal", () => {
  it("returns 0 for silence and for an empty buffer", () => {
    expect(computeRms(new Float32Array([0, 0, 0, 0]))).toBe(0);
    expect(computeRms(new Float32Array([]))).toBe(0);
  });

  it("computes the RMS of a known signal", () => {
    // [1, -1] -> sqrt((1+1)/2) = 1
    expect(computeRms(new Float32Array([1, -1]))).toBeCloseTo(1, 5);
    // constant 0.5 -> 0.5
    expect(computeRms(new Float32Array([0.5, 0.5, 0.5, 0.5]))).toBeCloseTo(0.5, 5);
  });

  it("separates voice from silence around the detection threshold", () => {
    const voice = new Float32Array(100).fill(0.2);
    const silence = new Float32Array(100).fill(0.001);
    const THRESHOLD = 0.01; // VOICE_RMS_THRESHOLD in the hook
    expect(computeRms(voice)).toBeGreaterThan(THRESHOLD);
    expect(computeRms(silence)).toBeLessThan(THRESHOLD);
    expect(computeRms(voice)).toBeGreaterThan(computeRms(silence));
  });
});
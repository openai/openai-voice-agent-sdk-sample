import { useCallback, useEffect, useRef, useState } from "react";
import { WavPacker, WavRecorder, WavStreamPlayer } from "wavtools";

import { floatTo16BitPCM, normalizeArray } from "@/lib/utils";

const pcmSampleRate = 24_000;
const maxRecordingSeconds = 180;

function createRecorder() {
  // Older Firefox versions require the browser's default rate for microphone
  // input. Omitting sampleRate in wavtools would force 44.1 kHz.
  const probe = new AudioContext();
  const { sampleRate } = probe;
  void probe.close();
  return new WavRecorder({ sampleRate });
}

async function encodeRecording(
  mono: Float32Array,
  captureRate: number,
  playback: AudioContext
) {
  const pcm = new Int16Array(floatTo16BitPCM(mono));
  if (captureRate === pcmSampleRate) return pcm;

  // decodeAudioData resamples to the playback context's 24 kHz with
  // anti-aliasing. Only the raw mono PCM goes over the WebSocket.
  const { blob, url } = new WavPacker().pack(captureRate, {
    bitsPerSample: 16,
    channels: [mono],
    data: pcm,
  });
  URL.revokeObjectURL(url);
  const wav = await blob.arrayBuffer();
  // wavtools 0.1.5 hard-codes the RIFF size regardless of recording length.
  new DataView(wav).setUint32(4, wav.byteLength - 8, true);
  const audio = await playback.decodeAudioData(wav);
  return new Int16Array(floatTo16BitPCM(audio.getChannelData(0)));
}

// Release tracks even if worklet initialization failed. WavRecorder.end()
// would also export a redundant WAV and create a blob URL.
function releaseRecorder(recorder: WavRecorder) {
  const stream: MediaStream | null = recorder.stream;
  for (const track of stream?.getTracks() ?? []) track.stop();
  const context: AudioContext | undefined = recorder.source?.context;
  if (context && context.state !== "closed") void context.close();
}

async function readRecording(recorder: WavRecorder) {
  try {
    await recorder.pause();
    // Include the last worklet chunk and release the mic before resampling.
    const { meanValues } = await recorder.read();
    return meanValues;
  } finally {
    releaseRecorder(recorder);
  }
}

export function useAudio() {
  const wavRecorder = useRef<WavRecorder | null>(null);
  const wavPlayer = useRef<WavStreamPlayer | null>(null);
  const frame = useRef<number | null>(null);
  const [frequencies, setFrequencies] = useState<number[]>([]);
  const [playbackFrequencies, setPlaybackFrequencies] = useState<number[]>([]);
  const [status, setStatus] = useState<"idle" | "pending" | "recording">(
    "idle"
  );
  const [error, setError] = useState<string | null>(null);

  const stopPlaying = useCallback(async () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    setPlaybackFrequencies([]);
    const player = wavPlayer.current;
    wavPlayer.current = null;
    await player?.context?.close();
  }, []);

  const disconnect = useCallback(() => {
    if (wavRecorder.current) releaseRecorder(wavRecorder.current);
    wavRecorder.current = null;
    setStatus("idle");
    void stopPlaying();
  }, [stopPlaying]);

  useEffect(() => disconnect, [disconnect]);

  useEffect(() => {
    if (status !== "recording") return;
    const timeout = window.setTimeout(() => {
      disconnect();
      setError(
        "Recording stopped. Please keep recordings under three minutes."
      );
    }, maxRecordingSeconds * 1000);
    return () => window.clearTimeout(timeout);
  }, [status, disconnect]);

  const playAudio = useCallback((audio: Int16Array<ArrayBuffer>) => {
    const player = wavPlayer.current;
    if (!player || wavRecorder.current) return;
    player.add16BitPCM(audio);

    // Maintain a single animation loop across all chunks of this response.
    function draw() {
      if (!player?.stream) {
        frame.current = null;
        setPlaybackFrequencies([]);
        return;
      }
      const values = player.getFrequencies("voice").values;
      setPlaybackFrequencies(normalizeArray(values, 5));
      frame.current = requestAnimationFrame(draw);
    }
    if (frame.current === null) draw();
  }, []);

  async function startRecording() {
    if (wavRecorder.current) return;
    setError(null);
    setStatus("pending");
    setFrequencies([]);
    void stopPlaying();
    let recorder: WavRecorder | null = null;
    try {
      recorder = createRecorder();
      wavRecorder.current = recorder;
      const player = new WavStreamPlayer({ sampleRate: pcmSampleRate });
      wavPlayer.current = player;
      await player.connect();
      if (wavRecorder.current !== recorder) return;
      await recorder.begin();
      // Permission may have been granted after a reset or disconnect.
      if (wavRecorder.current !== recorder) {
        releaseRecorder(recorder);
        return;
      }
      await recorder.record(() => {
        if (!recorder || wavRecorder.current !== recorder) return;
        const values = recorder.getFrequencies("voice").values;
        setFrequencies(normalizeArray(values, 30));
      });
      if (wavRecorder.current === recorder) setStatus("recording");
    } catch {
      if (recorder && wavRecorder.current !== recorder) {
        releaseRecorder(recorder);
        return;
      }
      disconnect();
      setError(
        "Could not start recording. Check microphone access or type a message."
      );
    }
  }

  async function stopRecording() {
    const recorder = wavRecorder.current;
    if (!recorder || status !== "recording") return;
    setStatus("pending");
    let pcm: Int16Array<ArrayBuffer> | undefined;
    try {
      const mono = await readRecording(recorder);
      if (wavRecorder.current !== recorder) return;
      const capture: AudioContext = recorder.source.context;
      if (mono.length > capture.sampleRate * maxRecordingSeconds) {
        setError("Please keep recordings under three minutes.");
        return;
      }
      if (!mono.length) {
        setError("No audio recorded. Try again.");
        return;
      }
      const playback: AudioContext | undefined = wavPlayer.current?.context;
      if (playback?.sampleRate !== pcmSampleRate) {
        throw new Error("Expected 24 kHz playback");
      }
      pcm = await encodeRecording(mono, capture.sampleRate, playback);
      if (wavRecorder.current === recorder) return pcm;
    } catch {
      if (wavRecorder.current === recorder) {
        setError("Could not read the recording. Try again.");
      }
    } finally {
      if (wavRecorder.current === recorder) {
        wavRecorder.current = null;
        if (!pcm) void stopPlaying();
        setStatus("idle");
      }
    }
  }

  return {
    status,
    error,
    disconnect,
    playAudio,
    startRecording,
    stopRecording,
    stopPlaying,
    frequencies,
    playbackFrequencies,
  };
}

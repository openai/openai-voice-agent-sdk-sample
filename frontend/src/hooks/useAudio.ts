import { useCallback, useEffect, useRef, useState } from "react";
import { WavRecorder, WavStreamPlayer } from "wavtools";

import { floatTo16BitPCM, normalizeArray } from "@/lib/utils";

const sampleRate = 24000;

// WavRecorder.end() also encodes a WAV file and creates a blob URL. We only
// need PCM, and must release tracks even if worklet initialization failed.
function releaseRecorder(recorder: WavRecorder) {
  const stream: MediaStream | null = recorder.stream;
  for (const track of stream?.getTracks() ?? []) track.stop();
  const context: AudioContext | undefined = recorder.source?.context;
  if (context && context.state !== "closed") void context.close();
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
    }, 180_000);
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
    const recorder = new WavRecorder({ sampleRate });
    const player = new WavStreamPlayer({ sampleRate });
    wavRecorder.current = recorder;
    wavPlayer.current = player;

    try {
      await player.connect();
      if (wavRecorder.current !== recorder) return;
      await recorder.begin();
      // Permission may have been granted after a reset or disconnect.
      if (wavRecorder.current !== recorder) {
        releaseRecorder(recorder);
        return;
      }
      await recorder.record(() => {
        if (wavRecorder.current !== recorder) return;
        const values = recorder.getFrequencies("voice").values;
        setFrequencies(normalizeArray(values, 30));
      });
      if (wavRecorder.current === recorder) setStatus("recording");
    } catch {
      if (wavRecorder.current !== recorder) {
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
    try {
      await recorder.pause();
      // Read the worklet's complete mono recording, including its last chunk.
      const { meanValues } = await recorder.read();
      if (wavRecorder.current !== recorder) return;
      if (meanValues.length > sampleRate * 180) {
        setError("Please keep recordings under three minutes.");
        return;
      }
      if (!meanValues.length) {
        setError("No audio recorded. Try again.");
        return;
      }
      return new Int16Array(floatTo16BitPCM(meanValues));
    } catch {
      setError("Could not read the recording. Try again.");
    } finally {
      if (wavRecorder.current === recorder) {
        releaseRecorder(recorder);
        wavRecorder.current = null;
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

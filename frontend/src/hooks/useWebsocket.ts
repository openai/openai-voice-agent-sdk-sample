import { useEffect, useRef, useState } from "react";

import type { Message } from "@/lib/types";
import { arrayBufferToBase64, base64ToArrayBuffer } from "@/lib/utils";

function readHistory(inputs: unknown): Message[] {
  if (
    !Array.isArray(inputs) ||
    inputs.some((item) => !item || typeof item !== "object")
  ) {
    throw new Error("Invalid conversation history");
  }
  return inputs;
}

export function useWebsocket({
  url = process.env.NEXT_PUBLIC_WEBSOCKET_ENDPOINT ?? "ws://localhost:8000/ws",
  onNewAudio,
  onAudioDone,
  onDisconnect,
}: {
  url?: string;
  onNewAudio?: (audio: Int16Array<ArrayBuffer>) => void;
  onDisconnect?: () => void;
  onAudioDone?: () => void;
} = {}) {
  const [isReady, setIsReady] = useState(false);
  const [history, setHistory] = useState<Message[]>([]);
  const [agentName, setAgentName] = useState<string | null>(null);
  const websocket = useRef<WebSocket | null>(null);
  const [pendingTurn, setPendingTurn] = useState<"text" | "audio" | null>(null);
  const isLoading = pendingTurn !== null;
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ws = new WebSocket(url);
    websocket.current = ws;
    ws.onopen = () => setIsReady(true);
    ws.onclose = () => {
      setIsReady(false);
      setPendingTurn(null);
      setError("Connection closed. Start a new conversation to reconnect.");
      onDisconnect?.();
    };
    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (typeof data?.type !== "string") throw new Error("Invalid event");
        if (data.type === "history.updated") {
          setHistory(readHistory(data.inputs));
          setAgentName(
            typeof data.agent_name === "string" ? data.agent_name : null
          );
          // Voice turns can still be streaming speech after the text is done.
          if (data.reason === "response.done") {
            setPendingTurn((turn) => (turn === "text" ? null : turn));
          }
        } else if (data.type === "response.audio.delta") {
          if (!data.delta || typeof data.delta !== "string") {
            throw new Error("Invalid audio");
          }
          onNewAudio?.(new Int16Array(base64ToArrayBuffer(data.delta)));
        } else if (data.type === "audio.done") {
          setPendingTurn((turn) => (turn === "audio" ? null : turn));
          onAudioDone?.();
        } else if (data.type === "error") {
          if (data.inputs !== undefined) setHistory(readHistory(data.inputs));
          setError(
            typeof data.message === "string"
              ? data.message
              : "Could not complete this turn."
          );
          setPendingTurn(null);
        }
      } catch {
        // A malformed frame makes the state of the current turn ambiguous.
        ws.close();
      }
    };
    return () => {
      websocket.current = null;
      ws.onopen = ws.onclose = ws.onmessage = null;
      ws.close();
    };
  }, [url, onNewAudio, onAudioDone, onDisconnect]);

  function sendTextMessage(message: string) {
    const ws = websocket.current;
    if (ws?.readyState !== WebSocket.OPEN || isLoading || !message.trim()) {
      return false;
    }
    const inputs: Message[] = [
      ...history,
      { role: "user", content: message, type: "message" },
    ];
    ws.send(JSON.stringify({ type: "history.update", inputs }));
    setError(null);
    setPendingTurn("text");
    setHistory(inputs);
    return true;
  }

  function sendAudioMessage(audio: Int16Array<ArrayBuffer>) {
    const ws = websocket.current;
    if (ws?.readyState !== WebSocket.OPEN || isLoading || !audio.length) {
      return;
    }
    ws.send(JSON.stringify({ type: "history.update", inputs: history }));
    ws.send(
      JSON.stringify({
        type: "input_audio_buffer.append",
        delta: arrayBufferToBase64(audio.buffer),
      })
    );
    ws.send(JSON.stringify({ type: "input_audio_buffer.commit" }));
    setError(null);
    setPendingTurn("audio");
  }

  return {
    isReady,
    sendTextMessage,
    sendAudioMessage,
    history,
    agentName,
    isLoading,
    error,
  };
}

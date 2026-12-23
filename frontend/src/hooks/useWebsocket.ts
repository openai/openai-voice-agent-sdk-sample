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
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ws = new WebSocket(url);
    websocket.current = ws;
    ws.onopen = () => setIsReady(true);
    ws.onclose = () => {
      setIsReady(false);
      setIsLoading(false);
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
          // Partial responses and tool calls can both end in a non-user item.
          if (data.reason === "response.done") {
            setIsLoading(false);
          }
        } else if (data.type === "response.audio.delta") {
          if (!data.delta || typeof data.delta !== "string") {
            throw new Error("Invalid audio");
          }
          onNewAudio?.(new Int16Array(base64ToArrayBuffer(data.delta)));
        } else if (data.type === "audio.done") {
          onAudioDone?.();
        } else if (data.type === "error") {
          if (data.inputs !== undefined) setHistory(readHistory(data.inputs));
          setError(
            typeof data.message === "string"
              ? data.message
              : "Could not complete this turn."
          );
          setIsLoading(false);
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
    setIsLoading(true);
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
    setIsLoading(true);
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

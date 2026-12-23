"use client";

import AudioChat from "@/components/AudioChat";
import { ChatHistory } from "@/components/ChatDialog";
import { Composer } from "@/components/Composer";
import { Header } from "@/components/Header";
import { useAudio } from "@/hooks/useAudio";
import { useWebsocket } from "@/hooks/useWebsocket";
import { useState } from "react";

import "./styles.css";

export default function Home() {
  const [conversation, setConversation] = useState(0);

  // A fresh socket isolates a reset from any replies still in flight.
  return (
    <Conversation
      key={conversation}
      reset={() => setConversation((id) => id + 1)}
    />
  );
}

function Conversation({ reset }: { reset: () => void }) {
  const [prompt, setPrompt] = useState("");

  const {
    status,
    error: audioError,
    disconnect,
    playAudio,
    startRecording,
    stopRecording,
    stopPlaying,
    frequencies,
    playbackFrequencies,
  } = useAudio();
  const {
    isReady: websocketReady,
    sendAudioMessage,
    sendTextMessage,
    history: messages,
    error,
    isLoading,
    agentName,
  } = useWebsocket({
    onNewAudio: playAudio,
    onDisconnect: disconnect,
  });

  async function toggleRecording() {
    if (status === "recording") {
      const audio = await stopRecording();
      if (audio) sendAudioMessage(audio);
    } else {
      await startRecording();
    }
  }

  return (
    <div className="w-full h-dvh flex flex-col items-center">
      <Header
        agentName={agentName ?? ""}
        playbackFrequencies={playbackFrequencies}
        stopPlaying={stopPlaying}
        resetConversation={reset}
      />
      <ChatHistory messages={messages} isLoading={isLoading} />
      {(error || audioError) && <p role="alert">{error || audioError}</p>}
      <Composer
        prompt={prompt}
        setPrompt={setPrompt}
        onSubmit={() => {
          if (sendTextMessage(prompt)) setPrompt("");
        }}
        disabled={!websocketReady || isLoading || status !== "idle"}
        audioChat={
          <AudioChat
            frequencies={frequencies}
            isReady={websocketReady && !isLoading && status !== "pending"}
            isRecording={status === "recording"}
            toggleRecording={toggleRecording}
          />
        }
      />
    </div>
  );
}

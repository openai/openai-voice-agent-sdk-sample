"use client";

import { useState } from "react";
import AudioChat from "@/components/AudioChat";
import { ChatHistory } from "@/components/ChatDialog";
import { Composer } from "@/components/Composer";
import { Header } from "@/components/Header";
import { useAudio } from "@/hooks/useAudio";
import { useWebsocket } from "@/hooks/useWebsocket";

import "./styles.css";

export default function Home() {
  const [conversation, setConversation] = useState(0);
  const [prompt, setPrompt] = useState("");

  // Reset the socket and history together while keeping the unsent draft.
  return (
    <Conversation
      key={conversation}
      prompt={prompt}
      setPrompt={setPrompt}
      reset={() => setConversation((id) => id + 1)}
    />
  );
}

interface ConversationProps {
  prompt: string;
  setPrompt: (prompt: string) => void;
  reset: () => void;
}

function Conversation({ prompt, setPrompt, reset }: ConversationProps) {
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

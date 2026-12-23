import React from "react";

import { AudioPlayback } from "@/components/AudioPlayback";
import ArrowUpIcon from "@/components/icons/ArrowUpIcon";
import MicIcon from "@/components/icons/MicIcon";
import { Button } from "@/components/ui/Button";
import { cn } from "@/components/ui/utils";

interface AudioChatProps {
  toggleRecording: () => Promise<void>;
  isRecording: boolean;
  isReady: boolean;
  frequencies: number[];
}

const AudioChat = ({
  isReady,
  isRecording,
  toggleRecording,
  frequencies,
}: AudioChatProps) => {
  return (
    <Button
      variant="outline"
      size="iconSmall"
      disabled={!isReady}
      aria-label={isRecording ? "Stop Recording" : "Start Recording"}
      className={cn(
        `mb-1 me-1 [&_svg]:size-5`,
        isRecording
          ? "mr-4 bg-red-100 w-full h-full absolute top-0 left-0 z-10 flex justify-end px-4 hover:bg-red-200"
          : "mr-0 border-2 border-gray-100 hover:text-black hover:bg-gray-300 hover:border-gray-300"
      )}
      onClick={toggleRecording}
    >
      {isRecording ? (
        <div className="flex w-full justify-between items-center gap-4 h-full">
          {frequencies.length > 0 && (
            <span className="sr-only">Audio detected</span>
          )}
          <AudioPlayback
            playbackFrequencies={frequencies}
            itemClassName="bg-red-400 w-[4px] sm:w-[6px]"
            className="gap-[3px] w-full"
            height={36}
          />
          <Button variant="stop" size="iconSmall" asChild className="mr-2">
            <div className="!size-6 h-8 w-8 p-4">
              <ArrowUpIcon />
            </div>
          </Button>
        </div>
      ) : (
        <MicIcon />
      )}
    </Button>
  );
};

export default React.memo(AudioChat);

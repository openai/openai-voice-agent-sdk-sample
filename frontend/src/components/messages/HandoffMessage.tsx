import React from "react";

import ShuffleIcon from "@/components/icons/ShuffleIcon";
import { ToolCall } from "@/lib/types";

type HandoffMessageProps = {
  message: ToolCall;
  output?: string;
};

function getAssistantName(output: string) {
  try {
    const name = JSON.parse(output)?.assistant;
    return typeof name === "string" ? name : undefined;
  } catch {
    // Older versions of the SDK return a Python dictionary representation.
    return output.match(/'assistant':\s*'([^']+)'/)?.[1];
  }
}

export function HandoffMessage({ message, output }: HandoffMessageProps) {
  const agentName =
    (output && getAssistantName(output)) ||
    message.name.replace(/^transfer_to_/, "").replaceAll("_", " ");

  return (
    <div className="flex flex-col w-[70%] relative mb-[-8px]">
      <div>
        <div className="flex flex-col text-sm rounded-[16px]">
          <div className="font-semibold p-3 pl-0 text-gray-700 rounded-b-none flex gap-2">
            <div className="flex gap-2 items-center text-blue-500 ml-[-8px]">
              <ShuffleIcon width={16} height={16} />
              <div className="text-sm font-medium">
                {message.status === "completed"
                  ? `Transferred to ${agentName}`
                  : `Transferring conversation...`}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

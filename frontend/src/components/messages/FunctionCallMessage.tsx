import React from "react";
import { PrismLight as SyntaxHighlighter } from "react-syntax-highlighter";
import json from "react-syntax-highlighter/dist/esm/languages/prism/json";
import { coy } from "react-syntax-highlighter/dist/esm/styles/prism";

import ClockIcon from "@/components/icons/ClockIcon";
import FunctionsIcon from "@/components/icons/FunctionsIcon";
import { HandoffMessage } from "@/components/messages/HandoffMessage";
import { ToolCall } from "@/lib/types";

SyntaxHighlighter.registerLanguage("json", json);

function formatJson(value: string) {
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    // Tool arguments can be incomplete while streaming. Results can be plain text.
    return value;
  }
}

type FunctionCallMessageProps = {
  message: ToolCall;
};

export function FunctionCallMessage({ message }: FunctionCallMessageProps) {
  const output = Array.isArray(message.output)
    ? message.output
        .map((part) =>
          part.type === "input_text" ? part.text : `[${part.type}]`
        )
        .join("\n")
    : message.output;

  if (message.name.startsWith("transfer_to_")) {
    return <HandoffMessage message={message} output={output} />;
  }

  return (
    <div className="flex flex-col w-[70%] relative mb-[-8px]">
      <div>
        <div className="flex flex-col text-sm rounded-[16px]">
          <div className="font-semibold p-3 pl-0 text-gray-700 rounded-b-none flex gap-2">
            <div className="flex gap-2 items-center text-blue-500 ml-[-8px] fill-blue-500">
              <FunctionsIcon width={16} height={16} />
              <div className="text-sm font-medium">
                {message.status === "completed"
                  ? `Called ${message.name}`
                  : `Calling ${message.name}...`}
              </div>
            </div>
          </div>

          <div className="bg-[#fafafa] rounded-xl py-2 ml-4 mt-2">
            <div className="max-h-96 overflow-y-scroll text-xs border-b mx-6 p-2">
              <SyntaxHighlighter
                customStyle={{
                  backgroundColor: "#fafafa",
                  padding: "8px",
                  paddingLeft: "0px",
                  marginTop: 0,
                  marginBottom: 0,
                }}
                language="json"
                style={coy}
              >
                {formatJson(message.arguments)}
              </SyntaxHighlighter>
            </div>
            <div className="max-h-80 overflow-y-scroll mx-6 p-2 text-xs">
              {output !== undefined ? (
                <SyntaxHighlighter
                  customStyle={{
                    backgroundColor: "#fafafa",
                    padding: "8px",
                    paddingLeft: "0px",
                    marginTop: 0,
                  }}
                  language="json"
                  style={coy}
                >
                  {formatJson(output)}
                </SyntaxHighlighter>
              ) : (
                <div className="text-zinc-500 flex items-center gap-2 py-2">
                  <ClockIcon width={16} height={16} /> Waiting for result...
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

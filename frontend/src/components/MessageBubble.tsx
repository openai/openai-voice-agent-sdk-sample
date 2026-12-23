import { FunctionCallMessage } from "@/components/messages/FunctionCallMessage";
import { TextMessage } from "@/components/messages/TextMessage";
import { WebSearchMessage } from "@/components/messages/WebSearchMessage";
import type { Message } from "@/lib/types";

type MessageBubbleProps = {
  message: Message;
};

export function MessageBubble({ message }: MessageBubbleProps) {
  switch (message.type) {
    case "function_call":
      return <FunctionCallMessage message={message} />;
    case "function_call_output":
      // already rendered in FunctionCall
      return null;
    case "file_search_call":
      return (
        <div className="flex flex-row gap-2 font-mono text-sm text-gray-500">
          file_search_call: {message.queries.join(", ")}
        </div>
      );
    case "message": {
      const text = Array.isArray(message.content)
        ? message.content
            .map((part) => {
              switch (part?.type) {
                case "input_text":
                case "output_text":
                  return part.text;
                case "refusal":
                  return part.refusal;
                default:
                  return "";
              }
            })
            .filter(Boolean)
            .join("\n\n")
        : message.content;
      return text ? (
        <TextMessage text={text} isUser={message.role === "user"} />
      ) : null;
    }
    case "web_search_call":
      return <WebSearchMessage message={message} />;
    default:
      return null;
  }
}

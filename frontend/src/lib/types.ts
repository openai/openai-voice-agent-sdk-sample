import type {
  ResponseFunctionToolCall,
  ResponseInputItem,
  ResponseOutputItem,
} from "openai/resources/responses/responses";

export type ToolCall = ResponseFunctionToolCall & {
  output?: ResponseInputItem.FunctionCallOutput["output"];
};
export type Message = ResponseInputItem | ResponseOutputItem | ToolCall;

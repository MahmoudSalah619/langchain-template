import { HumanMessage, ToolMessage, type BaseMessage } from "langchain";

/** The messages since the latest user message: what the agent has done in this turn so far. */
export function currentTurn(messages: BaseMessage[]): BaseMessage[] {
  let start = messages.length;
  while (start > 0 && !HumanMessage.isInstance(messages[start - 1])) start--;
  return messages.slice(start);
}

/** A tool result that reports a failure: an error status, or a JSON result with an "error" field (see safely()). */
export function isToolError(m: ToolMessage): boolean {
  if (m.status === "error") return true;
  try {
    const data = JSON.parse(m.text);
    return Boolean(data && typeof data === "object" && "error" in data);
  } catch {
    return false;
  }
}

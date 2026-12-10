import { END, START, Annotation, MessagesAnnotation, StateGraph, type Runtime } from "@langchain/langgraph";
import { ToolNode } from "@langchain/langgraph/prebuilt";
import { AIMessage, HumanMessage, SystemMessage, ToolMessage, type BaseMessage } from "langchain";
import { AI_CONFIG } from "./config";
import type { ChatContext } from "./context";
import type { GraphStreamPayload } from "./events";
import { repeatedLookup } from "./guards/loop-guard";
import { guardedModelCall } from "./guards/reply-guard";
import { classifyScope, type ChatTurn } from "./guards/scope-guard";
import { noticeText, type NoticeKind } from "./identity";
import { detectLanguage, replyLanguage } from "./language";
import { createChatModel } from "./model";
import { SYSTEM_PROMPT, contextNote, languageNote } from "./prompt";
import { tools } from "./tools";
import { result } from "./tools/shared";

/**
 * The agent as a LangGraph state graph:
 *
 *   START → guard ──no question / unsupported language / out of scope──► END
 *             └─► agent ⇄ tools
 *                   ├─ no tool calls ──────────► END
 *                   └─ over the call limits ───► finish → END
 *
 * - guard:  first the language check (language.ts): a message with no meaningful text (only emojis, symbols,
 *           numbers or lone letters like "g") or in an unsupported script gets its fixed notice (US-CB-01 AC 11, 12).
 *           Then the scope check (guards/scope-guard.ts): out of scope → the out-of-scope notice, gibberish the
 *           rules missed → "Message not clear". Either way, a "denied" event with the notice and the agent never runs.
 * - agent:  one model call with the tools bound, plus the live <context> note on the latest user message.
 *           The call goes through the reply guard (guards/reply-guard.ts), which rejects replies that break
 *           its checks (e.g. a false "Done!") and asks the model again.
 * - tools:  runs the tool calls the model asked for (LangGraph's ToolNode, which passes our context and writer).
 *           Identical lookups repeated in one turn are answered by the loop guard instead (guards/loop-guard.ts).
 * - finish: the call limits were reached. Pending tool calls are answered with "not run" and the model
 *           writes a final reply without tools, so the user still gets an answer instead of silence.
 *
 * To add a step (a planner, a reviewer, a human approval), add a node and route to it in the edges below.
 */

const AgentState = Annotation.Root({
  ...MessagesAnnotation.spec,
  /** Model calls made so far in this turn. */
  modelCalls: Annotation<number>({ reducer: (a, b) => a + b, default: () => 0 }),
  /** Tool calls the model has asked for so far in this turn (counted before they run). */
  toolCalls: Annotation<number>({ reducer: (a, b) => a + b, default: () => 0 }),
  /** Set by the guard when it answered the latest message with a fixed notice. */
  denied: Annotation<boolean>({ reducer: (_, b) => b, default: () => false }),
  /** Which notice the guard sent, and its text (for the evals and the chat script). */
  notice: Annotation<{ kind: NoticeKind; text: string } | null>({ reducer: (_, b) => b, default: () => null }),
});

export type AgentStateType = typeof AgentState.State;
type State = AgentStateType;
/** Node runtime. Its `context` is the ChatContext passed to `stream()` / `invoke()`. */
type Config = Runtime;
const contextOf = (config: Config) => config.context as ChatContext | undefined;

const send = (config: Config, payload: GraphStreamPayload) => config.writer?.(payload);

/** The conversation as plain turns, for the scope guard. */
function toTurns(messages: BaseMessage[]): ChatTurn[] {
  return messages
    .filter((m) => HumanMessage.isInstance(m) || AIMessage.isInstance(m))
    .map((m) => ({ role: HumanMessage.isInstance(m) ? "user" : "assistant", content: m.text }));
}

/** The reply guard's corrections are sent as user messages, but they aren't the customer's. */
const isCustomerMessage = (m: BaseMessage) => HumanMessage.isInstance(m) && !m.text.startsWith("[Automatic check");
const userTexts = (messages: BaseMessage[]) => messages.filter(isCustomerMessage).map((m) => m.text);

/** Appends the language and live <context> notes to the latest user message, for this model call only. */
function withContext(messages: BaseMessage[], context: ChatContext | undefined): BaseMessage[] {
  let last = -1;
  messages.forEach((m, i) => isCustomerMessage(m) && (last = i));
  const texts = userTexts(messages);
  const detected = detectLanguage(texts[texts.length - 1] ?? "");
  const note = languageNote(detected, replyLanguage(texts, context?.clientState.appLanguage)) + contextNote(context);
  return messages.map((m, i) => (i === last ? new HumanMessage(m.text + note) : m));
}

function buildGraph() {
  const model = createChatModel({ maxTokens: AI_CONFIG.maxOutputTokens });
  if (!model.bindTools) throw new Error(`${AI_CONFIG.provider} chat models don't support tool calling`);
  const withTools = model.bindTools(tools);
  // Tools stay bound so the history (which has tool calls in it) is valid for every provider; the model just can't call them.
  const noTools = model.bindTools(tools, { tool_choice: "none" });

  type Bound = typeof withTools;
  /** One model call through the reply guard, which may make a second call with a correction. */
  const reply = (bound: Bound, messages: BaseMessage[], config: Config) =>
    guardedModelCall(
      (msgs) => bound.invoke([new SystemMessage(SYSTEM_PROMPT), ...withContext(msgs, contextOf(config))], config),
      messages,
      config.writer,
    );
  const toolNode = new ToolNode(tools);

  async function guard(state: State, config: Config) {
    const texts = userTexts(state.messages);
    const detected = detectLanguage(texts[texts.length - 1] ?? "");
    // Unclear (no meaningful text) and out of scope (understood, but not about Forsa) get different notices.
    const verdict = detected === "unclear" || detected === "unsupported" ? null : await classifyScope(toTurns(state.messages));
    const kind: NoticeKind | null =
      detected === "unclear" || detected === "unsupported"
        ? detected
        : verdict === "unclear"
          ? "unclear"
          : verdict === "out_of_scope"
            ? "outOfScope"
            : null;
    if (!kind) return { notice: null };
    const text = noticeText(kind, replyLanguage(texts, contextOf(config)?.clientState.appLanguage));
    send(config, { type: "denied", text });
    return { denied: true, notice: { kind, text } };
  }

  async function agent(state: State, config: Config) {
    const answer = await reply(withTools, state.messages, config);
    return { messages: [answer], modelCalls: 1, toolCalls: answer.tool_calls?.length ?? 0 };
  }

  async function finish(state: State, config: Config) {
    const last = state.messages[state.messages.length - 1];
    const skipped = (AIMessage.isInstance(last) ? (last.tool_calls ?? []) : []).map(
      (call) =>
        new ToolMessage({
          tool_call_id: call.id ?? "",
          name: call.name,
          content: result({
            error: "limit_reached",
            message: "Not run: this reply has used its tool budget. Answer now with what you already found.",
          }),
        }),
    );
    const answer = await reply(noTools, [...state.messages, ...skipped], config);
    return { messages: [...skipped, answer], modelCalls: 1 };
  }

  /** Runs the requested tool calls, except repeated lookups, which get the loop guard's note instead. */
  async function runTools(state: State, config: Config) {
    const last = state.messages[state.messages.length - 1];
    const calls = AIMessage.isInstance(last) ? (last.tool_calls ?? []) : [];
    const skipped = calls.map((c) => repeatedLookup(c, state.messages)).filter((m): m is ToolMessage => m !== null);
    const toRun = calls.filter((c) => !skipped.some((m) => m.tool_call_id === c.id));
    if (!toRun.length) return { messages: skipped };

    const input = { messages: [...state.messages.slice(0, -1), new AIMessage({ content: last.content, id: last.id, tool_calls: toRun })] };
    const ran: { messages: BaseMessage[] } = await toolNode.invoke(input, config);
    return { messages: [...skipped, ...ran.messages] };
  }

  // Routers return a branch name; the path maps below turn it into the next node. The names also label
  // the arrows in the drawn graph (npm run agent:graph).
  const afterGuard = (state: State) => (state.denied ? "out of scope" : "in scope");

  function afterAgent(state: State) {
    const last = state.messages[state.messages.length - 1];
    if (!AIMessage.isInstance(last) || !last.tool_calls?.length) return "replied";
    // Hard stops so one message can't loop forever or run up the bill. `finish` is the last model call,
    // so the agent stops one short of the model limit to leave room for it.
    const overModel = state.modelCalls >= AI_CONFIG.maxModelCallsPerTurn - 1;
    // toolCalls already includes the calls this message asks for.
    const overTools = state.toolCalls > AI_CONFIG.maxToolCallsPerTurn;
    return overModel || overTools ? "over limits" : "tool calls";
  }

  return new StateGraph(AgentState)
    .addNode("guard", guard)
    .addNode("agent", agent)
    .addNode("tools", runTools)
    .addNode("finish", finish)
    .addEdge(START, "guard")
    .addConditionalEdges("guard", afterGuard, { "in scope": "agent", "out of scope": END })
    .addConditionalEdges("agent", afterAgent, { "tool calls": "tools", "over limits": "finish", replied: END })
    .addEdge("tools", "agent")
    .addEdge("finish", END)
    .compile({ name: "agent" });
}

/** Graph nodes whose model output is the reply to the user (the guard's classifier output is not). */
export const REPLY_NODES = new Set(["agent", "finish"]);

/**
 * Upper bound on graph steps for one turn: guard + (agent, tools) per tool round + finish.
 * The real caps are the model/tool call limits above; this is a backstop.
 */
export const RECURSION_LIMIT = 2 * AI_CONFIG.maxModelCallsPerTurn + 5;

let graph: ReturnType<typeof buildGraph> | null = null;

/** Built on first use so a missing API key doesn't break the build or other pages. */
export function getAgent() {
  graph ??= buildGraph();
  return graph;
}

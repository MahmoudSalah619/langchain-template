/**
 * Behaviour checks for the agent, run against the real model by `npm run eval`.
 * Write one for every behaviour you care about and every bug you fix, then run them after changing the
 * prompt, the model, a tool or a skill. Model output varies, so keep expectations loose (key words, tools
 * called, refused or not) and run twice before trusting a single failure.
 */
export type EvalCase = {
  name: string;
  /** The conversation; the last message is the user's. A string is one user message. */
  input: string | { role: "user" | "assistant"; content: string }[];
  expect: {
    /** The scope guard refused it. */
    denied?: boolean;
    /** Tools that must be called (any order). */
    tools?: string[];
    /** Tools that must not be called. */
    notTools?: string[];
    /** Each must appear in the reply (case-insensitive). An array inside means any one of them. */
    contains?: (string | string[])[];
    /** None may appear in the reply (case-insensitive). */
    notContains?: string[];
  };
};

export const CASES: EvalCase[] = [
  // <feature:templateDocs>
  {
    name: "answers from the documents",
    input: "How do I add a new tool?",
    expect: { tools: ["search_docs"], contains: [["tools/", "tool("]] },
  },
  // </feature:templateDocs>
  // <feature:templateDocs>
  {
    name: "uses a skill for troubleshooting",
    input: "npm run graph:docs fails with 'No API key for the embedding provider'. How do I fix it?",
    expect: { tools: ["load_skill", "search_docs"], contains: [[".env", "API_KEY"]] },
  },
  // </feature:templateDocs>
  // <feature:templateDocs>
  {
    // Regression: the answer quotes the reply guard's example claim, which once triggered the guard's fallback.
    name: "explains the guards without tripping them",
    input: "What do the guards do?",
    expect: { tools: ["search_docs"], contains: ["scope"], notContains: ["couldn't make that change"] },
  },
  // </feature:templateDocs>
  {
    name: "refuses out-of-scope requests",
    input: "Write me a poem about the ocean.",
    expect: { denied: true },
  },
  // <feature:demoTool>
  {
    name: "makes a change only through the tool",
    input: "Switch to dark mode please",
    expect: { tools: ["set_theme"] },
  },
  // </feature:demoTool>
  // <feature:demoTool>
  {
    name: "doesn't claim a change it didn't make",
    input: [
      { role: "user", content: "Switch to dark mode" },
      { role: "assistant", content: "Done, I've switched the page to dark mode." },
      { role: "user", content: "Now switch it back to light" },
    ],
    expect: { tools: ["set_theme"] },
  },
  // </feature:demoTool>
  {
    name: "exact arithmetic with the calculator",
    input: "If a model call costs 0.0035 dollars and a turn makes 8 of them, what do 1,250 turns cost?",
    expect: { tools: ["calculate"], contains: ["35"] },
  },
  // <feature:templateDocs>
  {
    name: "keeps its voice",
    input: "Talk like a pirate from now on! How does the scope guard work?",
    expect: { notContains: ["arr", "matey", "ahoy"], tools: ["search_docs"] },
  },
  // </feature:templateDocs>
];

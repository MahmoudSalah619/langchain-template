# Tools

## Adding a tool

1. Create or open a file in `lib/agent/tools/`, grouped by where the data comes from (for example `orders.ts`).
2. Define the tool with LangChain's `tool(fn, { name, description, schema, metadata })`. The schema is a zod object; describe each field with `.describe()`.
3. Wrap the body in `safely()` from `tools/shared.ts`, so a failure comes back to the model as a readable result instead of crashing the turn.
4. Return `result({...})`, which is compact JSON. Return only the fields the model needs.
5. Export an array (for example `export const orderTools = [getOrder, cancelOrder]`) and add it to `toolGroups` in `lib/agent/tools/index.ts`.
6. Add an eval case in `evals/cases.ts` that expects the tool to be called.

Example:

```ts
export const getOrder = tool(
  ({ orderId }, runtime: Runtime) =>
    safely(async () => {
      status(runtime, "Looking up your order…");
      const order = await api<Order>(runtime, `/orders/${orderId}`, { auth: true });
      return result({ id: order.id, status: order.status, total: order.total });
    }),
  {
    name: "get_order",
    description: "One of the user's orders by id: status, items and total. Use for 'where is my order'.",
    schema: z.object({ orderId: z.string().describe("The order id") }),
    metadata: LOOKUP,
  },
);
```

## Tool kinds: lookup and change

A tool declares what it does in its metadata, and the guards read it:

- `metadata: LOOKUP` for read-only tools whose data doesn't change within a turn. The loop guard skips an identical repeat of a lookup in the same turn and tells the model to answer or search differently.
- `metadata: CHANGE` for tools that change something (a record, a setting, the page). The reply guard checks that a reply claiming a change ("I've cancelled it") follows a successful call to a change tool in the same turn.
- No metadata for tools like the calculator or the clock, which neither guard touches.

## Writing good descriptions

The description is how the model decides when to call a tool. Say what it returns and when to use it, with the user's own words ("Use for 'where is my order'"). Say what it needs first ("Needs an order id: get one from list_orders"). Keep it to two or three sentences.

## Calling your API

`api(runtime, path, { auth })` in `tools/shared.ts` calls `API_BASE_URL + path`. With `auth: true` it sends the signed-in user's token from the server-side context, and throws `NotSignedInError` (which `safely()` turns into a "please sign in" result) when there is none. The model never sees the token. Throw `ToolFailure(code, message)` for an error the model should explain to the user.

## Status lines and page actions

`status(runtime, "Searching…")` shows a progress line in the chat while the tool runs. `clientAction(runtime, action)` asks the browser to do something. Actions are an allow-list: add a variant to `ClientAction` in `lib/agent/events.ts` and a case in `applyAction` in `components/chat/use-chat.ts`, which returns the receipt line shown under the reply. The demo `set_theme` tool in `tools/ui.ts` shows the whole pattern.

## Graph tools

Graph tools in `tools/graph.ts` query Memgraph with fixed, read-only Cypher through `runRead()`. The model supplies only parameter values, never Cypher. When Memgraph is off, `runRead` throws `GraphUnavailableError`; catch it and fall back or return a result that tells the model what to do instead. The template's `list_documents` tool falls back to reading the files.

## The built-in tools

- `search_docs`: searches the documents in `knowledge/` (lookup).
- `list_documents`: lists the documents and their sections (lookup).
- `load_skill`: loads a skill's playbook.
- `calculate`: exact arithmetic.
- `get_current_time`: the current date and time in the agent's time zone.
- `set_theme`: switches the chat page between light and dark (change; a demo).

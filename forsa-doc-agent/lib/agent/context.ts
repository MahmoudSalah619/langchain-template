import { z } from "zod";

/**
 * What the browser tells the agent about the page, sent with every message. It reaches the model only as
 * the <context> note on the latest message (prompt.ts), and tools can read it. Add what your agent needs
 * (the open document, a selected record, the cart), and keep it small: it's sent on every turn.
 */
export const clientStateSchema = z
  .object({
    theme: z.enum(["light", "dark"]).optional(),
    /** The language the Forsa app is set to. Used for a reply to a message with no language of its own (only emojis). */
    appLanguage: z.enum(["en", "ar"]).optional(),
  })
  .default({});

export type ClientState = z.infer<typeof clientStateSchema>;

/**
 * Per-request data the tools can read through `runtime.context`. The model never sees this object,
 * so credentials (the token) stay on the server.
 */
export type ChatContext = {
  /** The caller's credential, if any. Set by auth.ts after it checked it, never taken from the model. */
  token?: string;
  /** The verified user. Set by auth.ts, never taken from the request body. */
  user?: { id: string; name: string };
  clientState: ClientState;
};

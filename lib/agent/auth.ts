import type { ChatContext } from "./context";

/**
 * Turns the request's credentials into a verified user for the tools (ChatContext.user and .token).
 * A bad or missing credential means "signed out", never an error: the agent still answers, and tools that
 * need a user say so (see NotSignedInError in tools/shared.ts).
 *
 * The template has no sign-in, so this returns nobody. To add it, verify the token with your auth
 * provider here. For example:
 *
 *   const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
 *   if (!token) return {};
 *   const res = await fetch(`${process.env.API_BASE_URL}/auth/me`, { headers: { authorization: `Bearer ${token}` } });
 *   if (!res.ok) return {};
 *   const me = await res.json();
 *   return { token, user: { id: me.id, name: me.name } };
 */
export async function authenticate(_req: Request): Promise<Pick<ChatContext, "token" | "user">> {
  return {};
}

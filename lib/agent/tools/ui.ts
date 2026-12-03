/**
 * Tools that change the page in the user's browser, through ClientActions (events.ts).
 * set_theme is the template's example of a "change" tool: the page applies it, shows a receipt under the
 * reply, and the reply guard checks that a reply saying "I switched to dark mode" really followed this call.
 */
import { tool } from "langchain";
import { z } from "zod";
import { CHANGE, clientAction, result, type Runtime } from "./shared";

export const setTheme = tool(
  ({ theme }, runtime: Runtime) => {
    if (runtime.context?.clientState.theme === theme) return result({ theme, unchanged: true, message: `The page is already ${theme}.` });
    clientAction(runtime, { type: "set_theme", theme });
    return result({ theme, changed: true });
  },
  {
    name: "set_theme",
    description: "Switch the chat page between light and dark mode. Only when the user asks.",
    schema: z.object({ theme: z.enum(["light", "dark"]) }),
    metadata: CHANGE,
  },
);

export const uiTools = [setTheme];

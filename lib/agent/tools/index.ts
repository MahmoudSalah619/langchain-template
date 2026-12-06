import { generalTools } from "./general";
import { graphTools } from "./graph";
import { kindOf } from "./shared";
import { skillTools } from "./skills";
// <feature:demoTool>
import { uiTools } from "./ui";
// </feature:demoTool>

/** The agent's tools, grouped by where their data comes from. Add a group per domain (orders, tickets, …). */
export const toolGroups = {
  skills: skillTools,
  general: generalTools,
  graph: graphTools,
  // <feature:demoTool>
  ui: uiTools,
  // </feature:demoTool>
};

/** Every tool the agent can call. */
export const tools = Object.values(toolGroups).flat();

const names = tools.map((t) => t.name);
const duplicate = names.find((n, i) => names.indexOf(n) !== i);
if (duplicate) throw new Error(`Two tools are named "${duplicate}"`);

/** Read-only tools the loop guard may skip when repeated (metadata: LOOKUP). */
export const LOOKUP_TOOLS = new Set(tools.filter((t) => kindOf(t) === "lookup").map((t) => t.name));
/** Tools that change something, checked by the reply guard (metadata: CHANGE). */
export const CHANGE_TOOLS = new Set(tools.filter((t) => kindOf(t) === "change").map((t) => t.name));

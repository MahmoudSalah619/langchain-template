// Memgraph connection for server code (graph tools and document search). See docs/memgraph.md.
import neo4j, { type Driver } from "neo4j-driver";

export class GraphUnavailableError extends Error {}

/**
 * MEMGRAPH_URL is the one setting: the Docker instance (bolt://localhost:7687) or a hosted one
 * (bolt+s://user:password@host:7687). When it's set, the documents are read from Memgraph only.
 */
export const isGraphConfigured = () => Boolean(process.env.MEMGRAPH_URL?.trim());

/** Splits the URL into what the driver takes: the address, and the credentials if it has any. */
export function parseGraphUrl(value: string) {
  const url = new URL(value.includes("://") ? value.trim() : `bolt://${value.trim()}`);
  return {
    address: `${url.protocol}//${url.host}`,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
  };
}

let driver: Driver | undefined;

/** One driver per process. It holds a connection pool, so never create one per request. */
export function graphDriver(): Driver {
  if (!isGraphConfigured()) throw new GraphUnavailableError("MEMGRAPH_URL is not set");
  if (!driver) {
    const { address, user, password } = parseGraphUrl(process.env.MEMGRAPH_URL!);
    driver = neo4j.driver(address, neo4j.auth.basic(user, password), {
      // Plain JS numbers instead of the driver's 64-bit Integer objects.
      disableLosslessIntegers: true,
      // Fail fast when Memgraph is down, so a reply never hangs.
      // executeRead otherwise retries a lost connection for 30 s before giving up.
      connectionTimeout: 3_000,
      connectionAcquisitionTimeout: 3_000,
      maxTransactionRetryTime: 2_000,
    });
  }
  return driver;
}

/** Run a read query and get one plain object per row. Connection failures become GraphUnavailableError. */
export async function runRead<T = Record<string, unknown>>(
  query: string,
  params: Record<string, unknown> = {},
): Promise<T[]> {
  const session = graphDriver().session({ defaultAccessMode: neo4j.session.READ });
  try {
    const res = await session.executeRead((tx) => tx.run(query, params), { timeout: 5_000 });
    return res.records.map((r) => r.toObject() as T);
  } catch (err) {
    if (err instanceof neo4j.Neo4jError && err.code === "ServiceUnavailable") {
      // This message reaches the model, so it carries no address; the cause is logged.
      throw new GraphUnavailableError("The database can't be reached right now. Say so instead of answering from memory.", { cause: err });
    }
    throw err;
  } finally {
    await session.close();
  }
}

/** Cypher LIMIT needs a real integer; JS numbers are sent as floats. */
export const int = (n: number) => neo4j.int(Math.trunc(n));

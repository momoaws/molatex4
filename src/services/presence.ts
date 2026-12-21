/** Where a person is in the project. `line`/`col` is where the selection started, `to…` the cursor. */
export type Cursor = { file: string; line: number; col: number; toLine: number; toCol: number };
export type Peer = Cursor & {
  /** One browser tab. The same person in two tabs is two entries. */
  client: string;
  userId: string;
  name: string;
  color: string;
  seen: number;
};

/** A tab that was not heard from for this long has left. */
export const PEER_TIMEOUT = 40_000;

const COLORS = ["#f59e0b", "#34d399", "#60a5fa", "#f472b6", "#a78bfa", "#fb7185", "#2dd4bf", "#facc15"];

/** The same person always gets the same colour, in every browser. */
export function peerColor(userId: string): string {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) hash = (hash * 31 + userId.charCodeAt(i)) >>> 0;
  return COLORS[hash % COLORS.length] ?? "#60a5fa";
}

export function peerInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? `${parts[0]?.[0] ?? ""}${parts[parts.length - 1]?.[0] ?? ""}` : name.trim().slice(0, 2);
  return letters.toUpperCase() || "?";
}

const count = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;

/**
 * Takes one presence message into the list of people who are here. Messages from this tab are
 * ignored, a goodbye removes the tab. `hello` tells that the sender just arrived and wants to
 * hear who else is here.
 */
export function updatePeers(
  peers: Peer[],
  payload: unknown,
  ownClient: string,
  now: number,
): { peers: Peer[]; hello: boolean } {
  if (typeof payload !== "object" || payload === null) return { peers, hello: false };
  const message = payload as { user_id?: unknown; name?: unknown; state?: unknown };
  const state = message.state as Record<string, unknown> | null | undefined;
  if (typeof message.user_id !== "string" || typeof state !== "object" || state === null)
    return { peers, hello: false };
  const client = state["client"];
  if (typeof client !== "string" || !client || client === ownClient) return { peers, hello: false };
  const others = peers.filter((peer) => peer.client !== client);
  if (state["bye"] === true) return { peers: others, hello: false };
  const line = Math.max(1, count(state["line"], 1));
  const col = count(state["col"], 0);
  const peer: Peer = {
    client,
    userId: message.user_id,
    name: typeof message.name === "string" && message.name.trim() ? message.name.trim() : "Gast",
    color: peerColor(message.user_id),
    file: typeof state["file"] === "string" ? state["file"] : "",
    line,
    col,
    toLine: Math.max(1, count(state["toLine"], line)),
    toCol: count(state["toCol"], col),
    seen: now,
  };
  return { peers: [...others, peer], hello: state["hello"] === true };
}

export function prunePeers(peers: Peer[], now: number): Peer[] {
  const alive = peers.filter((peer) => now - peer.seen < PEER_TIMEOUT);
  return alive.length === peers.length ? peers : alive;
}

/** One entry per person for the header, however many tabs they have open. */
export function people(peers: Peer[]): Peer[] {
  return peers.filter((peer, index) => peers.findIndex((other) => other.userId === peer.userId) === index);
}

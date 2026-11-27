// Per-wallet agent names and colors, kept in localStorage. Display data only:
// which agents exist and their rules always come from the chain.

export type AgentKind = "default" | "managed" | "external";
export type AgentEntry = { address: string; name: string; color: string; kind: AgentKind };

export const AGENT_COLORS = ["#14f195", "#00d4ff", "#ffb547", "#ff6bd6", "#b98cff", "#7cff6b", "#ff8a4c", "#4c9bff"];
const MAX_NAME = 32;

const key = (owner: string) => `leash-agents-v1:${owner}`;

export function loadRegistry(owner: string): AgentEntry[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(key(owner)) ?? "[]") as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter((e): e is AgentEntry =>
      e && typeof e.address === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(e.address) &&
      typeof e.name === "string" && e.name.length <= MAX_NAME &&
      typeof e.color === "string" && /^#[0-9a-f]{6}$/i.test(e.color) &&
      ["default", "managed", "external"].includes(e.kind));
  } catch {
    return [];
  }
}

export function saveRegistry(owner: string, entries: AgentEntry[]) {
  try {
    window.localStorage.setItem(key(owner), JSON.stringify(entries));
  } catch {
    /* storage unavailable: names fall back to defaults */
  }
}

export function cleanName(name: string): string {
  return name.replace(/\s+/g, " ").trim().slice(0, MAX_NAME);
}

export function nextColor(entries: AgentEntry[]): string {
  const used = new Set(entries.map((e) => e.color));
  return AGENT_COLORS.find((c) => !used.has(c)) ?? AGENT_COLORS[entries.length % AGENT_COLORS.length];
}

/** Adds an entry, or returns the list unchanged if the address is already known. */
export function addEntry(entries: AgentEntry[], address: string, name: string, kind: AgentKind): AgentEntry[] {
  if (entries.some((e) => e.address === address)) return entries;
  const fallback = `Agent ${entries.length + 1}`;
  return [...entries, { address, name: cleanName(name) || fallback, color: nextColor(entries), kind }];
}

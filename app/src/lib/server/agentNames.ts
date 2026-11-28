import "server-only";
import { db, q } from "./supabase";

export type StoredAgentName = { agent: string; name: string; color: string; kind: "default" | "managed" | "external" };

export const MAX_NAMES_PER_OWNER = 50;

export async function listAgentNames(owner: string): Promise<StoredAgentName[]> {
  return db<StoredAgentName[]>(`agent_names?select=agent,name,color,kind&owner=eq.${q(owner)}&order=updated_at.asc&limit=${MAX_NAMES_PER_OWNER}`);
}

export async function countAgentNames(owner: string): Promise<number> {
  const rows = await db<{ agent: string }[]>(`agent_names?select=agent&owner=eq.${q(owner)}&limit=${MAX_NAMES_PER_OWNER + 1}`);
  return rows.length;
}

export async function hasAgentName(owner: string, agent: string): Promise<boolean> {
  const rows = await db<{ agent: string }[]>(`agent_names?select=agent&owner=eq.${q(owner)}&agent=eq.${q(agent)}`);
  return rows.length > 0;
}

export async function saveAgentName(owner: string, entry: StoredAgentName): Promise<void> {
  await db("agent_names?on_conflict=owner,agent", {
    method: "POST",
    prefer: "return=minimal,resolution=merge-duplicates",
    body: { owner, ...entry, updated_at: new Date().toISOString() },
  });
}

export async function deleteAgentName(owner: string, agent: string): Promise<void> {
  await db(`agent_names?owner=eq.${q(owner)}&agent=eq.${q(agent)}`, { method: "DELETE", prefer: "return=minimal" });
}

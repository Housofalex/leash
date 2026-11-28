import "server-only";

// Minimal Supabase REST (PostgREST) client for the server. The secret key never leaves the
// server: it is read from a non-public env var and this module is server-only.
// Without SUPABASE_URL and a secret key, storage is off and callers fall back to memory.

const URL_ = process.env.SUPABASE_URL?.trim().replace(/\/+$/, "") ?? "";
const KEY = (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
const TIMEOUT_MS = 4000;

export function dbEnabled(): boolean {
  return Boolean(URL_ && KEY);
}

export class DbError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

function headers(extra?: Record<string, string>): Record<string, string> {
  // New secret keys (sb_secret_...) go in `apikey` only; legacy service_role JWTs also as Bearer.
  const auth: Record<string, string> = KEY.startsWith("eyJ") ? { authorization: `Bearer ${KEY}` } : {};
  return { apikey: KEY, "content-type": "application/json", ...auth, ...extra };
}

/** Calls the REST API. `path` is relative to /rest/v1, e.g. "activity?owner=eq.X". */
export async function db<T = unknown>(path: string, init: { method?: string; body?: unknown; prefer?: string } = {}): Promise<T> {
  if (!dbEnabled()) throw new DbError("storage is not configured");
  const res = await fetch(`${URL_}/rest/v1/${path}`, {
    method: init.method ?? "GET",
    headers: headers(init.prefer ? { prefer: init.prefer } : undefined),
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await res.text();
  if (!res.ok) throw new DbError(`storage request failed (${res.status}): ${text.slice(0, 200)}`, res.status);
  return (text ? JSON.parse(text) : null) as T;
}

/** Calls a Postgres function exposed by the migration. */
export function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  return db<T>(`rpc/${fn}`, { method: "POST", body: args });
}

/** Encodes a value for a PostgREST filter such as `owner=eq.<value>`. */
export const q = (value: string) => encodeURIComponent(value);

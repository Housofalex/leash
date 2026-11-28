"use client";
import { useWallet } from "@solana/wallet-adapter-react";
import { useCallback } from "react";

type Session = { token: string; expiresAt: number };

/** Fired on window after a successful sign-in, so views can load signed-in data. */
export const SESSION_EVENT = "leash-session";
const storageKey = (owner: string) => `leash-session:${owner}`;

function readSession(owner: string): Session | null {
  try {
    const s = JSON.parse(window.sessionStorage.getItem(storageKey(owner)) ?? "null") as Session | null;
    return s && s.expiresAt - Date.now() > 60_000 ? s : null;
  } catch {
    return null;
  }
}

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin);
}

/**
 * Wallet sign-in for the agent API. The owner signs a one-time text message (no transaction);
 * the server answers with a short-lived session token, kept in sessionStorage for this tab.
 */
export function useOwnerSession() {
  const { publicKey, signMessage } = useWallet();

  const signIn = useCallback(async (): Promise<string> => {
    if (!publicKey) throw new Error("Connect your wallet first.");
    if (!signMessage) throw new Error("This wallet cannot sign messages.");
    const owner = publicKey.toBase58();
    const ch = await fetch("/api/auth/challenge", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ owner }),
    });
    if (!ch.ok) throw new Error((await ch.json().catch(() => ({}))).error ?? "Sign-in failed.");
    const { nonce, message } = (await ch.json()) as { nonce: string; message: string };
    const signature = await signMessage(new TextEncoder().encode(message));
    const res = await fetch("/api/auth/verify", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ owner, nonce, signature: toBase64(signature) }),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Sign-in failed.");
    const session = (await res.json()) as Session;
    try { window.sessionStorage.setItem(storageKey(owner), JSON.stringify(session)); } catch { /* storage unavailable */ }
    window.dispatchEvent(new Event(SESSION_EVENT));
    return session.token;
  }, [publicKey, signMessage]);

  const token = useCallback(async (): Promise<string> => {
    const existing = publicKey ? readSession(publicKey.toBase58()) : null;
    return existing?.token ?? signIn();
  }, [publicKey, signIn]);

  /** fetch() with the session token; signs in when needed and retries once after a 401. */
  const authFetch = useCallback(async (url: string, init: RequestInit = {}): Promise<Response> => {
    const send = (t: string) => fetch(url, { ...init, headers: { ...(init.headers ?? {}), authorization: `Bearer ${t}` } });
    const res = await send(await token());
    if (res.status !== 401 || !publicKey) return res;
    try { window.sessionStorage.removeItem(storageKey(publicKey.toBase58())); } catch { /* ignore */ }
    return send(await signIn());
  }, [token, signIn, publicKey]);

  const hasSession = useCallback(() => Boolean(publicKey && readSession(publicKey.toBase58())), [publicKey]);

  return { authFetch, signIn, hasSession };
}

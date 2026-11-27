"use client";
import { useEffect, useRef, useState } from "react";
import { cleanName } from "@/lib/agentRegistry";
import { isAddress } from "@/lib/leash";
import { Button, Field } from "./ui";

export type NewAgent = { name: string; kind: "managed" | "external"; address?: string };

/**
 * Add an agent: either a new app-managed agent (a new key created on the server, outside git)
 * or an external agent identified by its public address.
 */
export default function AddAgentDialog({ open, onClose, onAdd, busy, known, owner }: {
  open: boolean; onClose: () => void; onAdd: (a: NewAgent) => Promise<void>; busy: boolean; known: string[]; owner: string;
}) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"managed" | "external">("managed");
  const [address, setAddress] = useState("");
  const [error, setError] = useState("");
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLInputElement>("input")?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const n = cleanName(name);
    if (!n) return setError("Give the agent a name.");
    if (kind === "external") {
      const a = address.trim();
      if (!isAddress(a)) return setError("That isn't a valid Solana address.");
      if (a === owner) return setError("Use a separate key for the agent, not your own wallet.");
      if (known.includes(a)) return setError("This agent is already in your list.");
    }
    try {
      await onAdd({ name: n, kind, address: kind === "external" ? address.trim() : undefined });
      setName(""); setAddress("");
      onClose();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-night/80 p-4" role="dialog" aria-modal="true" aria-labelledby="add-agent-title"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={panel} className="w-full max-w-lg rounded-3xl border border-line bg-panel p-6 sm:p-8">
        <h2 id="add-agent-title" className="text-2xl font-semibold tracking-tight">Add an agent</h2>
        <p className="mt-1 text-sm text-muted">Every agent gets its own leash, its own rules and its own SOL.</p>
        <form onSubmit={submit} className="mt-6 space-y-5">
          <Field label="Name" value={name} maxLength={32} onChange={(e) => setName(e.target.value)} placeholder="e.g. Research bot" />
          <fieldset>
            <legend className="text-sm text-muted">Type</legend>
            <div className="mt-2 grid gap-2">
              {([
                ["managed", "New app-managed agent", "This app creates a new key for it and keeps it on the server, outside the code. Only your wallet can use it."],
                ["external", "External agent", "An agent that runs elsewhere with its own key. Paste its public address."],
              ] as const).map(([value, title, text]) => (
                <label key={value} className={`flex cursor-pointer gap-3 rounded-2xl border p-4 ${kind === value ? "border-green/60 bg-green/5" : "border-line"}`}>
                  <input type="radio" name="kind" value={value} checked={kind === value} onChange={() => setKind(value)} className="mt-1 accent-[#14f195]" />
                  <span><span className="font-medium">{title}</span><span className="mt-0.5 block text-sm text-muted">{text}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
          {kind === "external" && (
            <Field label="Agent address" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Agent public key" />
          )}
          {error && <p role="alert" className="border-l-4 border-danger bg-danger/10 px-3 py-2 text-sm">{error}</p>}
          <div className="flex justify-end gap-3">
            <Button type="button" variant="quiet" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? "Adding…" : "Add agent"}</Button>
          </div>
        </form>
      </div>
    </div>
  );
}

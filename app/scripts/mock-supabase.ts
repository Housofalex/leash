// Local stand-in for Supabase's REST API (the subset the app uses), backed by PGlite with the
// real migration. Lets the storage code run end to end without a Supabase project.
// Usage (from app/): npx tsx scripts/mock-supabase.ts   (listens on MOCK_SUPABASE_PORT, default 54329)
// Then start the app with SUPABASE_URL=http://127.0.0.1:54329 SUPABASE_SECRET_KEY=sb_secret_local_test
import { createServer } from "node:http";
import { migratedDb } from "./test-db";

const PORT = Number(process.env.MOCK_SUPABASE_PORT ?? 54329);
const KEY = "sb_secret_local_test";
const NAME = /^[a-z_]+$/;
const OPS: Record<string, string> = { eq: "=", gt: ">", lt: "<" };
const RESERVED = new Set(["select", "order", "limit", "on_conflict"]);

async function main() {
  const db = await migratedDb();
  await db.exec("set role service_role");

  createServer(async (req, res) => {
    const reply = (status: number, body?: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(body === undefined ? "" : JSON.stringify(body));
    };
    try {
      if (req.headers.apikey !== KEY || req.headers.authorization) return reply(401, { message: "bad key" });
      const url = new URL(req.url ?? "/", "http://x");
      const path = url.pathname.replace(/^\/rest\/v1\//, "");
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const body = raw ? JSON.parse(raw) : undefined;
      const prefer = String(req.headers.prefer ?? "");

      if (path.startsWith("rpc/")) {
        const fn = path.slice(4);
        if (!NAME.test(fn)) return reply(404);
        const names = Object.keys(body ?? {});
        if (!names.every((n) => NAME.test(n))) return reply(400);
        const args = names.map((n, i) => `${n} => $${i + 1}`).join(", ");
        const values = names.map((n) => body[n]);
        if (fn === "leash_rate_limit") return reply(200, (await db.query(`select * from public.${fn}(${args})`, values)).rows);
        const r = await db.query<{ r: unknown }>(`select public.${fn}(${args}) as r`, values);
        return fn === "leash_cleanup" ? reply(204) : reply(200, r.rows[0].r);
      }

      const table = path;
      if (!NAME.test(table)) return reply(404);
      const where: string[] = [];
      const values: unknown[] = [];
      for (const [k, v] of url.searchParams) {
        if (RESERVED.has(k)) continue;
        const [op, ...rest] = v.split(".");
        if (!NAME.test(k) || !OPS[op]) return reply(400, { message: `unsupported filter ${k}=${v}` });
        values.push(rest.join("."));
        where.push(`"${k}" ${OPS[op]} $${values.length}`);
      }
      const whereSql = where.length ? ` where ${where.join(" and ")}` : "";

      if (req.method === "GET") {
        const cols = (url.searchParams.get("select") ?? "*").split(",")
          .map((c) => (c === "*" ? c : NAME.test(c) ? `"${c}"` : "null")).join(", ");
        const order = (url.searchParams.get("order") ?? "").split(",").filter(Boolean)
          .map((o) => { const [c, d] = o.split("."); return `"${c.replace(/[^a-z_]/g, "")}" ${d === "desc" ? "desc" : "asc"}`; }).join(", ");
        const limit = Math.min(1000, Number(url.searchParams.get("limit") ?? 1000));
        const sql = `select ${cols} from public.${table}${whereSql}${order ? ` order by ${order}` : ""} limit ${limit}`;
        return reply(200, (await db.query(sql, values)).rows);
      }
      if (req.method === "DELETE") {
        const r = await db.query(`delete from public.${table}${whereSql} returning *`, values);
        return prefer.includes("return=representation") ? reply(200, r.rows) : reply(204);
      }
      if (req.method === "POST") {
        const rows = Array.isArray(body) ? body : [body];
        const shape = (r: object) => Object.keys(r).sort().join(",");
        if (rows.some((r) => shape(r) !== shape(rows[0]))) return reply(400, { code: "PGRST102", message: "All object keys must match" });
        for (const row of rows) {
          const cols = Object.keys(row).filter((c) => NAME.test(c));
          const params = cols.map((_, i) => `$${i + 1}`).join(", ");
          const conflict = url.searchParams.get("on_conflict");
          let tail = "";
          if (conflict && prefer.includes("resolution=ignore-duplicates")) tail = ` on conflict (${conflict}) do nothing`;
          if (conflict && prefer.includes("resolution=merge-duplicates")) {
            tail = ` on conflict (${conflict}) do update set ${cols.map((c) => `"${c}" = excluded."${c}"`).join(", ")}`;
          }
          await db.query(`insert into public.${table} (${cols.map((c) => `"${c}"`).join(", ")}) values (${params})${tail}`, cols.map((c) => row[c]));
        }
        return reply(201);
      }
      reply(405);
    } catch (err) {
      reply(400, { message: err instanceof Error ? err.message : String(err) });
    }
  }).listen(PORT, "127.0.0.1", () => console.log(`mock Supabase on http://127.0.0.1:${PORT}`));
}

main();

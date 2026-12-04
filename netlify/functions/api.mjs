// Gap & Gain – Netlify Function
// Handles the page's /api/* calls so the NEOVAL key never reaches the browser:
//   GET  /api/health   is live data configured
//   POST /api/series   monthly price history for one suburb (SA2) and its district (SA3)
//   POST /api/alts     nearby Buy suburbs where the gap has narrowed most
//   POST /api/opps     ranked suburb pairs for the prospecting table
//
// Set in Netlify: Site configuration > Environment variables (mark as secret)
//   NEOVAL_API_KEY   required. The same key as the Lease Renewal site works.
//
// The browser never sends SQL. Every query is built here from validated parameters.

const NEOVAL = "https://api.neoval.dev/v0/query";
const BEDS = { HOUSE: ["ALL", "2", "3", "4", "5+"], UNIT: ["ALL", "1", "2", "3", "4+"] };
const LM = "WITH lm AS (SELECT date_trunc('month', max(period)+INTERVAL 7 DAY) cut, max(period) mx FROM d_index)";

export default async (request) => {
  const key = String(process.env.NEOVAL_API_KEY || "").trim().replace(/^["']+|["']+$/g, "");
  const url = new URL(request.url);
  try {
    if (url.pathname === "/api/health" && request.method === "GET") return json({ neoval: !!key });
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
    const body = await readBody(request);
    const run = (sql) => nq(key, sql);
    switch (url.pathname) {
      case "/api/series": return json({ rows: await run(seriesSql(body)) });
      case "/api/alts":   return json({ rows: await run(altsSql(body)) });
      case "/api/opps":   return json({ rows: await run(oppsSql(body)) });
    }
    return json({ error: "Not found" }, 404);
  } catch (e) {
    const status = e.status || 500;
    return json({ error: status < 500 || e.public ? e.message : "Upstream error" }, status);
  }
};

export const config = { path: "/api/*" };

/* ---------------- helpers ---------------- */
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const bad = (m) => Object.assign(new Error(m), { status: 400 });
async function readBody(req) {
  const t = await req.text();
  if (t.length > 20000) throw bad("Request too large");
  try { return JSON.parse(t || "{}"); } catch { throw bad("Invalid JSON"); }
}
const sa2 = (v) => { if (typeof v !== "string" || !/^\d{9}$/.test(v)) throw bad("Invalid suburb code"); return v; };
const sa3 = (v) => { if (typeof v !== "string" || !/^\d{5}$/.test(v)) throw bad("Invalid district code"); return v; };
const type = (v) => { if (!BEDS[v]) throw bad("Invalid property type"); return v; };
const beds = (t, v) => { if (!BEDS[t].includes(v)) throw bad("Invalid bedrooms"); return v; };
const months = (v) => { const n = Number(v); if (![34, 36, 58, 60, 118, 120].includes(n)) throw bad("Invalid period"); return n; };
const codeList = (a, check, max = 200) => {
  if (!Array.isArray(a) || !a.length || a.length > max) throw bad("Invalid suburb list");
  return a.map(check).map((c) => `'${c}'`).join(",");
};

async function nq(key, sql, tries = 2) {
  if (!key) throw Object.assign(new Error("NEOVAL not configured"), { status: 503, public: true });
  const r = await fetch(NEOVAL, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/sql", Accept: "application/json" },
    body: sql,
  });
  if ((r.status === 408 || r.status >= 500) && tries > 1) { await new Promise((s) => setTimeout(s, 700)); return nq(key, sql, tries - 1); }
  if (r.status === 408) throw Object.assign(new Error("Query took too long"), { status: 504, public: true });
  if (!r.ok) throw Object.assign(new Error(`NEOVAL ${r.status}`), { status: 502, public: true });
  const d = await r.json();
  return Array.isArray(d) ? d : Array.isArray(d.result) ? d.result : [];
}

/* ---------------- queries (mirror the page's own SQL) ---------------- */
function seriesSql(b) {
  const code = sa2(b.code), d = sa3(b.d), t = type(b.type), bd = beds(t, b.beds);
  const bl = bd === "ALL" ? "'ALL'" : `'ALL','${bd}'`;
  return `${LM}
SELECT rt, b, ms, vs, (SELECT strftime(mx,'%Y-%m-%d') FROM lm) mx FROM (
 SELECT region_type_code rt, bedrooms b, list(strftime(mo,'%Y-%m') ORDER BY mo) ms, list(v ORDER BY mo) vs FROM (
  SELECT region_type_code, bedrooms, date_trunc('month',period) mo, round(avg(median)) v FROM d_index, lm
  WHERE ((region_type_code='SA2' AND region_code='${code}') OR (region_type_code='SA3' AND region_code='${d}'))
   AND property_type='${t}' AND bedrooms IN (${bl}) AND period < lm.cut GROUP BY 1,2,3) GROUP BY 1,2)`;
}

function altsSql(b) {
  const level = b.level === "SA3" ? "SA3" : b.level === "SA2" ? "SA2" : (() => { throw bad("Invalid level"); })();
  const code = level === "SA2" ? sa2(b.code) : sa3(b.code);
  const sT = type(b.sType), sB = beds(sT, b.sBeds), bT = type(b.bType);
  const n = months(b.n), f = Number(b.f);
  if (!(f > 0.05 && f < 20)) throw bad("Invalid scale");
  const cands = codeList(b.cands, sa2, 80);
  return `${LM},
s AS (SELECT date_trunc('month',period) mo, avg(median) v FROM d_index, lm WHERE region_type_code='${level}' AND region_code='${code}' AND property_type='${sT}' AND bedrooms='${sB}' AND period>=lm.cut - INTERVAL ${n} MONTH AND period<lm.cut GROUP BY 1),
m AS (SELECT region_code c, date_trunc('month',period) mo, avg(median) v FROM d_index, lm WHERE region_type_code='SA2' AND property_type='${bT}' AND bedrooms='ALL' AND region_code IN (${cands}) AND period>=lm.cut - INTERVAL ${n} MONTH AND period<lm.cut GROUP BY 1,2),
p AS (SELECT m.c, m.mo, m.v - s.v*${f.toFixed(6)} g FROM m JOIN s USING (mo)),
a AS (SELECT c, max(g) pk, arg_max(mo,g) pkm, min(g) lo, arg_max(g,mo) nw, count(*) k FROM p GROUP BY 1)
SELECT c, round(pk) pk, strftime(pkm,'%Y-%m') pkm, round(nw) nw, round(lo) lo FROM a WHERE nw>0 AND k>=${n - 2} AND pk>nw ORDER BY (pk-nw)/pk DESC LIMIT 3`;
}

function oppsSql(b) {
  const t = type(b.type), n = months(b.n);
  const sc = codeList(b.sc, sa2), bc = codeList(b.bc, sa2);
  const all = [...new Set([...b.sc, ...b.bc])].map((c) => `'${sa2(c)}'`).join(",");
  const sort = b.sort === "p" ? "(pk-nw)/pk" : "pk-nw";
  const low = b.low ? "AND nw <= lo + 0.2*(pk-lo)" : "";
  return `${LM},
m AS (SELECT region_code c, date_trunc('month',period) mo, avg(median) v FROM d_index, lm WHERE region_type_code='SA2' AND property_type='${t}' AND bedrooms='ALL' AND region_code IN (${all}) AND period>=lm.cut - INTERVAL ${n} MONTH AND period<lm.cut GROUP BY 1,2),
p AS (SELECT s.c sc, b.c bc, s.mo, b.v - s.v g FROM m s JOIN m b ON s.mo=b.mo AND s.c<>b.c WHERE s.c IN (${sc}) AND b.c IN (${bc})),
a AS (SELECT sc, bc, max(g) pk, arg_max(mo,g) pkm, min(g) lo, arg_max(g,mo) nw, count(*) k FROM p GROUP BY 1,2)
SELECT sc, bc, round(pk) pk, strftime(pkm,'%Y-%m') pkm, round(nw) nw, round(lo) lo, round(pk-nw) d, round(100*(pk-nw)/pk,1) pc FROM a
WHERE nw>0 AND k>=${n - 2} AND pk>nw ${low} ORDER BY ${sort} DESC LIMIT 60`;
}

export { seriesSql, altsSql, oppsSql };

// Gap & Gain – password gate (Netlify Edge Function)
// Every request (page, /api/*, the PDF) passes through here first.
// Set SITE_PASSWORD in Netlify: Site configuration > Environment variables (mark as secret).
// Changing the password signs everyone out. With no SITE_PASSWORD set, the site stays locked.

const COOKIE = "gg_auth";
const DAYS = 30;

export default async (request, context) => {
  const url = new URL(request.url);
  const pw = (Netlify.env.get("SITE_PASSWORD") || "").trim();

  if (url.pathname === "/__logout") {
    return new Response(null, { status: 303, headers: { Location: "/", "Set-Cookie": `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` } });
  }
  if (!pw) return page("This site’s password hasn’t been set up yet.", 503, false);

  const token = await sign(pw);

  if (url.pathname === "/__login" && request.method === "POST") {
    const form = await request.formData().catch(() => null);
    const given = String((form && form.get("password")) || "");
    if (given.length && safeEqual(await sign(given), token)) {
      return new Response(null, { status: 303, headers: {
        Location: "/",
        "Set-Cookie": `${COOKIE}=${token}; Path=/; Max-Age=${DAYS * 86400}; HttpOnly; Secure; SameSite=Lax`,
        "Cache-Control": "no-store" } });
    }
    await new Promise((r) => setTimeout(r, 900)); // slow down guessing
    return page("That password didn’t work. Try again.", 401, true);
  }

  const cookie = (request.headers.get("cookie") || "").split(/;\s*/).find((c) => c.startsWith(COOKIE + "="));
  if (cookie && safeEqual(cookie.slice(COOKIE.length + 1), token)) {
    const res = await context.next();
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  }

  if (url.pathname.startsWith("/api/")) {
    return new Response(JSON.stringify({ error: "Sign in required" }), { status: 401, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  }
  return page("", 401, true);
};

export const config = { path: "/*" };

async function sign(value) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(value), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode("gap-and-gain-v1"));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
function page(msg, status, form) {
  const html = `<!DOCTYPE html><html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Gap &amp; Gain | Ray White Canberra</title>
<link href="https://fonts.googleapis.com/css2?family=Lato:wght@300;400;700;900&family=Playfair+Display:wght@400&display=swap" rel="stylesheet">
<style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#ebebec;font:400 15px/1.5 Lato,system-ui,sans-serif;color:#3f3f3f;padding:20px}
.c{background:#fff;border-radius:14px;padding:30px 30px 26px;width:100%;max-width:400px;box-shadow:0 1px 2px rgba(0,0,0,.05);border-top:6px solid #ffe512}
img{width:52px;height:52px;display:block;margin-bottom:16px}h1{font-family:"Playfair Display",Georgia,serif;font-weight:400;font-size:30px;margin:0 0 4px;color:#595959}
p{margin:0 0 18px;color:#595959;font-weight:300}label{display:block;font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#7d7d7d;margin-bottom:4px}
input{width:100%;font:inherit;font-size:16px;padding:11px 12px;border:1px solid #dcdcdd;border-radius:8px}input:focus,button:focus-visible{outline:2px solid #ffe512;outline-offset:1px}
button{margin-top:14px;width:100%;font:inherit;font-weight:900;font-size:15px;padding:12px;border:0;border-radius:999px;background:#3a3a3a;color:#fff;cursor:pointer}
.e{background:#f8e5e3;border-left:5px solid #b3332a;padding:9px 12px;border-radius:8px;font-size:14px;margin-bottom:14px}</style></head>
<body><div class="c"><img src="data:image/jpeg;base64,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" alt="Ray White"><h1>Gap &amp; Gain</h1><p>Ray White Canberra team access.</p>
${msg ? `<div class="e">${msg}</div>` : ""}
${form ? `<form method="post" action="/__login"><label for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" required autofocus><button type="submit">Sign in</button></form>` : ""}
</div></body></html>`;
  return new Response(html, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}

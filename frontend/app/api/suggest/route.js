import { saveSuggestion } from "../../../lib/desktop-suggestions.js";

async function fields(request) {
  const ctype = request.headers.get("content-type") || "";
  if (ctype.includes("json")) {
    const j = await request.json().catch(() => ({}));
    return { title: String(j.title || ""), body: String(j.body || "") };
  }
  const fd = await request.formData();
  return { title: String(fd.get("title") || ""), body: String(fd.get("body") || "") };
}

export async function POST(request) {
  const hook = process.env.SUGGEST_WEBHOOK_URL;
  const local = !hook && process.env.DEFE_SETTINGS_DIR;
  if (!hook && !local) return new Response("suggestions disabled", { status: 503 });
  const expectedOrigin = process.env.SITE_URL;
  if (local && (!expectedOrigin || request.headers.get("origin") !== new URL(expectedOrigin).origin)) {
    return new Response("This request must come from the app.", { status: 403 });
  }
  if (Number(request.headers.get("content-length")) > 36000) return new Response("Suggestion is too long.", { status: 413 });
  const raw = await fields(request).catch(() => null);
  if (!raw) return new Response("Invalid suggestion.", { status: 400 });
  const title = raw.title.trim().slice(0, 256);
  const body = raw.body.trim().slice(0, 4096);
  if (!body) return new Response("body required", { status: 400 });
  if (local) {
    await saveSuggestion(local, { title, body, created: new Date().toISOString() });
  } else {
    const embed = { description: body };
    if (title) embed.title = title;
    const r = await fetch(hook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ embeds: [embed] }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) return new Response("failed", { status: 502 });
  }
  if ((request.headers.get("content-type") || "").includes("json")) {
    return Response.json({ ok: true });
  }
  return Response.redirect(new URL("/suggest?ok=1", local ? expectedOrigin : request.url), 303);
}

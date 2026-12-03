/* Hàm AI cho app Kĩ Sư Cơ Thể trên Netlify.
   Khóa AI đặt trong Netlify: Site configuration > Environment variables
   - GEMINI_API_KEY  (khuyên dùng, lấy miễn phí ở aistudio.google.com)
   - hoặc ANTHROPIC_API_KEY (Claude, trả phí)
   Có thể đổi mô hình bằng GEMINI_MODEL / ANTHROPIC_MODEL. */
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const ANTHROPIC_MODEL = process.env.ANTHROPIC_MODEL || "claude-haiku-5-5";
const hits = new Map(); /* giới hạn đơn giản: 30 lượt/phút mỗi máy */

function tooMany(ip){
  const now = Date.now(), a = (hits.get(ip) || []).filter(t => now - t < 60000);
  a.push(now); hits.set(ip, a); return a.length > 30;
}

async function gemini(messages, images){
  const contents = messages.map(m => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: String(m.content) }] }));
  while (contents.length && contents[0].role !== "user") contents.shift();
  const last = contents[contents.length - 1];
  if (images.length) last.parts = [...images.map(d => ({ inline_data: { mime_type: "image/jpeg", data: d } })), ...last.parts];
  const key = (process.env.GEMINI_API_KEY || "").trim().replace(/^["']|["']$/g, "");
  const base = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
  const body = JSON.stringify({ contents, generationConfig: { temperature: 0.4, maxOutputTokens: 1024 } });
  const tries = [
    () => fetch(base, { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key }, body }),
    () => fetch(base + "?key=" + encodeURIComponent(key), { method: "POST", headers: { "Content-Type": "application/json" }, body }),
    () => fetch(base, { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + key }, body })
  ];
  let r;
  for (const t of tries) { r = await t(); if (r.status !== 400 && r.status !== 401 && r.status !== 403) break; }
  if (r.status === 429) return { status: 429 };
  const j = await r.json();
  if (!r.ok) return { status: 502, error: j?.error?.message || "Gemini error" };
  const text = (j.candidates?.[0]?.content?.parts || []).map(p => p.text || "").join("");
  return { status: 200, text };
}

async function claude(messages, images){
  const msgs = messages.map(m => ({ role: m.role === "assistant" ? "assistant" : "user", content: [{ type: "text", text: String(m.content) }] }));
  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  const last = msgs[msgs.length - 1];
  if (images.length) last.content = [...images.map(d => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: d } })), ...last.content];
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: ANTHROPIC_MODEL, max_tokens: 1024, messages: msgs })
  });
  if (r.status === 429) return { status: 429 };
  const j = await r.json();
  if (!r.ok) return { status: 502, error: j?.error?.message || "Claude error" };
  return { status: 200, text: (j.content || []).map(b => b.text || "").join("") };
}

export default async (req, context) => {
  const hasKey = !!(process.env.GEMINI_API_KEY || process.env.ANTHROPIC_API_KEY);
  if (req.method === "GET") return Response.json({ ok: hasKey, images: hasKey, provider: process.env.GEMINI_API_KEY ? "gemini" : (process.env.ANTHROPIC_API_KEY ? "claude" : "none"), keyInfo: (() => { const k = (process.env.GEMINI_API_KEY || "").trim(); return k ? k.slice(0, 3) + "…(" + k.length + " ký tự)" : ""; })() });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!hasKey) return Response.json({ error: "Chưa đặt khóa AI trên Netlify" }, { status: 500 });
  const ip = context?.ip || req.headers.get("x-nf-client-connection-ip") || "x";
  if (tooMany(ip)) return Response.json({ error: "rate" }, { status: 429 });
  let body; try { body = await req.json(); } catch { return Response.json({ error: "bad json" }, { status: 400 }); }
  const messages = Array.isArray(body.messages) ? body.messages.slice(-10) : [];
  const images = Array.isArray(body.images) ? body.images.slice(0, 2) : [];
  if (!messages.length) return Response.json({ error: "no messages" }, { status: 400 });
  try {
    const out = process.env.GEMINI_API_KEY ? await gemini(messages, images) : await claude(messages, images);
    if (out.status !== 200) return Response.json({ error: out.error || "busy" }, { status: out.status });
    return Response.json({ text: out.text });
  } catch (e) {
    return Response.json({ error: String(e?.message || e) }, { status: 502 });
  }
};

export const config = { path: "/api/ai" };

// Cloudflare Worker: serves the built app (static assets) and one API route that
// reads Hobbs and Tach totals from a photo of the EIS "Aircraft Timers" page.
// The vision model runs on Workers AI through the AI binding, so no API key exists anywhere.

const MODELS = ['@cf/meta/llama-4-scout-17b-16e-instruct', '@cf/mistralai/mistral-small-3.1-24b-instruct'];
const MAX_IMAGE_BYTES = 4_000_000; // base64 data URL length cap (the client sends ~300 KB)

const PROMPT = `This photo shows an aircraft engine monitor (EIS) displaying an "Aircraft Timers" page.
It has a table with columns "Total" and "Current Flight", and rows "Flight HRS", "HOBBS HRS" and "TACH HRS".
Read the numbers exactly as displayed, including the decimal point. Ignore everything else on the screen.
Reply with only this JSON and nothing else:
{"hobbs_total": number|null, "tach_total": number|null, "flight_total": number|null,
 "hobbs_current": number|null, "tach_current": number|null}
Use null for any value you cannot read clearly. If the photo does not show this page, reply with all nulls.`;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/read-timers') {
      if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
      return readTimers(request, env);
    }
    return env.ASSETS.fetch(request);
  },
};

// Only signed-in app users may call the model: check the Supabase access token.
async function signedIn(request, env) {
  const auth = request.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ') || !env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) return false;
  const r = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { authorization: auth, apikey: env.SUPABASE_PUBLISHABLE_KEY },
  });
  return r.ok;
}

async function readTimers(request, env) {
  if (!(await signedIn(request, env))) return json({ error: 'Please sign in again' }, 401);

  let image;
  try {
    ({ image } = await request.json());
  } catch {
    return json({ error: 'Bad request' }, 400);
  }
  if (typeof image !== 'string' || !/^data:image\/(jpeg|png|webp);base64,/.test(image) || image.length > MAX_IMAGE_BYTES)
    return json({ error: 'Send a JPEG, PNG or WebP photo' }, 400);

  let lastError = 'No reading';
  for (const model of MODELS) {
    try {
      const out = await env.AI.run(model, {
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: PROMPT },
              { type: 'image_url', image_url: { url: image } },
            ],
          },
        ],
        max_tokens: 200,
        temperature: 0,
      });
      const reading = parseReading(out?.response);
      if (reading && (reading.hobbs != null || reading.tach != null)) return json({ ...reading, model });
      lastError = 'Could not find the Hobbs or Tach numbers';
    } catch (e) {
      lastError = String(e?.message || e);
    }
  }
  return json({ error: lastError }, 422);
}

// Accepts the model's reply (object or text, maybe wrapped in prose or code fences).
export function parseReading(resp) {
  let obj = resp;
  if (typeof resp === 'string') {
    const m = resp.match(/\{[\s\S]*\}/);
    if (!m) return null;
    try {
      obj = JSON.parse(m[0]);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object') return null;
  const n = (v) => {
    if (v == null || v === '') return null;
    const x = Number(String(v).replace(/[^\d.]/g, ''));
    return Number.isFinite(x) && x >= 0 && x < 100000 ? Math.round(x * 10) / 10 : null;
  };
  return {
    hobbs: n(obj.hobbs_total),
    tach: n(obj.tach_total),
    flight: n(obj.flight_total),
    hobbs_current: n(obj.hobbs_current),
    tach_current: n(obj.tach_current),
  };
}

// Netlify Function: dishes — 從店家「菜單照片 + Google 評論」整理推薦菜色
// 回傳中/英/日/泰四語菜名；價格優先讀菜單照（priceSrc:'menu'），其次評論明講（'review'）
// Model: claude-haiku-4-5-20251001（支援視覺；想更聰明可換 'claude-sonnet-4-6'，成本較高）
const MODEL = 'claude-haiku-4-5-20251001';

const LANG_NAME = {
  'zh-TW': 'Traditional Chinese (Taiwan)',
  'en':    'English',
  'ja':    'Japanese',
  'th':    'Thai',
};

function safePhotoUrl(u) {
  try {
    const p = new URL(String(u));
    if (p.protocol !== 'https:') return null;
    const h = p.hostname;
    if (h.endsWith('.googleusercontent.com') || h.endsWith('.ggpht.com') || h === 'lh3.googleusercontent.com') return p.href;
    return null;
  } catch { return null; }
}

exports.handler = async (event) => {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Content-Type': 'application/json',
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers, body: '' };
  if (event.httpMethod !== 'POST')    return { statusCode: 405, headers, body: JSON.stringify({ error: 'method_not_allowed' }) };

  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return { statusCode: 500, headers, body: JSON.stringify({ error: 'missing_api_key' }) };

  let body;
  try { body = JSON.parse(event.body || '{}'); }
  catch { return { statusCode: 400, headers, body: JSON.stringify({ error: 'bad_json' }) }; }

  const name    = String(body.name || '').slice(0, 120);
  const uiLang  = LANG_NAME[body.uiLang] || 'Traditional Chinese (Taiwan)';
  const reviews = Array.isArray(body.reviews)
    ? body.reviews.slice(0, 5).map(r => String(r).replace(/\s+/g, ' ').trim().slice(0, 500)).filter(Boolean)
    : [];
  const photos = Array.isArray(body.photoUrls)
    ? body.photoUrls.map(safePhotoUrl).filter(Boolean).slice(0, 6)
    : [];
  if (!reviews.length && !photos.length) {
    return { statusCode: 200, headers, body: JSON.stringify({ dishes: [] }) };
  }

  const system = `You extract recommended dishes for a restaurant from (a) its photos — some may show a menu or price board — and (b) customer reviews.
Reply with ONLY minified JSON, no markdown fences: {"dishes":[{"zh":"","en":"","ja":"","th":"","price":"","priceSrc":"","why":""}]}
Rules:
- First scan the photos for menu / price-board images. Menu photos are the authoritative source for dish names and prices.
- Pick up to 6 dishes total. Prioritize (1) dishes praised or recommended in the reviews; if fewer than 6, add (2) signature items clearly visible on the menu.
- zh = Traditional Chinese (Taiwan), en = English, ja = Japanese, th = Thai. Give the natural, common name a diner could point to when ordering; for well-known local dishes use the established name in each language (a short transliteration plus gloss is fine, e.g. ja "ルーローハン（魯肉飯）").
- "price": the exact price if readable on a menu photo — copy the digits exactly and add the currency symbol the menu implies (NT$, ¥, ฿, $ …). Otherwise a price explicitly stated in a review. Otherwise "". NEVER estimate; if the menu text is blurry or unreadable, leave "".
- "priceSrc": "menu" if the price was read from a menu photo, "review" if it came from a review, "" if no price.
- "why": one short phrase (max ~50 characters) in ${uiLang} — what reviewers said about it; for menu-only items a very short descriptor or "".
- If no dishes can be found in either source, return {"dishes":[]}.`;

  const user = `Restaurant: ${name}\nReviews:\n` +
    (reviews.length ? reviews.map((r, i) => `${i + 1}. ${r}`).join('\n') : '(none)');

  const content = [
    ...photos.map(u => ({ type: 'image', source: { type: 'url', url: u } })),
    { type: 'text', text: user },
  ];

  try {
    const rsp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: 1500, temperature: 0.2, system, messages: [{ role: 'user', content }] }),
    });
    if (!rsp.ok) {
      const t = await rsp.text();
      return { statusCode: 502, headers, body: JSON.stringify({ error: 'anthropic_' + rsp.status, detail: t.slice(0, 300) }) };
    }
    const data = await rsp.json();
    const txt = (data.content || []).map(c => c.text || '').join('').trim()
      .replace(/^```json\s*/i, '').replace(/^```\s*/, '').replace(/```\s*$/, '').trim();
    let out;
    try { out = JSON.parse(txt); }
    catch { return { statusCode: 502, headers, body: JSON.stringify({ error: 'bad_model_json' }) }; }
    const dishes = Array.isArray(out.dishes) ? out.dishes.slice(0, 6).map(d => ({
      zh:       String(d.zh    || '').slice(0, 60),
      en:       String(d.en    || '').slice(0, 80),
      ja:       String(d.ja    || '').slice(0, 60),
      th:       String(d.th    || '').slice(0, 80),
      price:    String(d.price || '').slice(0, 20),
      priceSrc: (d.priceSrc === 'menu' || d.priceSrc === 'review') ? d.priceSrc : '',
      why:      String(d.why   || '').slice(0, 80),
    })) : [];
    return { statusCode: 200, headers, body: JSON.stringify({ dishes }) };
  } catch (e) {
    return { statusCode: 502, headers, body: JSON.stringify({ error: 'fetch_failed' }) };
  }
};

// Netlify Function: dishes — 從 Google 評論整理「推薦菜色」，回傳中/英/日/泰四語菜名
// Model: claude-haiku-4-5-20251001（想要更聰明可換 'claude-sonnet-4-6'，成本較高）
const MODEL = 'claude-haiku-4-5-20251001';

const LANG_NAME = {
  'zh-TW': 'Traditional Chinese (Taiwan)',
  'en':    'English',
  'ja':    'Japanese',
  'th':    'Thai',
};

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
  if (!reviews.length) return { statusCode: 200, headers, body: JSON.stringify({ dishes: [] }) };

  const system = `You extract recommended dishes from restaurant reviews.
Reply with ONLY minified JSON, no markdown fences: {"dishes":[{"zh":"","en":"","ja":"","th":"","why":""}]}
Rules:
- Include only actual menu items that reviewers praise or recommend. Ignore generic praise ("food was great"), service comments, and complaints.
- Max 6 dishes, ordered by how strongly and how often they are praised. Merge duplicates of the same dish.
- zh = Traditional Chinese (Taiwan), en = English, ja = Japanese, th = Thai. Give the natural, common name a diner could point to when ordering; for well-known local dishes use the established name in each language (a short transliteration plus gloss is fine, e.g. ja "ルーローハン（魯肉飯）").
- "why": one short phrase (max ~50 characters) in ${uiLang}, summarizing what reviewers said about that dish.
- If the reviews mention no specific dishes, return {"dishes":[]}.`;

  const user = `Restaurant: ${name}\nReviews:\n` + reviews.map((r, i) => `${i + 1}. ${r}`).join('\n');

  try {
    const rsp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: 1200, temperature: 0.2, system, messages: [{ role: 'user', content: user }] }),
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
      zh:  String(d.zh  || '').slice(0, 60),
      en:  String(d.en  || '').slice(0, 80),
      ja:  String(d.ja  || '').slice(0, 60),
      th:  String(d.th  || '').slice(0, 80),
      why: String(d.why || '').slice(0, 80),
    })) : [];
    return { statusCode: 200, headers, body: JSON.stringify({ dishes }) };
  } catch (e) {
    return { statusCode: 502, headers, body: JSON.stringify({ error: 'fetch_failed' }) };
  }
};

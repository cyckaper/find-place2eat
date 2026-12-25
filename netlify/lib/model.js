// 兩支函式（配對餐廳、推薦菜色）都用這一份設定，要換模型改這裡就好。
// 模型會退役：cyc-hub 的每日檢查會在排定退役前自動換成同級的新模型。
// THINKING 的寫法跟著模型走，每個模型接受的值不同（對照表在 cyc-hub 的 security/MODELS.md）。
const MODEL = 'claude-haiku-5-5';               // 看得懂照片，便宜又快
const THINKING = { type: 'disabled' };          // 不先思考

// 從模型的回答裡取出 JSON：從每一個 { 開始試著讀出一個完整的物件，取最後一個讀得出來的。
// 模型偶爾會在 JSON 前後多寫幾個字，直接 JSON.parse 整段會失敗。
function readJson(text) {
  const s = String(text || '');
  let last = null;
  for (let i = s.indexOf('{'); i >= 0; ) {
    let depth = 0, str = false, esc = false, end = -1;
    for (let k = i; k < s.length; k++) {
      const c = s[k];
      if (str) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') str = false; }
      else if (c === '"') str = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) { end = k; break; }
    }
    let next = i + 1;
    if (end > 0) { try { last = JSON.parse(s.slice(i, end + 1)); next = end + 1; } catch { /* 不是 JSON，往後找 */ } }
    i = s.indexOf('{', next);
  }
  return last;
}

module.exports = { MODEL, THINKING, readJson };

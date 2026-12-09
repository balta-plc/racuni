'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
const CATS = ['Hrana i piće','Elektronika','Dom i vrt','Odjeća i obuća','Zdravlje','Gorivo i auto','Restoran i kafić','Putovanja','Ostalo'];
const ICON = {'Hrana i piće':'🛒','Elektronika':'💻','Dom i vrt':'🏠','Odjeća i obuća':'👕','Zdravlje':'💊','Gorivo i auto':'⛽','Restoran i kafić':'🍽️','Putovanja':'✈️','Ostalo':'🧾'};
const WAR = [[0,'Nema garancije'],[6,'6 mjeseci'],[12,'1 godina'],[24,'2 godine (zakonski minimum u EU)'],[36,'3 godine'],[60,'5 godina'],[120,'10 godina']];
const LANGS = [['slv+eng','Slovenski (+ engleski)'],['hrv+eng','Hrvatski / bosanski (+ engleski)'],['eng','Engleski']];
const TESS = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';

/* ---------- pohrana (IndexedDB) ---------- */
let dbp;
const idb = () => dbp = dbp || new Promise((ok, no) => {
  const r = indexedDB.open('racuni', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('img'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const DB = {
  async get(st, k) { const db = await idb(); return new Promise((ok, no) => { const q = db.transaction(st).objectStore(st).get(k); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }); },
  async set(st, k, v) { const db = await idb(); return new Promise((ok, no) => { const t = db.transaction(st, 'readwrite'); t.objectStore(st).put(v, k); t.oncomplete = ok; t.onerror = () => no(t.error); }); },
  async del(st, k) { const db = await idb(); return new Promise((ok, no) => { const t = db.transaction(st, 'readwrite'); t.objectStore(st).delete(k); t.oncomplete = ok; t.onerror = () => no(t.error); }); },
  async clear(st) { const db = await idb(); return new Promise((ok, no) => { const t = db.transaction(st, 'readwrite'); t.objectStore(st).clear(); t.oncomplete = ok; t.onerror = () => no(t.error); }); }
};
let S = {receipts:[], prefs:{lang:'slv+eng'}}, saveT;
function save() { clearTimeout(saveT); saveT = setTimeout(flush, 150); }
function flush() { clearTimeout(saveT); return DB.set('kv', 'state', JSON.parse(JSON.stringify(S))).catch(() => toast('Spremanje nije uspjelo')); }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
function normalize(s) {
  s = s && typeof s === 'object' ? s : {};
  return {receipts:Array.isArray(s.receipts) ? s.receipts : [], prefs:{lang:'slv+eng', ...(s.prefs || {})}};
}
const ui = {tab:'list', id:null, q:'', cf:'all', month:null};

/* ---------- pomoćne ---------- */
function toast(t, ms = 2600) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => el.hidden = true, ms); }
function modal(html, full) { const m = $('#modal'); m.className = full ? 'full' : ''; m.innerHTML = '<div class="sheet">' + html + '</div>'; m.hidden = false; }
function closeModal() { const m = $('#modal'); m.hidden = true; m.innerHTML = ''; m.className = ''; }
const rec = id => S.receipts.find(r => r.id === id);
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const today = () => ymd(new Date());
const fmtDate = s => { if (!s) return 'bez datuma'; const [y, m, d] = s.split('-'); return `${+d}.${+m}.${y}`; };
const num2 = v => { const [i, f] = Math.abs(v).toFixed(2).split('.'); return (v < 0 ? '-' : '') + i.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + f; };
const money = (v, c = 'EUR') => (v == null || isNaN(v) ? '—' : num2(v)) + (c === 'EUR' ? ' €' : ' ' + c);
function addMonths(s, n) { const [y, m, d] = s.split('-').map(Number); const dt = new Date(y, m - 1 + n, d); if (dt.getDate() !== d) dt.setDate(0); return ymd(dt); }
const warEnd = r => r.war > 0 && r.date ? addMonths(r.date, r.war) : null;
const daysTo = s => Math.round((new Date(s + 'T00:00:00') - new Date(today() + 'T00:00:00')) / 86400000);
function warBadge(r) {
  const e = warEnd(r); if (!e) return '';
  const n = daysTo(e);
  if (n < 0) return `<span class="pill bad">garancija istekla</span>`;
  if (n <= 30) return `<span class="pill warn">garancija ističe za ${n} d</span>`;
  return `<span class="pill ok">🛡 do ${fmtDate(e)}</span>`;
}

/* ---------- prepoznavanje teksta računa ---------- */
const norm = s => String(s).toLowerCase().replace(/[čć]/g, 'c').replace(/š/g, 's').replace(/ž/g, 'z').replace(/đ/g, 'd');
const STORES = [['mercator','Mercator','Hrana i piće'],['\\bspar\\b|interspar|eurospar','Spar','Hrana i piće'],['hofer','Hofer','Hrana i piće'],['\\blidl','Lidl','Hrana i piće'],['\\btus\\b|tus d\\.?o\\.?o','Tuš','Hrana i piće'],['leclerc','E.Leclerc','Hrana i piće'],['mueller|\\bmuller','Müller','Dom i vrt'],['drogerie markt|\\bdm\\b','dm','Zdravlje'],['bauhaus','Bauhaus','Dom i vrt'],['\\bobi\\b','OBI','Dom i vrt'],['merkur','Merkur','Dom i vrt'],['media ?markt','MediaMarkt','Elektronika'],['harvey norman','Harvey Norman','Elektronika'],['big bang','Big Bang','Elektronika'],['gigatron','Gigatron','Elektronika'],['amazon','Amazon','Elektronika'],['ikea','IKEA','Dom i vrt'],['decathlon','Decathlon','Odjeća i obuća'],['petrol','Petrol','Gorivo i auto'],['\\bomv\\b','OMV','Gorivo i auto'],['\\bshell\\b','Shell','Gorivo i auto'],['\\bmol\\b','MOL','Gorivo i auto'],['lekarna|apoteka|\\bbenu\\b|pharmacy','Ljekarna','Zdravlje'],['\\bzara\\b','Zara','Odjeća i obuća'],['h&m|h & m','H&M','Odjeća i obuća'],['deichmann','Deichmann','Odjeća i obuća'],['pepco','Pepco','Odjeća i obuća'],['jysk','JYSK','Dom i vrt'],['\\btedi\\b','Tedi','Dom i vrt'],['\\bkik\\b','KiK','Odjeća i obuća']];
const CATKW = [['Restoran i kafić', /restavracij|restoran|gostiln|kavarn|pizzer|caffe|cafe\b|kafic|bistro|konoba/], ['Gorivo i auto', /gorivo|bencin|dizel|diesel|\bbmb\b|autopralnic|vulkanizer/], ['Zdravlje', /lekarna|apoteka|ljekarna|zdravil|pharm/], ['Elektronika', /televizor|\btv\b|telefon|laptop|racunalnik|slusalk|polnilec|monitor|tablic|kamera|pralni|sesalnik|hladilnik|stedilnik|kavni aparat|mikser|likalnik|usb|hdmi/], ['Dom i vrt', /vijak|barva|svetilk|orodje|vrt|cvetlic|posteljnin|brusilk|vrtalni/], ['Odjeća i obuća', /majica|hlace|jakna|cevlji|obutev|obleka|trenirka/], ['Putovanja', /hotel|letal|avion|karta|vozovnic|nocitev/]];
const DURABLE = /televizor|\btv\b|telefon|mobitel|laptop|racunalnik|monitor|tablic|slusalk|kamera|pralni|susilni|pomivaln|sesalnik|hladilnik|zamrzoval|stedilnik|pecica|kavni aparat|mikser|likalnik|fen\b|brivnik|vrtalni|brusilk|kolo\b|bicikl|ura\b|ure\b|kosilnica/;
const toNum = s => { s = String(s).replace(/\s/g, ''); const c = s.lastIndexOf(','), d = s.lastIndexOf('.'); if (c > -1 && d > -1) s = c > d ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, ''); else if (c > -1) s = s.replace(',', '.'); return parseFloat(s); };
const AMT = /(\d{1,3}(?:[ .]\d{3})*[,.]\d{2}|\d+[,.]\d{2})(?!\d)/g;
function findDate(text) {
  const now = new Date(), ok = (y, m, d) => y >= 2000 && y <= now.getFullYear() + 1 && m >= 1 && m <= 12 && d >= 1 && d <= 31;
  const cands = [];
  for (const m of text.matchAll(/(\d{4})[.\/-](\d{1,2})[.\/-](\d{1,2})/g)) if (ok(+m[1], +m[2], +m[3])) cands.push(`${m[1]}-${pad(+m[2])}-${pad(+m[3])}`);
  for (const m of text.matchAll(/(\d{1,2})\s?[.\/-]\s?(\d{1,2})\s?[.\/-]\s?(\d{4}|\d{2})(?!\d)/g)) { let y = +m[3]; if (y < 100) y += 2000; if (ok(y, +m[2], +m[1])) cands.push(`${y}-${pad(+m[2])}-${pad(+m[1])}`); }
  return cands[0] || '';
}
function findTotal(lines) {
  const strong = /za\s*pla[cč]ilo|za\s*pla[cč]ati|za\s*platiti|za\s*uplatu|to\s*pay|amount\s*due/i, mid = /\b(skupaj|skupno|ukupno|total|znesek|iznos|suma|zara[cč]unano)\b/i, bad = /ddv|pdv|vat|porez|davek|osnov|brez|popust|prejeto|gotovina|vrnjeno|kusur|povrat|discount/i;
  for (const [kind, isStrong] of [[strong, true], [mid, false]]) {
    const c = [];
    lines.forEach((l, i) => {
      if (!kind.test(l) || (!isStrong && bad.test(l))) return;
      let m = [...l.matchAll(AMT)].map(x => toNum(x[1]));
      if (!m.length && lines[i + 1]) m = [...lines[i + 1].matchAll(AMT)].map(x => toNum(x[1]));
      if (m.length) c.push(m[m.length - 1]);
    });
    if (c.length) return {v:isStrong ? c[c.length - 1] : Math.max(...c), conf:isStrong ? 2 : 1};
  }
  const all = [...lines.join('\n').matchAll(AMT)].map(x => toNum(x[1])).filter(x => x > 0 && x < 100000);
  return all.length ? {v:Math.max(...all), conf:0} : null;
}
function findItems(lines) {
  const skip = /skupaj|ukupno|total|ddv|pdv|vat|gotovina|kartica|vracilo|popust|za\s*pla|kusur|znesek|davek|zaracun|datum|blagajn|racun\b|stevilka|tel\.|davcna/i, out = [];
  lines.forEach(l => {
    if (skip.test(norm(l))) return;
    const m = l.match(/^\s*(.{3,}?)\s+(?:\d+[,.]?\d*\s*[x×*]\s*\d+[,.]\d{2}\s+)?(\d{1,4}[,.]\d{2})\s*[A-Za-z]?\s*$/);
    if (m && /[a-zA-ZčšžČŠŽ]{3}/.test(m[1])) out.push(m[1].trim() + ' — ' + m[2].replace('.', ','));
  });
  return out.slice(0, 80);
}
function parseReceipt(text) {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean), n = norm(text), miss = [];
  let store = '', cat = '';
  for (const [re, name, c] of STORES) if (new RegExp(re, 'i').test(n)) { store = name; cat = c; break; }
  if (!store) {
    const first = lines.slice(0, 8).find(l => (l.match(/[A-Za-zČŠŽčšžĆŽđĐ]/g) || []).length >= 4 && !/\d{3,}/.test(l));
    store = first ? first.replace(/[^\wČŠŽčšžĆćđĐ&.\- ]/g, '').trim().slice(0, 40) : ''; if (!store) miss.push('store');
  }
  if (!cat) for (const [c, re] of CATKW) if (re.test(n)) { cat = c; break; }
  const date = findDate(text); if (!date) miss.push('date');
  const tot = findTotal(lines); if (!tot || tot.conf < 1) miss.push('total');
  const items = findItems(lines);
  const war = DURABLE.test(n) || cat === 'Elektronika' ? 24 : 0;
  return {store, cat:cat || 'Ostalo', date:date || today(), total:tot ? tot.v : null, items:items.join('\n'), war, miss, raw:text};
}

/* ---------- slike i OCR ---------- */
function loadImg(file) {
  return new Promise((ok, no) => { const u = URL.createObjectURL(file), im = new Image(); im.onload = () => { URL.revokeObjectURL(u); ok(im); }; im.onerror = () => { URL.revokeObjectURL(u); no(new Error('img')); }; im.src = u; });
}
function scaled(src, max) { const k = Math.min(1, max / Math.max(src.width, src.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(src.width * k)); c.height = Math.max(1, Math.round(src.height * k)); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return c; }
function prepOCR(src) { // sivi tonovi + razvlačenje kontrasta, da se tekst bolje čita
  const k = Math.min(1, 1800 / src.width, 3200 / src.height), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(src.width * k)); c.height = Math.max(1, Math.round(src.height * k));
  const x = c.getContext('2d'); x.drawImage(src, 0, 0, c.width, c.height);
  const im = x.getImageData(0, 0, c.width, c.height), d = im.data, h = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) { const g = (d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11) | 0; d[i] = g; h[g]++; }
  const tot = d.length / 4; let a = 0, lo = 0, hi = 255, s = 0;
  for (let i = 0; i < 256; i++) { s += h[i]; if (s > tot * .02) { lo = i; break; } }
  s = 0; for (let i = 255; i >= 0; i--) { s += h[i]; if (s > tot * .02) { hi = i; break; } }
  const sc = 255 / Math.max(40, hi - lo);
  for (let i = 0; i < d.length; i += 4) { const v = Math.max(0, Math.min(255, (d[i] - lo) * sc)); d[i] = d[i + 1] = d[i + 2] = v; }
  x.putImageData(im, 0, 0); return c;
}
function prepAdaptive(src) { // uvećanje + lokalni prag: radi i uz sjenke, mutnu sliku i šum
  const k = Math.min(3, 1700 / src.width, 3200 / src.height), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(src.width * k)); c.height = Math.max(1, Math.round(src.height * k));
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height);
  const im = x.getImageData(0, 0, c.width, c.height), d = im.data, w = c.width, h = c.height, g = new Float32Array(w * h);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) g[j] = d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11;
  const I = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) { let row = 0; for (let xx = 0; xx < w; xx++) { row += g[y * w + xx]; I[(y + 1) * (w + 1) + xx + 1] = I[y * (w + 1) + xx + 1] + row; } }
  const r = Math.max(10, Math.round(w / 100));
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let xx = 0; xx < w; xx++) {
      const x0 = Math.max(0, xx - r), x1 = Math.min(w, xx + r + 1);
      const m = (I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
      const v = g[y * w + xx] < m * .92 ? 0 : 255, o = (y * w + xx) * 4; d[o] = d[o + 1] = d[o + 2] = v;
    }
  }
  x.putImageData(im, 0, 0); return c;
}
/* ---------- AI čitanje (Gemini, besplatni nivo; nije obavezno) ---------- */
const GEM = 'https://generativelanguage.googleapis.com/v1beta';
let AI = {on:false, key:'', model:''};
const saveAI = () => DB.set('kv', 'ai', {...AI}).catch(() => {});
function fetchT(u, o = {}, ms = 15000) { const ac = new AbortController(), tm = setTimeout(() => ac.abort(), ms); return fetch(u, {...o, signal:ac.signal}).finally(() => clearTimeout(tm)); }
async function errMsg(r) { let m = ''; try { m = ((await r.json()).error || {}).message || ''; } catch {} return r.status + (m ? ': ' + m.replace(/\s+/g, ' ').slice(0, 140) : ''); }
async function aiModels(force) { // spisak mogućih besplatnih modela, najbolji prvi
  if (AI.models && AI.models.length && !force) return AI.models;
  const r = await fetchT(`${GEM}/models?pageSize=200&key=${encodeURIComponent(AI.key)}`);
  if (!r.ok) throw new Error(r.status === 400 || r.status === 403 ? 'ključ nije prihvaćen (' + await errMsg(r) + ')' : await errMsg(r));
  const names = ((await r.json()).models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace('models/', ''));
  const out = ['gemini-flash-latest', 'gemini-flash-lite-latest'].filter(n => names.includes(n));
  const c = names.filter(n => /^gemini-\d+(\.\d+)?-flash(-lite)?(-\d+)?$/.test(n)).map(n => ({n, v:parseFloat(n.match(/^gemini-(\d+(?:\.\d+)?)/)[1]), lite:/lite/.test(n) ? 1 : 0}));
  c.sort((a, b) => a.lite - b.lite || b.v - a.v);
  c.forEach(x => { if (!out.includes(x.n)) out.push(x.n); });
  if (!out.length) throw new Error('nema dostupnog Gemini Flash modela');
  AI.models = out; saveAI(); return out;
}
const AI_PROMPT = `You read photos of store receipts and invoices (mostly from Slovenia, Croatia, Bosnia; Slovenian, Croatian, Bosnian or English). Extract:
- is_receipt: false if the image is not a receipt/invoice.
- store: the merchant's short brand name (e.g. "Spar", "MediaMarkt"), not the address.
- date: purchase date as YYYY-MM-DD. Receipt dates are day.month.year (e.g. 14.12.2026 is 2026-12-14).
- total: the final amount paid including VAT, as a number with a dot as decimal separator.
- currency: ISO code (usually EUR).
- category: one of ${JSON.stringify(CATS)}.
- items: each line with name (cleaned, as printed), quantity (number or null) and the line total price (number or null). Skip VAT summaries and payment lines.
- warranty_months: 24 if the receipt contains durable consumer goods (electronics, appliances, tools, bikes, watches), otherwise 0.
Use null for anything unreadable. Never invent values.`;
const AI_SCHEMA = {type:'OBJECT', properties:{is_receipt:{type:'BOOLEAN'}, store:{type:'STRING', nullable:true}, date:{type:'STRING', nullable:true}, total:{type:'NUMBER', nullable:true}, currency:{type:'STRING', nullable:true}, category:{type:'STRING', enum:CATS}, warranty_months:{type:'INTEGER'},
  items:{type:'ARRAY', items:{type:'OBJECT', properties:{name:{type:'STRING'}, qty:{type:'NUMBER', nullable:true}, price:{type:'NUMBER', nullable:true}}, required:['name']}}}, required:['is_receipt', 'category', 'items']};
async function aiRead(dataUrl) {
  const body = schema => JSON.stringify({contents:[{parts:[{text:AI_PROMPT}, {inline_data:{mime_type:'image/jpeg', data:dataUrl.split(',')[1]}}]}], generationConfig:{temperature:0, responseMimeType:'application/json', ...(schema ? {responseSchema:AI_SCHEMA} : {})}});
  let list = await aiModels(false); if (AI.model && list.includes(AI.model)) list = [AI.model, ...list.filter(x => x !== AI.model)];
  let last = '';
  for (const model of list.slice(0, 5)) {
    for (const schema of [true, false]) {
      let r; try { r = await fetchT(`${GEM}/models/${model}:generateContent?key=${encodeURIComponent(AI.key)}`, {method:'POST', headers:{'Content-Type':'application/json'}, body:body(schema)}, 60000); }
      catch (e) { last = e.name === 'AbortError' ? 'nema odgovora (mreža ili spor model)' : String(e.message || e); break; }
      if (r.status === 401 || r.status === 403) throw new Error('ključ nema pristup (' + await errMsg(r) + ')');
      if (!r.ok) { last = model + ' → ' + await errMsg(r); if (r.status === 400 && schema) continue; break; }
      let txt = ''; try { const j = await r.json(), c = (j.candidates || [])[0]; txt = ((c && c.content && c.content.parts) || []).map(p => p.text || '').join(''); if (!txt) last = model + ' → prazan odgovor' + (c && c.finishReason ? ' (' + c.finishReason + ')' : (j.promptFeedback ? ' (blokirano)' : '')); } catch (e) { last = model + ' → neispravan odgovor'; }
      if (txt) { try { const o = JSON.parse(txt.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, '')); AI.model = model; AI.lastErr = ''; saveAI(); return o; } catch { last = model + ' → odgovor nije JSON'; } }
      if (!schema) break;
    }
  }
  AI.lastErr = last; saveAI(); throw new Error(last || 'nepoznata greška');
}
function fromAI(o) {
  const miss = [], store = String(o.store || '').trim().slice(0, 40); if (!store) miss.push('store');
  let date = /^\d{4}-\d{2}-\d{2}$/.test(o.date || '') && !isNaN(new Date(o.date)) && o.date <= addMonths(today(), 0).slice(0, 8) + '31' && o.date >= '2000-01-01' ? o.date : ''; if (!date) miss.push('date');
  const total = typeof o.total === 'number' && isFinite(o.total) ? o.total : null; if (total == null) miss.push('total');
  const items = (o.items || []).slice(0, 80).map(i => `${i.qty && i.qty !== 1 ? i.qty + '× ' : ''}${i.name || ''}${typeof i.price === 'number' ? ' — ' + num2(i.price) : ''}`.trim()).filter(Boolean).join('\n');
  let w = +o.warranty_months || 0; w = [120, 60, 36, 24, 12, 6].find(x => w >= x) || 0;
  return {store, cat:CATS.includes(o.category) ? o.category : 'Ostalo', date:date || today(), total, items, war:w, miss, raw:'Pročitano AI-jem:\n' + JSON.stringify(o, null, 1), engine:'AI', notReceipt:o.is_receipt === false};
}
async function readReceipt(im) {
  if (AI.on && AI.key) {
    try {
      const el = $('#pgtxt'); if (el) el.textContent = 'AI čita račun…';
      const p = fromAI(await aiRead(scaled(im, 1800).toDataURL('image/jpeg', .8)));
      if (p.notReceipt) toast('Ovo ne izgleda kao račun, provjeri podatke');
      return p;
    } catch (e) { toast('AI nije uspio: ' + (e.message || 'greška') + ' — čitam na telefonu', 9000); }
  }
  const score = p => 3 - p.miss.length;
  let best = parseReceipt(await ocr(prepAdaptive(im)));
  if (best.miss.length) { try { const p2 = parseReceipt(await ocr(prepOCR(im))); if (score(p2) > score(best)) best = p2; } catch {} }
  best.engine = 'telefon'; return best;
}
async function ensureTess() {
  if (window.Tesseract) return;
  await new Promise((ok, no) => { const s = document.createElement('script'); s.src = TESS; s.onload = ok; s.onerror = () => no(new Error('net')); document.head.appendChild(s); });
}
async function getWorker() {
  await ensureTess(); const lang = S.prefs.lang || 'slv+eng';
  if (ui.worker && ui.wlang === lang) return ui.worker;
  if (ui.worker) { try { await ui.worker.terminate(); } catch {} ui.worker = null; }
  ui.worker = await Tesseract.createWorker(lang, 1, {logger:m => ui.onprog && ui.onprog(m)});
  await ui.worker.setParameters({tessedit_pageseg_mode:'4', preserve_interword_spaces:'1'}); ui.wlang = lang; return ui.worker;
}
async function ocr(canvas) { const w = await getWorker(); const r = await w.recognize(canvas); return r.data.text || ''; }
function progUI(label) {
  const el = $('#pgtxt'), bar = $('#pgbar'); if (!el) return;
  ui.onprog = m => {
    const map = {'loading tesseract core':'Učitavam alat za čitanje…', 'initializing tesseract':'Pokrećem…', 'loading language traineddata':'Učitavam jezik (samo prvi put)…', 'initializing api':'Pokrećem…', 'recognizing text':'Čitam račun…'};
    el.textContent = (label ? label + ' · ' : '') + (map[m.status] || 'Obrađujem…') + (m.status === 'recognizing text' ? ' ' + Math.round(m.progress * 100) + '%' : '');
    if (bar && m.status === 'recognizing text') bar.style.width = Math.round(m.progress * 100) + '%';
  };
}

async function addFiles(files) {
  const arr = [...files]; if (!arr.length) return;
  modal(`<h3>Čitam račune</h3><div id="pgtxt" class="muted" style="font-size:14px">Pripremam…</div><div class="bar"><i id="pgbar"></i></div><p class="muted" style="font-size:12px;line-height:1.4">Sve se obrađuje na tvom telefonu, ništa se ne šalje. Prvi put se preuzima alat i jezik (oko 10 MB), pa treba internet.</p>`);
  let made = [], ocrFail = false;
  for (let i = 0; i < arr.length; i++) {
    const label = arr.length > 1 ? `Račun ${i + 1}/${arr.length}` : ''; progUI(label); if ($('#pgbar')) $('#pgbar').style.width = '0';
    try {
      const im = await loadImg(arr[i]), id = uid();
      const full = scaled(im, 1500).toDataURL('image/jpeg', .72), thumb = scaled(im, 240).toDataURL('image/jpeg', .7);
      let p = {store:'', cat:'Ostalo', date:today(), total:null, items:'', war:0, miss:['store', 'date', 'total'], raw:''};
      if (!ocrFail) { try { p = await readReceipt(im); } catch { ocrFail = true; } }
      await DB.set('img', id, full);
      const r = {id, thumb, created:new Date().toISOString(), currency:'EUR', note:'', reviewed:false, ...p};
      S.receipts.unshift(r); made.push(r); save();
    } catch { toast('Jedna slika se ne može učitati'); }
  }
  ui.onprog = null; closeModal(); await flush();
  if (ocrFail) toast('Čitanje teksta nije uspjelo (provjeri internet). Unesi podatke ručno.');
  ui.tab = 'list'; if (made.length === 1) { ui.id = made[0].id; ui.view = 'detail'; } else ui.view = null;
  render(true);
  if (made.length > 1) toast(`Dodano računa: ${made.length}. Provjeri označene.`);
}

/* ---------- prikazi ---------- */
function monthKey(r) { return (r.date || r.created.slice(0, 10)).slice(0, 7); }
function monthName(k) { const [y, m] = k.split('-'); return ['Januar','Februar','Mart','April','Maj','Juni','Juli','August','Septembar','Oktobar','Novembar','Decembar'][+m - 1] + ' ' + y; }
function rcRow(r) {
  return `<button class="rc" data-a="open" data-id="${r.id}"><div class="th" style="background-image:url('${r.thumb}')"></div>
  <div class="sp"><div class="t">${esc(r.store || 'Bez naziva')}</div><div class="m">${fmtDate(r.date)} · ${ICON[r.cat] || ''} ${esc(r.cat)}</div>
  <div style="margin-top:4px;display:flex;gap:4px;flex-wrap:wrap">${r.reviewed ? '' : '<span class="pill warn">provjeri</span>'}${warBadge(r)}</div></div><div class="a">${money(r.total, r.currency)}</div></button>`;
}
function vList() {
  const cats = [...new Set(S.receipts.map(r => r.cat))];
  return `<div class="top"><h1 style="margin:0">Računi</h1><button class="link" data-a="settings" aria-label="Postavke">⋯</button></div>
  <div class="field"><input id="q" type="search" placeholder="Pretraži (trgovina, artikal, bilješka)" value="${esc(ui.q)}"></div>
  <div class="scrollx"><button class="chip ${ui.cf==='all'?'on':''}" data-a="cf" data-id="all">Sve</button>${cats.map(c => `<button class="chip ${ui.cf===c?'on':''}" data-a="cf" data-id="${esc(c)}">${ICON[c] || ''} ${esc(c)}</button>`).join('')}</div>
  <div id="rlist">${listHTML()}</div>
  <button class="fab" data-a="add" aria-label="Dodaj račun">+</button>`;
}
function listHTML() {
  const q = norm(ui.q.trim());
  const list = S.receipts.filter(r => (ui.cf === 'all' || r.cat === ui.cf) && (!q || norm([r.store, r.items, r.note, r.cat].join(' ')).includes(q)))
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.created.localeCompare(a.created));
  if (!S.receipts.length) return `<div class="empty"><b>🧾</b>Još nema računa.<br>Dodirni + i uslikaj račun. Aplikacija sama pročita trgovinu, datum i iznos.</div>`;
  if (!list.length) return `<div class="empty">Ništa nije nađeno.</div>`;
  let out = '', cur = '';
  const sums = {}; list.forEach(r => { const k = monthKey(r); sums[k] = (sums[k] || 0) + (r.total || 0); });
  list.forEach(r => { const k = monthKey(r); if (k !== cur) { cur = k; out += `<div class="mh"><span>${monthName(k)}</span><span>${money(sums[k])}</span></div>`; } out += rcRow(r); });
  return out;
}
function warrantyList() { return S.receipts.filter(r => warEnd(r)).map(r => ({r, end:warEnd(r), n:daysTo(warEnd(r))})).sort((a, b) => a.n - b.n); }
function vWarranty() {
  const all = warrantyList(), act = all.filter(x => x.n >= 0), old = all.filter(x => x.n < 0);
  const row = x => `<div class="rc"><button class="row sp" style="text-align:left;min-width:0" data-a="open" data-id="${x.r.id}"><div class="th" style="background-image:url('${x.r.thumb}')"></div><div class="sp"><div class="t">${esc(x.r.store)}</div><div class="m">${esc((x.r.items || '').split('\n')[0] || x.r.cat)}</div><div style="margin-top:4px">${warBadge(x.r)}</div></div></button>${x.n >= 0 ? `<button class="link" data-a="ics" data-id="${x.r.id}" aria-label="Dodaj u kalendar">📅</button>` : ''}</div>`;
  return `<h1>Garancije</h1>
  ${!all.length ? `<div class="empty"><b>🛡</b>Nema računa s garancijom.<br>Otvori račun i izaberi trajanje garancije. Za elektroniku ga aplikacija predloži sama (2 godine).</div>` : ''}
  ${act.length ? `<div class="sec">Aktivne</div>${act.map(row).join('')}<p class="muted" style="font-size:12px;line-height:1.4">📅 dodaje datum isteka u Kalendar s podsjetnicima 30 i 7 dana ranije.</p>` : ''}
  ${old.length ? `<div class="sec">Istekle</div>${old.map(row).join('')}` : ''}`;
}
function vStats() {
  const keys = [...new Set(S.receipts.map(monthKey))].sort();
  if (!keys.length) return `<h1>Pregled</h1><div class="empty"><b>📊</b>Kad dodaš račune, ovdje vidiš potrošnju po mjesecima i kategorijama.</div>`;
  if (!ui.month || !keys.includes(ui.month)) ui.month = keys[keys.length - 1];
  const i = keys.indexOf(ui.month), list = S.receipts.filter(r => monthKey(r) === ui.month), tot = list.reduce((s, r) => s + (r.total || 0), 0);
  const by = {}; list.forEach(r => by[r.cat] = (by[r.cat] || 0) + (r.total || 0));
  const rows = Object.entries(by).sort((a, b) => b[1] - a[1]), mx = Math.max(...rows.map(x => x[1]), 1);
  const last = keys.slice(-6).map(k => [k, S.receipts.filter(r => monthKey(r) === k).reduce((s, r) => s + (r.total || 0), 0)]), lm = Math.max(...last.map(x => x[1]), 1);
  return `<h1>Pregled</h1>
  <div class="top"><button class="link" data-a="mon" data-id="-1" ${i === 0 ? 'disabled style="opacity:.3"' : ''}>‹</button><b>${monthName(ui.month)}</b><button class="link" data-a="mon" data-id="1" ${i === keys.length - 1 ? 'disabled style="opacity:.3"' : ''}>›</button></div>
  <div class="big">${money(tot)}</div><div class="muted" style="font-size:13px;margin-bottom:14px">${list.length} ${list.length === 1 ? 'račun' : 'računa'}</div>
  <div class="sec">Po kategorijama</div>${rows.map(([c, v]) => `<div class="st"><span class="l">${ICON[c] || ''} ${esc(c)}</span><span class="b"><i style="width:${v / mx * 100}%"></i></span><span class="v">${money(v)}</span></div>`).join('')}
  <div class="sec">Zadnjih mjeseci</div>${last.map(([k, v]) => `<div class="st"><span class="l">${monthName(k).slice(0, 3)} ${k.slice(2, 4)}</span><span class="b"><i style="width:${v / lm * 100}%"></i></span><span class="v">${money(v)}</span></div>`).join('')}`;
}
function vDetail() {
  const r = rec(ui.id); if (!r) { ui.view = null; return vList(); }
  const m = k => r.miss && r.miss.includes(k) && !r.reviewed ? ' <b>(nije prepoznato, provjeri)</b>' : '';
  return `<div class="top"><button class="link" data-a="back">‹ Računi</button><button class="link" data-a="confirm" data-id="${r.id}"><b>${r.reviewed ? 'Gotovo' : '✓ Potvrdi'}</b></button></div>
  <div class="hero" id="hero" data-a="zoom" style="background-image:url('${r.thumb}')"></div>
  ${r.reviewed ? '' : `<div class="note">Aplikacija je pročitala račun, ali čitanje nije savršeno. Provjeri podatke ispod pa dodirni „Potvrdi“.</div>`}
  <div class="field"><label>Trgovina${m('store')}</label><input id="d-store" value="${esc(r.store)}"></div>
  <div class="two"><div class="field"><label>Datum${m('date')}</label><input id="d-date" type="date" value="${esc(r.date)}"></div>
  <div class="field"><label>Iznos (€)${m('total')}</label><input id="d-total" inputmode="decimal" value="${r.total == null ? '' : String(r.total).replace('.', ',')}"></div></div>
  <div class="field"><label>Kategorija</label><select id="d-cat">${CATS.map(c => `<option ${c === r.cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
  <div class="field"><label>Garancija</label><select id="d-war">${WAR.map(([v, l]) => `<option value="${v}" ${v === r.war ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
  <div id="warinfo">${warInfo(r)}</div>
  <div class="field"><label>Artikli (pročitano s računa, uredi po želji)</label><textarea id="d-items" style="min-height:110px">${esc(r.items)}</textarea></div>
  <div class="field"><label>Bilješka</label><textarea id="d-note" style="min-height:70px" placeholder="npr. serijski broj, gdje je kutija…">${esc(r.note)}</textarea></div>
  ${r.engine ? `<p class="muted" style="font-size:12px;margin-bottom:6px">Pročitano: ${r.engine === 'AI' ? 'AI (Gemini)' : 'na telefonu'}</p>` : ''}
  ${r.raw ? `<details><summary>Cijeli pročitani tekst</summary><pre>${esc(r.raw)}</pre></details>` : ''}
  <button class="btn s" data-a="reocr" data-id="${r.id}">↻ Ponovo pročitaj račun</button>
  ${warEnd(r) && daysTo(warEnd(r)) >= 0 ? `<button class="btn s" data-a="ics" data-id="${r.id}">📅 Dodaj istek garancije u Kalendar</button>` : ''}
  <button class="link d" data-a="del" data-id="${r.id}">Obriši račun</button>`;
}
function warInfo(r) { const e = warEnd(r); return e ? `<div class="info">Garancija vrijedi do <b>${fmtDate(e)}</b> (${daysTo(e) >= 0 ? 'još ' + daysTo(e) + ' dana' : 'istekla'}). Za nove proizvode u EU zakonska garancija na potrošačku robu je najmanje 2 godine; provjeri uslove prodavca.</div>` : ''; }
const VIEWS = {list:vList, warranty:vWarranty, stats:vStats, detail:vDetail};
function render(top) {
  const v = ui.view || ui.tab; $('#main').innerHTML = VIEWS[v]();
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.id === ui.tab));
  const soon = warrantyList().filter(x => x.n >= 0 && x.n <= 30).length, bd = $('#badge'); bd.textContent = soon; bd.style.display = soon ? 'flex' : 'none';
  $('#tabs').style.display = v === 'detail' ? 'none' : 'flex';
  if (top) window.scrollTo(0, 0);
  if (v === 'detail') loadFull();
}
async function loadFull() { const id = ui.id, img = await DB.get('img', id).catch(() => null); const h = $('#hero'); if (h && img && ui.id === id) h.style.backgroundImage = `url('${img}')`; }

/* ---------- kalendar i kopija ---------- */
async function shareOrSave(blob, name, type) {
  const file = new File([blob], name, {type});
  if (navigator.canShare && navigator.canShare({files:[file]})) { try { await navigator.share({files:[file], title:name}); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
}
function icsFor(r) {
  const e = warEnd(r), d = e.replace(/-/g, ''), nx = new Date(e + 'T00:00:00'); nx.setDate(nx.getDate() + 1);
  const ev = (t) => ['BEGIN:VALARM', 'TRIGGER:' + t, 'ACTION:DISPLAY', 'DESCRIPTION:Garancija uskoro ističe', 'END:VALARM'];
  const name = (r.store || 'Račun').replace(/[\r\n,;]/g, ' ');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Racuni//BS', 'BEGIN:VEVENT', `UID:${r.id}@racuni`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`, `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${ymd(nx).replace(/-/g, '')}`, `SUMMARY:Garancija ističe: ${name}`, `DESCRIPTION:Račun od ${fmtDate(r.date)}, ${money(r.total)}`, ...ev('-P30D'), ...ev('-P7D'), 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}
async function exportAll() {
  const imgs = {}; for (const r of S.receipts) imgs[r.id] = await DB.get('img', r.id).catch(() => null);
  await shareOrSave(new Blob([JSON.stringify({app:'racuni', S, imgs})], {type:'application/json'}), 'racuni-' + today() + '.json', 'application/json');
}
async function settingsSheet() {
  modal(`<h3>Postavke</h3>
  <div class="field"><label>Jezik računa (za čitanje teksta)</label><select id="s-lang">${LANGS.map(([v, l]) => `<option value="${v}" ${v === S.prefs.lang ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
  <div class="sec">Pametno čitanje (AI, besplatno)</div>
  <div class="info">Kad je uključeno, slika računa se šalje Googleu (Gemini), koji je čita znatno bolje od čitanja na telefonu. Na besplatnom nivou Google može koristiti poslano za poboljšanje svojih proizvoda, pa ostavi isključeno ako ne želiš da računi napuste telefon. Ključ ostaje samo na ovom telefonu.</div>
  <div class="field"><label>Besplatan ključ: <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> (Create API key)</label><input id="ai-key" type="password" autocomplete="off" placeholder="AIza…" value="${esc(AI.key)}"></div>
  <div class="row" style="gap:8px;margin-bottom:6px"><button class="btn s" style="margin:0" data-a="aitest">Spremi i testiraj</button><button class="chip ${AI.on ? 'on' : ''}" data-a="aitgl">AI: ${AI.on ? 'uključen' : 'isključen'}</button></div>
  <p class="muted" id="aistat" style="font-size:12px;margin:0 0 12px;line-height:1.4">${AI.model ? 'Model: ' + esc(AI.model) : ''}${AI.lastErr ? '<br>Zadnja greška: ' + esc(AI.lastErr) : ''}</p>
  <button class="btn s" data-a="export">⬆︎ Spremi sigurnosnu kopiju</button>
  <label class="btn s">⬇︎ Vrati iz kopije<input id="impfile" type="file" accept=".json,application/json" hidden></label>
  <p class="muted" style="font-size:13px;line-height:1.45;margin-top:10px">Računi su samo na ovom telefonu. Povremeno spremi kopiju (npr. u iCloud Drive). Kopija uključuje i slike.</p><p class="muted" id="stor" style="font-size:12px;margin-top:8px"></p>`);
  try { const e = await navigator.storage.estimate(), el = $('#stor'); if (el) el.textContent = `Zauzeto: ${(e.usage / 1048576).toFixed(1)} MB · ${S.receipts.length} računa`; } catch {}
}

/* ---------- događaji ---------- */
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-a]'); if (!t) { if (e.target.id === 'modal') closeModal(); return; }
  const a = t.dataset.a, id = t.dataset.id;
  switch (a) {
    case 'tab': ui.tab = id; ui.view = null; render(true); break;
    case 'back': ui.view = null; render(); break;
    case 'open': ui.id = id; ui.view = 'detail'; render(true); break;
    case 'cf': ui.cf = id; render(); break;
    case 'mon': { const keys = [...new Set(S.receipts.map(monthKey))].sort(), i = keys.indexOf(ui.month) + +id; if (keys[i]) { ui.month = keys[i]; render(); } break; }
    case 'add': modal(`<h3>Dodaj račun</h3><label class="btn" style="margin-top:0">📷 Uslikaj račun<input id="cam" type="file" accept="image/*" capture="environment" hidden></label><label class="btn s">🖼 Odaberi iz galerije (može više)<input id="gal" type="file" accept="image/*" multiple hidden></label><p class="muted" style="font-size:12px;line-height:1.45">Savjet: stavi račun na tamnu podlogu, ravno i dobro osvijetljen, da je cijeli u kadru.</p>`); break;
    case 'confirm': { const r = rec(id); r.reviewed = true; save(); ui.view = null; render(true); break; }
    case 'zoom': { const img = await DB.get('img', ui.id).catch(() => null) || rec(ui.id).thumb; modal(`<img src="${img}" data-a="closem" alt="račun">`, true); break; }
    case 'closem': closeModal(); break;
    case 'del': if (confirm('Obrisati ovaj račun?')) { S.receipts = S.receipts.filter(r => r.id !== id); await DB.del('img', id).catch(() => {}); save(); ui.view = null; render(true); } break;
    case 'reocr': {
      if (!confirm('Ponovo pročitati račun? Prepisat će trgovinu, datum, iznos i artikle.')) break;
      const r = rec(id), img = await DB.get('img', id).catch(() => null); if (!img) { toast('Slika nije nađena'); break; }
      modal(`<h3>Čitam račun</h3><div id="pgtxt" class="muted" style="font-size:14px">Pripremam…</div><div class="bar"><i id="pgbar"></i></div>`); progUI('');
      try { const im = new Image(); await new Promise((ok, no) => { im.onload = ok; im.onerror = no; im.src = img; }); const p = await readReceipt(im); Object.assign(r, p, {reviewed:false}); save(); closeModal(); render(); toast('Pročitano ponovo'); }
      catch { closeModal(); toast('Čitanje nije uspjelo (provjeri internet)'); }
      ui.onprog = null; break; }
    case 'ics': { const r = rec(id); if (!warEnd(r)) break; await shareOrSave(new Blob([icsFor(r)], {type:'text/calendar'}), 'garancija-' + (r.store || 'racun').replace(/\W+/g, '-') + '.ics', 'text/calendar'); break; }
    case 'settings': settingsSheet(); break;
    case 'aitgl': if (!AI.key) { toast('Prvo upiši ključ i dodirni „Spremi i testiraj“'); break; } AI.on = !AI.on; saveAI(); settingsSheet(); break;
    case 'aitest': {
      const k = $('#ai-key').value.trim(), st = $('#aistat'); if (!k) { st.textContent = 'Upiši ključ'; break; }
      AI.key = k; AI.model = ''; AI.models = null; st.textContent = 'Testiram vezu i čitanje…';
      try {
        const c = document.createElement('canvas'); c.width = 700; c.height = 300; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 700, 300); x.fillStyle = '#222'; x.font = '26px "Courier New", monospace';
        ['SPAR SLOVENIJA', 'Racun 118/2/4', '14.12.2025  18:07', 'Mleko 1l           1,09 B', 'Za placilo        14,84 EUR'].forEach((l, i) => x.fillText(l, 24, 50 + i * 46));
        const p = fromAI(await aiRead(c.toDataURL('image/jpeg', .85))); AI.on = true; await saveAI(); settingsSheet();
        toast(`AI radi ✓ (${AI.model}); testni račun: ${p.store || '?'} ${p.total != null ? money(p.total) : ''}`, 6000);
      } catch (e) { AI.on = false; await saveAI(); if ($('#aistat')) $('#aistat').textContent = 'Ne radi: ' + (e.message || e); }
      break; }
    case 'export': exportAll(); break;
  }
});
document.addEventListener('input', e => {
  if (e.target.id === 'q') { ui.q = e.target.value; $('#rlist').innerHTML = listHTML(); }
});
document.addEventListener('change', async e => {
  const el = e.target, id = el.id;
  if (id === 'cam' || id === 'gal') { const f = el.files; closeModal(); await addFiles(f); return; }
  if (id === 's-lang') { S.prefs.lang = el.value; save(); return; }
  if (id === 'impfile' && el.files[0]) {
    try {
      const o = JSON.parse(await el.files[0].text()); if (o.app !== 'racuni' || !o.S) throw 0;
      if (!confirm(`Zamijeniti sve trenutne podatke kopijom (${o.S.receipts.length} računa)?`)) return;
      await DB.clear('img'); for (const [k, v] of Object.entries(o.imgs || {})) if (v) await DB.set('img', k, v);
      S = normalize(o.S); await flush(); closeModal(); ui.view = null; render(true); toast('Kopija vraćena');
    } catch { toast('Ovo nije ispravna kopija'); }
    return;
  }
  const r = ui.view === 'detail' && rec(ui.id); if (!r || !id || !id.startsWith('d-')) return;
  if (id === 'd-store') r.store = el.value.trim(); else if (id === 'd-date') r.date = el.value; else if (id === 'd-total') { const v = toNum(el.value.replace(/[^\d.,]/g, '')); r.total = isNaN(v) ? null : v; }
  else if (id === 'd-cat') r.cat = el.value; else if (id === 'd-war') r.war = +el.value; else if (id === 'd-items') r.items = el.value; else if (id === 'd-note') r.note = el.value;
  save(); if ($('#warinfo')) $('#warinfo').innerHTML = warInfo(r);
});

/* ---------- povuci za osvježavanje ---------- */
async function hardRefresh() {
  toast('Osvježavam…');
  try { await flush(); } catch {}
  if (!navigator.onLine) { toast('Nema interneta, osvježavanje nije moguće'); return; }
  try { const ks = await caches.keys(); await Promise.all(ks.map(k => caches.delete(k))); } catch {}
  try { const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.update().catch(() => {}))); } catch {}
  location.reload();
}
(function () {
  let y0 = 0, pull = 0, on = false; const ind = document.createElement('div'); ind.id = 'ptr'; document.body.appendChild(ind);
  const blocked = () => !$('#modal').hidden || /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '');
  document.addEventListener('touchstart', e => { if (window.scrollY > 0 || blocked() || e.touches.length > 1) { on = false; return; } y0 = e.touches[0].clientY; on = true; pull = 0; }, {passive:true});
  document.addEventListener('touchmove', e => {
    if (!on) return; const dy = e.touches[0].clientY - y0;
    if (dy <= 0 || window.scrollY > 0) { pull = 0; ind.style.opacity = 0; return; }
    pull = Math.min(dy, 150); ind.style.opacity = Math.min(1, pull / 70); ind.style.marginTop = Math.min(pull * .4, 50) + 'px';
    ind.textContent = pull >= 80 ? '↻ Pusti za osvježavanje' : '↓ Povuci za osvježavanje';
  }, {passive:true});
  document.addEventListener('touchend', () => { if (!on) return; on = false; const go = pull >= 80; ind.style.opacity = 0; ind.style.marginTop = '0'; pull = 0; if (go) hardRefresh(); }, {passive:true});
})();

/* ---------- start ---------- */
(async function boot() {
  let s = null; try { s = await DB.get('kv', 'state'); } catch {}
  S = normalize(s);
  try { Object.assign(AI, await DB.get('kv', 'ai') || {}); } catch {}
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch {}
  render();
  if ('serviceWorker' in navigator) {
    const had = !!navigator.serviceWorker.controller;
    if (had) navigator.serviceWorker.addEventListener('message', m => { if (m.data === 'updated') toast('Nova verzija je spremna – povuci prema dolje da osvježiš'); });
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();

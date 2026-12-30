/* Odečty měřidel – jednoduchá webová aplikace do mobilu.
 * Data (seznam měřidel, fotky, stavy) se ukládají jen v telefonu (IndexedDB).
 * Odeslání: systémové „Sdílet“ (e-mail, WhatsApp, Disk…) nebo stažení ZIP.
 */
'use strict';

const APP_VERSION = '1.0.12';
const MAX_PHOTO_PX = 1600;        // delší strana fotky po zmenšení
const JPEG_QUALITY = 0.72;
const MAX_PART_BYTES = 15 * 1024 * 1024; // velikost jedné zásilky (e-mail mívá limit ~20–25 MB)
// Chrome dovolí sdílet najednou nejvýš 10 souborů, víc odmítne chybou „Permission denied“ (1.0.10)
const MAX_PART_FILES = 10;

const app = document.getElementById('app');
const camInput = document.getElementById('cam');
const galInput = document.getElementById('gal');
const xlsInput = document.getElementById('xls');

/* ------------------------------------------------------------------ */
/* Úložiště v telefonu (IndexedDB)                                     */
/* ------------------------------------------------------------------ */
let dbPromise;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open('odecty-meridel', 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        d.createObjectStore('kv');                               // nastavení, seznam měřidel
        d.createObjectStore('readings', { keyPath: 'meterId' }); // odečty (bez fotek)
        d.createObjectStore('photos');                           // fotky: meterId -> {buf, type}
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    let out;
    const r = fn(t.objectStore(store));
    if (r) r.onsuccess = () => { out = r.result; };
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Zápis do telefonu se nepovedl'));
  });
}
const kvGet = (k) => tx('kv', 'readonly', (s) => s.get(k));
const kvSet = (k, v) => tx('kv', 'readwrite', (s) => s.put(v, k));
const readingsAll = () => tx('readings', 'readonly', (s) => s.getAll());
const readingPut = (r) => tx('readings', 'readwrite', (s) => s.put(r));
const readingDel = (id) => tx('readings', 'readwrite', (s) => s.delete(id));
const photoGet = (id) => tx('photos', 'readonly', (s) => s.get(id));
const photoPut = (id, v) => tx('photos', 'readwrite', (s) => s.put(v, id));
const photoDel = (id) => tx('photos', 'readwrite', (s) => s.delete(id));
async function clearAllReadings() {
  await tx('readings', 'readwrite', (s) => s.clear());
  await tx('photos', 'readwrite', (s) => s.clear());
}

/* ------------------------------------------------------------------ */
/* Stav aplikace                                                       */
/* ------------------------------------------------------------------ */
const S = {
  meters: [],            // položky k odečtu: [{id, baseId, adresa, meridlo, tarif, tk, umisteni, vc, posledni, poznamka, kolega}]
                         // dvoutarifní elektroměr = 2 položky (T1 · 1.8.1 a T2 · 1.8.2)
  settings: {},
  readings: new Map(),   // meterId -> odečet
  pending: null,         // {meterId, blob, url} – fotka čekající na potvrzení
  flash: null,           // meterId, které má krátce bliknout zeleně
  search: '',
  importPreview: null,   // načtená tabulka čekající na výběr kolegy
  sendParts: null,       // připravené zásilky k odeslání
};
const ODECTY_EMAIL = 'jan.vokrouhlecky@fema-m.cz'; // kam se odečty posílají (Jan, 16. 12. 2026)
const DEFAULT_SETTINGS = { jmeno: '', email: ODECTY_EMAIL, datum: '2026-12-31', kolega: '' };

async function loadState() {
  S.meters = (await kvGet('meters')) || [];
  S.settings = Object.assign({}, DEFAULT_SETTINGS, (await kvGet('settings')) || {});
  if (!S.settings.email) S.settings.email = ODECTY_EMAIL;
  const all = await readingsAll();
  S.readings = new Map(all.map((r) => [r.meterId, r]));
  // Ukázková data se po aktualizaci obnoví na aktuální podobu (i když byla nahrána starší verzí).
  // settings.demo: true = ukázka, false = skutečný Excel, undefined = data ze starší verze (odhadnout)
  if (S.meters.length && (S.settings.demo === true || (S.settings.demo === undefined && looksLikeDemo(S.meters)))) {
    const fresh = demoMeters();
    if (JSON.stringify(fresh) !== JSON.stringify(S.meters)) { S.meters = fresh; await kvSet('meters', fresh); }
    if (!S.settings.demo) { S.settings.demo = true; await saveSettings(); }
  }
}
function looksLikeDemo(meters) { // seznam nahraný tlačítkem „Vyzkoušet s ukázkovými daty“ ve starší verzi
  const ids = new Set();
  for (const m of demoMeters()) { ids.add(m.id); ids.add(m.baseId); }
  return meters.every((m) => ids.has(m.id));
}
async function loadDemo() {
  S.meters = demoMeters();
  S.settings.demo = true;
  S.settings.kolega = '';
  await kvSet('meters', S.meters);
  await saveSettings();
  toast('Nahrána ukázková data');
}
const saveSettings = () => kvSet('settings', S.settings);

/* ------------------------------------------------------------------ */
/* Pomocné funkce                                                      */
/* ------------------------------------------------------------------ */
function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function norm(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}
function slug(s, max = 40) {
  return norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max) || 'x';
}
function hash(s) { // krátký stabilní otisk textu
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}
function fmtDatum(iso) {
  const [y, m, d] = String(iso).split('-');
  return d ? `${+d}. ${+m}. ${y}` : iso;
}
function fmtCas(iso) {
  const d = new Date(iso);
  return d.toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function fmtMB(bytes) { return (bytes / 1024 / 1024).toLocaleString('cs-CZ', { maximumFractionDigits: 1 }) + ' MB'; }
function pad(n) { return String(n).padStart(2, '0'); }
function stampDate(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }

function ikona(meridlo) {
  const n = norm(meridlo);
  if (/elektro|elektr|kwh|el\./.test(n)) return '⚡';
  if (/plyn/.test(n)) return '🔥';
  if (/vod|pvk|sv\b|tv\b/.test(n)) return '💧';
  if (/tepl|kalorim|ukt|indik/.test(n)) return '🌡️';
  return '📟';
}

let toastTimer;
function toast(msg, ms = 2600) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}
function busy(on, text = 'Pracuji…') {
  document.getElementById('busy').hidden = !on;
  document.getElementById('busy-text').textContent = text;
}
function go(hash) { location.hash = hash; }

// Běží aplikace z ikony na ploše? (mimo ni telefon odesílání odmítá)
function isStandalone() {
  return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
}
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function plochaBanner() {
  if (isStandalone()) return '';
  const jak = isIOS
    ? 'V Safari ťukněte na <b>Sdílet</b> (čtvereček se šipkou) → <b>Přidat na plochu</b>.'
    : 'V Chromu ťukněte na <b>⋮</b> → <b>Přidat na plochu</b> / <b>Instalovat aplikaci</b>. Pokud nahoře vidíte křížek ✕, nejdřív <b>⋮ → Otevřít v Chromu</b>.';
  return `<div class="banner info">📲 <b>Spouštějte aplikaci z ikony na ploše.</b> Jinak nepůjde odeslat e-mail a telefon může data časem smazat.${isIOS ? ' Na iPhonu začněte fotit až z ikony – fotky ze Safari se do ní nepřenesou.' : ''}<br>${jak}</div>`;
}

function visibleMeters() {
  const k = norm(S.settings.kolega);
  if (!k) return S.meters;
  return S.meters.filter((m) => !m.kolega || norm(m.kolega) === k);
}
function groupObjects(meters) {
  const map = new Map();
  for (const m of meters) {
    if (!map.has(m.adresa)) map.set(m.adresa, []);
    map.get(m.adresa).push(m);
  }
  return [...map.entries()].map(([adresa, list]) => ({ adresa, list }));
}
const isDone = (m) => S.readings.has(m.id);

/* ------------------------------------------------------------------ */
/* Import seznamu měřidel z Excelu                                     */
/* ------------------------------------------------------------------ */
const COLS = {
  adresa: ['adresa', 'objekt', 'dum', 'adresa objektu', 'nemovitost', 'budova'],
  meridlo: ['meridlo', 'druh', 'druh meridla', 'typ', 'typ meridla', 'nazev', 'nazev meridla'],
  umisteni: ['umisteni', 'misto', 'kde', 'umisteni meridla'],
  vc: ['vyrobni cislo', 'v.c.', 'v. c.', 'vc', 'cislo meridla', 'cislo', 'seriove cislo'],
  posledni: ['posledni stav', 'minuly stav', 'predchozi stav', 'stav minule', 'stav k 31.12.2025',
    'posledni stav t1', 'minuly stav t1', 'predchozi stav t1', 'posledni stav 1.8.1', 'minuly stav 1.8.1'],
  posledni2: ['posledni stav t2', 'minuly stav t2', 'predchozi stav t2', 'posledni stav 1.8.2', 'minuly stav 1.8.2'],
  tarify: ['tarify', 'tarif', 'pocet tarifu', 'dvoutarif', 'dvoutarifni'],
  poznamka: ['poznamka', 'pozn.', 'pozn', 'poznamky'],
  kolega: ['kolega', 'odecitatel', 'odecita', 'pracovnik', 'kdo odecita', 'technik'],
  info: ['info o dome', 'info o domu', 'informace o dome', 'dum info'],
  typ: ['typ objektu', 'druh objektu'], // "byt" = ikona postele místo domku v seznamu objektů (od 1.0.8)
  dalkove: ['dalkovy odecet', 'radiove vodomery', 'notebook'], // neprázdné = v seznamu objektů 💻 a počet kusů pod počítadlem (od 1.0.9)
};
// Dvoutarifní? Sloupec „Tarify“ (2 / ano / T1+T2 / 1.8.1+1.8.2 / NT+VT) nebo slovo „dvoutarif“ v názvu měřidla.
function isDvoutarif(tarify, meridlo) {
  const t = norm(tarify);
  if (/^(2|ano|a|x|dvoutarif\w*|2 tarify|dva)$/.test(t)) return true;
  if (/t1.*t2|1\.8\.1|nt.*vt|vt.*nt/.test(t)) return true;
  return /dvoutarif/.test(norm(meridlo));
}
function expandMeter(base) { // z jednoho řádku tabulky udělá 1 nebo 2 položky k odečtu
  const { posledni2, tarify, ...m } = base;
  if (!isDvoutarif(tarify, m.meridlo)) {
    // Jednotarifní elektroměr: fotí se jen T1 (1.8.1). T2 má na displeji malé neměnné číslo ze zkoušek – zanedbává se.
    const t1 = /elektro|elektr|kwh/.test(norm(m.meridlo)) || /^(1|t1|1\.8\.1)$/.test(norm(tarify));
    return [{ ...m, baseId: m.id, tarif: t1 ? 'T1 · 1.8.1' : '', tk: t1 ? 'T1' : '' }];
  }
  return [
    { ...m, id: m.id + '-t1', baseId: m.id, tarif: 'T1 · 1.8.1', tk: 'T1' },
    { ...m, id: m.id + '-t2', baseId: m.id, tarif: 'T2 · 1.8.2', tk: 'T2', posledni: posledni2 || '' },
  ];
}
function mapHeader(h) {
  const n = norm(h).replace(/:$/, '');
  if (/^(posledni|minuly|predchozi)/.test(n) && /(t2|1\.8\.2)/.test(n)) return 'posledni2';
  for (const [key, names] of Object.entries(COLS)) {
    if (names.includes(n)) return key;
  }
  for (const [key, names] of Object.entries(COLS)) { // volnější shoda
    if (names.some((x) => x.length > 3 && n.startsWith(x))) return key;
  }
  return null;
}

function parseWorkbook(buf) {
  if (typeof XLSX === 'undefined') throw new Error('Knihovna pro Excel se nenačetla. Zkuste aplikaci znovu otevřít.');
  const wb = XLSX.read(buf, { type: 'array', codepage: 1250 });
  const sheetName = wb.SheetNames.find((n) => !/navod|návod|napoveda|nápověda/i.test(n)) || wb.SheetNames[0];
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: '', raw: false });
  // hlavička = první řádek, ve kterém se najde sloupec Adresa i Měřidlo
  let hi = -1, map = null;
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const m = rows[i].map(mapHeader);
    if (m.includes('adresa') && m.includes('meridlo')) { hi = i; map = m; break; }
  }
  if (hi < 0) throw new Error('V tabulce chybí sloupce „Adresa“ a „Měřidlo“ (první řádek s názvy sloupců).');
  const meters = [];
  const seen = new Map();
  let lastAdresa = '';
  for (let i = hi + 1; i < rows.length; i++) {
    const r = {};
    map.forEach((key, ci) => { if (key && r[key] === undefined) r[key] = String(rows[i][ci] ?? '').trim(); });
    if (!Object.values(r).some(Boolean)) continue; // prázdný řádek
    if (r.adresa) lastAdresa = r.adresa; else r.adresa = lastAdresa; // sloučené buňky / adresa jen u prvního řádku
    if (!r.adresa || !r.meridlo) continue;
    let id = 'm' + hash([norm(r.adresa), norm(r.meridlo), norm(r.umisteni), norm(r.vc)].join('|'));
    const n = (seen.get(id) || 0) + 1; seen.set(id, n);
    if (n > 1) id += '-' + n;
    meters.push(...expandMeter({
      id, adresa: r.adresa, meridlo: r.meridlo, umisteni: r.umisteni || '', vc: r.vc || '',
      posledni: r.posledni || '', posledni2: r.posledni2 || '', tarify: r.tarify || '',
      poznamka: r.poznamka || '', kolega: r.kolega || '', info: r.info || '', typ: r.typ || '', dalkove: r.dalkove || '',
    }));
  }
  if (!meters.length) throw new Error('V tabulce jsem nenašel žádné řádky s adresou a měřidlem.');
  return meters;
}

async function importFile(file) {
  busy(true, 'Načítám tabulku…');
  try {
    const meters = parseWorkbook(await file.arrayBuffer());
    const kolegove = [...new Set(meters.map((m) => m.kolega).filter(Boolean))];
    S.importPreview = { meters, kolegove };
    if (kolegove.length) { busy(false); go('#/kdo'); return; }
    await finishImport('');
  } catch (e) {
    busy(false);
    alert('Tabulku se nepodařilo načíst.\n\n' + e.message);
  }
}
async function finishImport(kolega) {
  const { meters } = S.importPreview;
  S.meters = meters;
  S.settings.kolega = kolega;
  S.settings.demo = false;
  if (kolega && !S.settings.jmeno) S.settings.jmeno = kolega;
  await kvSet('meters', meters);
  await saveSettings();
  S.importPreview = null;
  busy(false);
  const ids = new Set(meters.map((m) => m.id));
  const kept = [...S.readings.keys()].filter((id) => ids.has(id)).length;
  const nMer = new Set(visibleMeters().map((m) => m.baseId || m.id)).size;
  toast(`Načteno ${nMer} ${nMer === 1 ? 'měřidlo' : nMer >= 2 && nMer <= 4 ? 'měřidla' : 'měřidel'}` + (kept ? `, zachováno ${kept} odečtů` : ''), 3500);
  location.replace('#/');
}

function demoMeters() {
  const rows = [
    ['Lipová 12, Praha 2', 'Elektroměr – společné prostory', 'Sklep, rozvodna', '41 552 107', '18 230', '2', '7 410'],
    ['Lipová 12, Praha 2', 'Elektroměr – výtah', 'Strojovna výtahu', '41 552 288', '6 512'],
    ['Lipová 12, Praha 2', 'Hlavní vodoměr PVK', 'Sklep, vodoměrná šachta', 'PVK 8 120 334', '4 871'],
    ['Na Výsluní 5, Praha 10', 'Elektroměr – společné prostory', 'Chodba přízemí', '30 117 920', '9 744', '2', '3 015'],
    ['Na Výsluní 5, Praha 10', 'Hlavní vodoměr PVK', 'Sklep', 'PVK 7 334 011', '2 315'],
    ['Na Výsluní 5, Praha 10', 'Plynoměr – kotelna', 'Kotelna', 'G 2210 553', '15 902'],
    ['Školní 241, Řevnice', 'Elektroměr – společné prostory', 'Zádveří', '55 001 432', '3 120'],
    ['Školní 241, Řevnice', 'Vodoměr – byt 1', 'Koupelna byt 1', 'SV 220 118', '412'],
    ['Školní 241, Řevnice', 'Vodoměr – byt 2', 'Koupelna byt 2', 'SV 220 119', '388'],
  ];
  return rows.flatMap(([adresa, meridlo, umisteni, vc, posledni, tarify, posledni2]) => expandMeter({
    id: 'm' + hash([norm(adresa), norm(meridlo), norm(umisteni), norm(vc)].join('|')),
    adresa, meridlo, umisteni, vc, posledni, posledni2: posledni2 || '', tarify: tarify || '', poznamka: '', kolega: '',
  }));
}

function downloadTemplate() {
  const data = [
    ['Adresa', 'Měřidlo', 'Tarify', 'Umístění', 'Výrobní číslo', 'Poslední stav', 'Poslední stav T2', 'Poznámka', 'Kolega'],
    ['Lipová 12, Praha 2', 'Elektroměr – společné prostory', '2', 'Sklep, rozvodna', '41 552 107', '18 230', '7 410', '', 'Novák'],
    ['', 'Elektroměr – výtah', '', 'Strojovna výtahu', '41 552 288', '6 512', '', '', 'Novák'],
    ['', 'Hlavní vodoměr PVK', '', 'Sklep, šachta', 'PVK 8 120 334', '4 871', '', 'klíč u správce', 'Novák'],
    ['Na Výsluní 5, Praha 10', 'Plynoměr – kotelna', '', 'Kotelna', 'G 2210 553', '15 902', '', '', 'Dvořák'],
  ];
  const ws = XLSX.utils.aoa_to_sheet(data);
  ws['!cols'] = [{ wch: 28 }, { wch: 32 }, { wch: 8 }, { wch: 22 }, { wch: 16 }, { wch: 14 }, { wch: 16 }, { wch: 20 }, { wch: 12 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Měřidla');
  XLSX.writeFile(wb, 'vzor-meridla.xlsx');
}

/* ------------------------------------------------------------------ */
/* Fotka: zmenšení + popisek do obrázku                                */
/* ------------------------------------------------------------------ */
function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Fotku se nepodařilo otevřít')); };
    img.src = url;
  });
}
function wrapLine(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 3 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}
async function compressPhoto(file, meter, when, galerie) {
  const img = await loadImage(file);
  const w0 = img.naturalWidth, h0 = img.naturalHeight;
  const scale = Math.min(1, MAX_PHOTO_PX / Math.max(w0, h0));
  const w = Math.round(w0 * scale), h = Math.round(h0 * scale);
  // popisek dole: adresa, měřidlo, výrobní číslo, čas, kdo
  const fs = Math.max(14, Math.round(w / 38));
  const misto = [meter.umisteni, meter.vc ? 'VČ ' + meter.vc : ''];
  const lines = [`${meter.adresa} – ${meter.meridlo}${meter.tarif ? ' – ' + meter.tarif : ''}`];
  if (galerie) {
    if (misto.some(Boolean)) lines.push(misto.filter(Boolean).join(' · '));
    lines.push(['Fotka z galerie, vloženo ' + fmtCas(when), S.settings.jmeno].filter(Boolean).join(' · '));
  } else {
    lines.push([...misto, fmtCas(when), S.settings.jmeno].filter(Boolean).join(' · '));
  }
  const pad = Math.round(fs * 0.6);
  const bandH = lines.length * Math.round(fs * 1.3) + pad * 2;
  // cizí fotka může být oříznutá těsně kolem číselníku → popisek patří pod ni, ne přes ni
  const vyska = galerie ? h + bandH : h;
  const c = document.createElement('canvas');
  c.width = w; c.height = vyska;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, w, h);
  ctx.fillStyle = galerie ? '#333' : 'rgba(0,0,0,0.6)';
  ctx.fillRect(0, vyska - bandH, w, bandH);
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'top';
  lines.forEach((ln, i) => {
    ctx.font = `${i === 0 ? '600 ' : ''}${fs}px -apple-system, Roboto, Arial, sans-serif`;
    ctx.fillText(wrapLine(ctx, ln, w - pad * 2), pad, vyska - bandH + pad + i * Math.round(fs * 1.3));
  });
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('Fotku se nepodařilo uložit'))), 'image/jpeg', JPEG_QUALITY));
}
function photoFileName(m, when) {
  const d = new Date(when);
  const t = `${stampDate(d)}_${pad(d.getHours())}${pad(d.getMinutes())}`;
  return [t, slug(m.adresa, 30), slug(m.meridlo, 30), m.tk ? m.tk : '', m.vc ? slug(m.vc, 20) : ''].filter(Boolean).join('_') + '.jpg';
}

/* Ťuknutí na měřidlo → fotoaparát, „Mám fotku od někoho jiného“ → výběr fotky z telefonu (např. poslal ji nájemník) */
function pickPhoto(input, meterId) {
  // když kolega výběr zruší, dřív pořízená fotka na potvrzovací obrazovce zůstane
  if (!S.pending || S.pending.meterId !== meterId) S.pending = { meterId };
  try { sessionStorage.setItem('pendingMeter', meterId); } catch (e) { /* nevadí */ }
  input.value = '';
  input.click();
}
function shoot(meterId) { pickPhoto(camInput, meterId); }
function fromGallery(meterId) { pickPhoto(galInput, meterId); }
camInput.addEventListener('change', () => photoPicked(camInput, false));
galInput.addEventListener('change', () => photoPicked(galInput, true));
async function photoPicked(input, galerie) {
  const file = input.files && input.files[0];
  if (!file) return;
  const meterId = (S.pending && S.pending.meterId) || sessionStorage.getItem('pendingMeter');
  const meter = S.meters.find((m) => m.id === meterId);
  if (!meter) { toast('Nevím, ke kterému měřidlu fotka patří. Ťukněte na měřidlo znovu.'); return; }
  busy(true, 'Upravuji fotku…');
  try {
    const when = new Date().toISOString();
    const blob = await compressPhoto(file, meter, when, galerie);
    if (S.pending && S.pending.url) URL.revokeObjectURL(S.pending.url);
    S.pending = { meterId, blob, when, galerie, url: URL.createObjectURL(blob) };
    busy(false);
    if (location.hash.startsWith('#/potvrdit')) render(); else go('#/potvrdit');
  } catch (e) {
    busy(false);
    alert('Chyba při zpracování fotky: ' + e.message);
  }
}

async function savePending({ stav, poznamka }) {
  const p = S.pending;
  const meter = S.meters.find((m) => m.id === p.meterId);
  const buf = await p.blob.arrayBuffer(); // ArrayBuffer je v IndexedDB spolehlivější než Blob (starší iOS)
  const reading = {
    meterId: meter.id,
    adresa: meter.adresa, meridlo: meter.meridlo, tarif: meter.tarif || '', tk: meter.tk || '',
    umisteni: meter.umisteni, vc: meter.vc, posledni: meter.posledni,
    takenAt: p.when, stav: stav || '', poznamka: poznamka || '',
    jmeno: S.settings.jmeno || '', fileName: photoFileName(meter, p.when), size: buf.byteLength, sentAt: null,
    galerie: !!p.galerie,
  };
  await photoPut(meter.id, { buf, type: 'image/jpeg' });
  await readingPut(reading);
  S.readings.set(meter.id, reading);
  URL.revokeObjectURL(p.url);
  S.pending = null;
  sessionStorage.removeItem('pendingMeter');
  S.flash = meter.id;
}

/* ------------------------------------------------------------------ */
/* Odeslání: souhrn do Excelu + fotky přes „Sdílet“ nebo ZIP           */
/* ------------------------------------------------------------------ */
function summaryRows() {
  const rows = [];
  const listed = new Set();
  for (const m of visibleMeters()) {
    const r = S.readings.get(m.id);
    listed.add(m.id);
    rows.push(rowFor(m, r));
  }
  for (const r of S.readings.values()) if (!listed.has(r.meterId)) rows.push(rowFor(r, r)); // odečty mimo aktuální seznam
  return rows;
}
function rowFor(m, r) {
  return {
    'Adresa': m.adresa, 'Měřidlo': m.meridlo, 'Tarif': m.tarif || '', 'Umístění': m.umisteni || '', 'Výrobní číslo': m.vc || '',
    'Minulý stav': m.posledni || '', 'Nový stav (zapsaný)': r ? r.stav : '',
    'Odečteno': r ? fmtCas(r.takenAt) : 'NEODEČTENO', 'Odečetl': r ? r.jmeno : '',
    'Fotka (soubor)': r ? r.fileName : '', 'Poznámka': r ? [r.galerie ? 'fotka vložená z galerie' : '', r.poznamka].filter(Boolean).join(', ') : '',
  };
}
function summaryFile() {
  const ws = XLSX.utils.json_to_sheet(summaryRows());
  ws['!cols'] = [{ wch: 28 }, { wch: 30 }, { wch: 11 }, { wch: 20 }, { wch: 16 }, { wch: 12 }, { wch: 14 }, { wch: 18 }, { wch: 14 }, { wch: 50 }, { wch: 24 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Odečty');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  const name = `souhrn_odectu_${slug(S.settings.jmeno || 'kolega', 20)}_${stampDate()}.xlsx`;
  return new File([out], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
/* Souhrn jako CSV pro sdílení: Chrome na Androidu nedovolí sdílet .xlsx
 * (soubor Excelu odmítne chybou „Permission denied“), CSV povoluje.
 * Středník + UTF-8 BOM = české Excely ho otevřou správně i s diakritikou. */
function summaryCsv() {
  const rows = summaryRows();
  const head = Object.keys(rowFor({}, null));
  const q = (v) => {
    const t = String(v == null ? '' : v);
    return /[";\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  };
  const lines = [head.map(q).join(';'), ...rows.map((r) => head.map((h) => q(r[h])).join(';'))];
  const name = `souhrn_odectu_${slug(S.settings.jmeno || 'kolega', 20)}_${stampDate()}.csv`;
  return new File(['\ufeff' + lines.join('\r\n') + '\r\n'], name, { type: 'text/csv' });
}
async function prepareParts(onlyUnsent) {
  const list = [...S.readings.values()]
    .filter((r) => !onlyUnsent || !r.sentAt)
    .sort((a, b) => a.takenAt.localeCompare(b.takenAt));
  const parts = [];
  let cur = { files: [], ids: [], bytes: 0 };
  for (const r of list) {
    const p = await photoGet(r.meterId);
    if (!p) continue;
    // v první části nechat 1 místo na souhrn CSV
    const maxFotek = parts.length ? MAX_PART_FILES : MAX_PART_FILES - 1;
    if (cur.files.length && (cur.bytes + p.buf.byteLength > MAX_PART_BYTES || cur.files.length >= maxFotek)) { parts.push(cur); cur = { files: [], ids: [], bytes: 0 }; }
    cur.files.push(new File([p.buf], r.fileName, { type: p.type || 'image/jpeg', lastModified: Date.parse(r.takenAt) }));
    cur.ids.push(r.meterId);
    cur.bytes += p.buf.byteLength;
  }
  if (cur.files.length || !parts.length) parts.push(cur);
  const sum = summaryCsv(); // souhrn přiložíme k první zásilce
  parts[0].files.unshift(sum);
  parts[0].bytes += sum.size;
  parts.forEach((p, i) => { p.n = i + 1; p.total = parts.length; p.sent = false; });
  return parts;
}
function shareText(part) {
  const s = S.settings;
  return [
    `Odečty měřidel k ${fmtDatum(s.datum)} – ${s.jmeno || 'bez jména'}`,
    part.total > 1 ? `Část ${part.n} z ${part.total}` : '',
    `Fotek: ${part.ids.length}`,
    s.email ? `Prosím poslat na: ${s.email}` : '',
  ].filter(Boolean).join('\n');
}
async function sharePart(part) {
  const data = { files: part.files, title: `Odečty ${fmtDatum(S.settings.datum)} – ${S.settings.jmeno || ''}`.trim(), text: shareText(part) };
  if (!(navigator.canShare && navigator.canShare({ files: part.files }))) {
    alert('Tento prohlížeč neumí fotky přímo sdílet. Použijte „Stáhnout vše jako ZIP“ a soubor pošlete e-mailem ručně.');
    return;
  }
  try {
    await navigator.share(data);
  } catch (e) {
    if (e && e.name === 'AbortError') return; // uživatel sdílení zavřel
    if (e && e.name === 'NotAllowedError' && !isStandalone()) {
      alert('Odeslání je možné jen z aplikace spuštěné z ikony na ploše.\n\n' + (isIOS
        ? 'V Safari: Sdílet → Přidat na plochu, pak aplikaci otevřete z ikony.'
        : 'V Chromu: ⋮ → Přidat na plochu / Instalovat aplikaci, pak aplikaci otevřete z ikony.') +
        (isIOS
          ? '\n\nPozor: na iPhonu se odečty pořízené v Safari do aplikace na ploše nepřenesou. Pošlete je teď přes „Stáhnout vše jako ZIP“ a dál foťte už jen z ikony.'
          : '\n\nOdečty pořízené v Chromu by se do aplikace na ploše měly přenést. Kdyby tam chyběly, pošlete je přes „Stáhnout vše jako ZIP“.'));
      return;
    }
    const jenFotky = part.files.filter((f) => f.type.startsWith('image/'));
    if (e && e.name === 'NotAllowedError' && jenFotky.length && jenFotky.length < part.files.length) {
      // pojistka: telefon odmítl některý soubor (souhrn) → příště pošleme jen fotky
      part.files = jenFotky;
      part.bytes = jenFotky.reduce((a, f) => a + f.size, 0);
      part.bezSouhrnu = true;
      render();
      alert('Telefon odmítl přiložit souhrnnou tabulku. Ťukněte na „Odeslat“ znovu – pošlou se jen fotky. Tabulku lze získat přes „Stáhnout vše jako ZIP“.');
      return;
    }
    alert('Sdílení se nepovedlo: ' + (e && e.message ? e.message : e) + '\n\nZkuste „Stáhnout vše jako ZIP“ a ZIP pošlete e-mailem ručně.');
    return;
  }
  if (confirm('Odeslalo se to? Pokud ano, označím tyto fotky jako odeslané.')) {
    const now = new Date().toISOString();
    for (const id of part.ids) {
      const r = S.readings.get(id);
      if (r) { r.sentAt = now; await readingPut(r); }
    }
    part.sent = true;
    render();
  }
}
async function downloadZip(onlyUnsent) {
  if (typeof JSZip === 'undefined') { alert('Knihovna pro ZIP se nenačetla.'); return; }
  busy(true, 'Balím fotky do ZIP…');
  try {
    const zip = new JSZip();
    const sum = summaryFile();
    zip.file(sum.name, sum);
    for (const r of S.readings.values()) {
      if (onlyUnsent && r.sentAt) continue;
      const p = await photoGet(r.meterId);
      if (p) zip.file(r.fileName, p.buf);
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `odecty_${slug(S.settings.jmeno || 'kolega', 20)}_${stampDate()}.zip`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  } finally { busy(false); }
}

/* ------------------------------------------------------------------ */
/* Obrazovky                                                           */
/* ------------------------------------------------------------------ */
function bar(title, sub, { back = false, right = '' } = {}) {
  return `<header class="bar">
    ${back ? '<button data-act="back" aria-label="Zpět">‹</button>' : ''}
    <h1>${esc(title)}${sub ? `<small>${esc(sub)}</small>` : ''}</h1>
    ${right}
  </header>`;
}
function unsentCount() { let n = 0; for (const r of S.readings.values()) if (!r.sentAt) n++; return n; }

function viewHome() {
  const s = S.settings;
  const sub = `Odečet k ${fmtDatum(s.datum)}${s.jmeno ? ' · ' + s.jmeno : ''}`;
  const right = '<button data-go="#/nastaveni" aria-label="Nastavení">⚙︎</button>';
  if (!S.meters.length) {
    return bar('Odečty měřidel', sub, { right }) + `<main>
      ${plochaBanner()}
      <div class="card">
        <p><b>Vítejte.</b> Nejdřív nahrajte seznam měřidel z Excelu (sloupce <b>Adresa</b> a <b>Měřidlo</b>, další jsou nepovinné).</p>
        <button class="btn primary big" data-act="import">📄 Načíst seznam z Excelu</button>
        <button class="btn" data-act="demo">Vyzkoušet s ukázkovými daty</button>
        <button class="btn link" data-act="template">Stáhnout vzor tabulky</button>
      </div>
      ${!s.jmeno ? '<p class="hint">Tip: v nastavení (⚙︎) vyplňte své jméno – objeví se na fotkách i v souhrnu.</p>' : ''}
    </main>`;
  }
  const objs = groupObjects(visibleMeters());
  const q = norm(S.search);
  const total = visibleMeters().length;
  const done = visibleMeters().filter(isDone).length;
  const items = objs.filter((o) => !q || norm(o.adresa).includes(q)).map((o) => {
    const d = o.list.filter(isDone).length;
    const all = d === o.list.length;
    return `<li><button class="item ${all ? 'hotovo' : ''}" data-go="#/objekt/${encodeURIComponent(o.adresa)}">
      <span class="ico">${all ? '✅' : o.list.some((m) => /^byt/.test(norm(m.typ))) ? '🛏️' : '🏠'}</span>
      <span class="txt"><span class="t1">${esc(o.adresa)}</span>
        <span class="t2">${o.list.filter((m, i, arr) => arr.findIndex((x) => (x.baseId || x.id) === (m.baseId || m.id)) === i).map((m) => ikona(m.meridlo)).join(' ')}</span>
        <div class="progress"><div style="width:${Math.round((d / o.list.length) * 100)}%"></div></div></span>
      <span class="stav">${d}/${o.list.length}${(() => { const dk = (o.list.find((m) => m.dalkove) || {}).dalkove; return dk ? `<br><span class="nb" title="rádiové vodoměry – odečíst notebookem">💻 ${esc(dk.replace(/\s*ks$/, ''))}</span>` : ''; })()}</span>
    </button></li>`;
  }).join('');
  const unsent = unsentCount();
  return bar('Odečty měřidel', sub, { right }) + `<main>
    ${plochaBanner()}
    <p class="hint">Hotovo ${done} z ${total} odečtů · ${objs.length} objektů</p>
    ${objs.length > 6 ? `<input class="search" type="search" placeholder="Hledat adresu…" value="${esc(S.search)}" data-act="search">` : ''}
    <ul class="list" id="objlist">${items || '<p class="hint">Nic nenalezeno.</p>'}</ul>
  </main>
  <div class="bottom"><button class="btn ${unsent ? 'blue' : ''}" data-go="#/odeslat">📤 Odeslat odečty${unsent ? ` (${unsent} neodesláno)` : ''}</button></div>`;
}

const IKONA_GALERIE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="M4 18l5.5-5.5 3.5 3.5 3-3 4.5 4.5"/></svg>';

function viewObject(adresa) {
  const list = visibleMeters().filter((m) => m.adresa === adresa);
  if (!list.length) { location.replace('#/'); return ''; }
  const next = list.find((m) => !isDone(m));
  const zGalerie = S.galerieDum === adresa; // kolega ťukl na „Mám fotku od někoho jiného“ → měřidla otevírají galerii
  const done = list.filter(isDone).length;
  const items = list.map((m) => {
    const r = S.readings.get(m.id);
    const cls = [r ? 'hotovo' : '', !r && next && m.id === next.id && done > 0 ? 'dalsi' : '', S.flash === m.id ? 'flash' : ''].join(' ');
    const t2 = [m.umisteni, m.vc ? 'VČ ' + m.vc : '', m.poznamka].filter(Boolean).map(esc).join(' · ');
    const stav = r ? `✓ ${esc(new Date(r.takenAt).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' }))}${r.stav ? `<br>${esc(r.stav)}` : ''}${r.sentAt ? '<br>📤' : ''}` : zGalerie ? IKONA_GALERIE : '📷';
    return `<li><button class="item ${cls}" id="it-${m.id}" data-act="${r ? 'detail' : zGalerie ? 'gallery' : 'shoot'}" data-id="${m.id}">
      <span class="ico">${ikona(m.meridlo)}</span>
      <span class="txt"><span class="t1">${esc(m.meridlo)}${m.tarif ? ` <span class="tarif">${esc(m.tarif)}</span>` : ''}</span><span class="t2">${t2}${m.posledni ? `<br>minule: ${esc(m.posledni)}` : ''}</span></span>
      <span class="stav">${stav}</span>
    </button></li>`;
  }).join('');
  const allDone = done === list.length;
  // Info o domě: všechny neprázdné texty ze sloupce „Info o domě“, jednotlivé body oddělené „ · “ nebo novým řádkem
  const info = [...new Set(list.flatMap((m) => String(m.info || '').split(/\s+·\s+|\r?\n/)).map((t) => t.trim()).filter(Boolean))];
  const infoHtml = info.length ? `<div class="banner dum"><b>ℹ️ O domě</b><ul>${info.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>` : '';
  return bar(adresa, `${done} z ${list.length} odečteno`, { back: true }) + `<main>
    ${infoHtml}
    ${allDone ? '<div class="banner">✓ Objekt je kompletně odečtený.</div>'
      : zGalerie ? '<div class="banner info" id="galinfo">Ťukněte na měřidlo, ke kterému fotka patří → otevře se galerie.</div>'
        : '<p class="hint">Ťukněte na měřidlo → otevře se fotoaparát.</p>'}
    <ul class="list">${items}</ul>
    ${allDone ? '' : `<button class="btn odjinud" data-act="galmode" data-adresa="${esc(adresa)}">${zGalerie ? 'Zrušit, budu fotit' : IKONA_GALERIE + ' Mám fotku od někoho jiného'}</button>`}
    ${allDone ? '<button class="btn primary" data-act="back">‹ Zpět na seznam objektů</button>' : ''}
  </main>`;
}

function viewConfirm() {
  const p = S.pending;
  if (!p || !p.blob) { location.replace('#/'); return ''; }
  const m = S.meters.find((x) => x.id === p.meterId);
  const old = S.readings.get(p.meterId);
  const stavOpen = !!(old && old.stav) || p.galerie; // u fotky z galerie rovnou nabídnout poznámku, od koho je
  return bar(m.meridlo + (m.tarif ? ' – ' + m.tarif : ''), m.adresa, { back: true }) + `<main>
    <img class="photo" src="${p.url}" alt="Fotka měřidla">
    <button class="btn primary big" data-act="save">✓ Uložit</button>
    <div class="row">
      <button class="btn" data-act="retake">${p.galerie ? '↻ Vybrat jinou' : '↻ Znovu vyfotit'}</button>
      <button class="btn" data-act="showstav" ${stavOpen ? 'hidden' : ''}>✎ Zapsat stav</button>
    </div>
    <div id="stavbox" ${stavOpen ? '' : 'hidden'}>
      <label class="f" for="stav">Stav měřidla (nepovinné)</label>
      <input class="f" id="stav" inputmode="decimal" autocomplete="off" placeholder="${m.posledni ? 'minule ' + esc(m.posledni) : 'např. 12345,6'}" value="${esc(old ? old.stav : '')}">
      <label class="f" for="pozn">Poznámka (nepovinné)</label>
      <input class="f" id="pozn" autocomplete="off" ${p.galerie ? 'placeholder="kdo a kdy ji vyfotil"' : ''} value="${esc(old ? old.poznamka : '')}">
      <button class="btn primary" data-act="save">✓ Uložit i se stavem</button>
    </div>
  </main>`;
}

function viewDetail(id) {
  const m = S.meters.find((x) => x.id === id);
  const r = S.readings.get(id);
  if (!m || !r) { location.replace('#/'); return ''; }
  setTimeout(async () => {
    const p = await photoGet(id);
    const img = document.getElementById('detimg');
    if (p && img) { const url = URL.createObjectURL(new Blob([p.buf], { type: p.type })); img.src = url; img.onload = () => URL.revokeObjectURL(url); }
  });
  return bar(m.meridlo + (m.tarif ? ' – ' + m.tarif : ''), m.adresa, { back: true }) + `<main>
    <img class="photo" id="detimg" alt="Fotka měřidla">
    <div class="card" style="margin-top:10px">
      <dl class="meta">
        <dt>${r.galerie ? 'Vloženo z galerie' : 'Odečteno'}</dt><dd>${esc(fmtCas(r.takenAt))}${r.jmeno ? ' · ' + esc(r.jmeno) : ''}</dd>
        ${m.umisteni ? `<dt>Umístění</dt><dd>${esc(m.umisteni)}</dd>` : ''}
        ${m.vc ? `<dt>Výr. číslo</dt><dd>${esc(m.vc)}</dd>` : ''}
        ${m.posledni ? `<dt>Minule</dt><dd>${esc(m.posledni)}</dd>` : ''}
        <dt>Zapsaný stav</dt><dd>${r.stav ? esc(r.stav) : '—'}</dd>
        ${r.poznamka ? `<dt>Poznámka</dt><dd>${esc(r.poznamka)}</dd>` : ''}
        <dt>Odesláno</dt><dd>${r.sentAt ? esc(fmtCas(r.sentAt)) : 'zatím ne'}</dd>
      </dl>
    </div>
    <button class="btn" data-act="shoot" data-id="${m.id}">📷 Vyfotit znovu</button>
    <button class="btn" data-act="gallery" data-id="${m.id}">Vložit jinou fotku z galerie</button>
    <button class="btn" data-act="editstav" data-id="${m.id}">✎ Zapsat / upravit stav</button>
    <button class="btn danger" data-act="delreading" data-id="${m.id}">Smazat tento odečet</button>
  </main>`;
}

function viewEditStav(id) {
  const m = S.meters.find((x) => x.id === id);
  const r = S.readings.get(id);
  if (!m || !r) { location.replace('#/'); return ''; }
  return bar('Stav měřidla', `${m.meridlo}${m.tarif ? ' ' + m.tarif : ''} · ${m.adresa}`, { back: true }) + `<main>
    <label class="f" for="stav">Stav měřidla</label>
    <input class="f" id="stav" inputmode="decimal" autocomplete="off" placeholder="${m.posledni ? 'minule ' + esc(m.posledni) : ''}" value="${esc(r.stav)}">
    <label class="f" for="pozn">Poznámka</label>
    <input class="f" id="pozn" autocomplete="off" value="${esc(r.poznamka)}">
    <button class="btn primary big" data-act="savestav" data-id="${id}">Uložit</button>
    <p class="hint">Změna stavu se projeví v souhrnu při příštím odeslání.</p>
  </main>`;
}

function viewSend() {
  const vis = visibleMeters();
  const done = vis.filter(isDone).length;
  const unsent = unsentCount();
  const totalBytes = [...S.readings.values()].reduce((a, r) => a + (r.size || 0), 0);
  let partsHtml = '';
  if (S.sendParts) {
    partsHtml = '<h2>Připraveno k odeslání</h2>' + S.sendParts.map((p, i) => `
      <button class="btn ${p.sent ? '' : 'blue'} big" data-act="sharepart" data-i="${i}">
        ${p.sent ? '✓ ' : '📤 '}${p.total > 1 ? `Odeslat část ${p.n}/${p.total}` : 'Odeslat'} – ${p.ids.length} fotek, ${fmtMB(p.bytes)}
      </button>`).join('') +
      `<p class="hint">Otevře se nabídka „Sdílet“ – zvolte e-mail (Gmail, Outlook…)${S.settings.email ? ` a pošlete na <b>${esc(S.settings.email)}</b>` : ''}. Souhrn (tabulka CSV, otevře se v Excelu) je přiložen u první části.</p>`;
  }
  return bar('Odeslat odečty', `k ${fmtDatum(S.settings.datum)}`, { back: true }) + `<main>
    <div class="card">
      <dl class="meta">
        <dt>Odečteno</dt><dd>${done} z ${vis.length} odečtů</dd>
        <dt>Neodesláno</dt><dd>${unsent} fotek</dd>
        <dt>V telefonu</dt><dd>${S.readings.size} fotek, ${fmtMB(totalBytes)}</dd>
      </dl>
    </div>
    ${plochaBanner()}
    ${!S.settings.jmeno ? '<div class="banner info">V nastavení vyplňte své jméno, ať je jasné, od koho odečty jsou.</div>' : ''}
    ${partsHtml || `
      <button class="btn blue big" data-act="prepare" data-only="1" ${unsent ? '' : 'disabled'}>📤 Odeslat neodeslané (${unsent})</button>
      <button class="btn" data-act="prepare" data-only="0" ${S.readings.size ? '' : 'disabled'}>Odeslat znovu všechno (${S.readings.size})</button>`}
    <h2>Jiná možnost</h2>
    <button class="btn" data-act="zip" ${S.readings.size ? '' : 'disabled'}>⬇︎ Stáhnout vše jako ZIP (fotky + souhrn)</button>
    <p class="hint">Fotky zůstávají v telefonu i po odeslání, dokud je v nastavení nesmažete.</p>
  </main>`;
}

function viewWho() {
  const p = S.importPreview;
  if (!p) { location.replace('#/'); return ''; }
  const btns = p.kolegove.map((k) => {
    const n = p.meters.filter((m) => m.kolega === k).length;
    return `<button class="btn" data-act="pickwho" data-k="${esc(k)}">${esc(k)} <span class="small">(${n} měřidel)</span></button>`;
  }).join('');
  return bar('Kdo jste?', `V tabulce je ${p.meters.length} měřidel`, {}) + `<main>
    <p class="hint">Vyberte své jméno – zobrazí se jen vaše objekty.</p>
    ${btns}
    <button class="btn link" data-act="pickwho" data-k="">Zobrazit všechna měřidla</button>
  </main>`;
}

function viewSettings() {
  const s = S.settings;
  const kol = [...new Set(S.meters.map((m) => m.kolega).filter(Boolean))];
  return bar('Nastavení', `verze ${APP_VERSION}`, { back: true }) + `<main>
    <div class="card">
      <label class="f" for="s-jmeno">Vaše jméno (bude na fotkách a v souhrnu)</label>
      <input class="f" id="s-jmeno" value="${esc(s.jmeno)}" autocomplete="name">
      <label class="f" for="s-email">Komu posílat (e-mail, zobrazí se při odesílání)</label>
      <input class="f" id="s-email" type="email" value="${esc(s.email)}" autocomplete="off">
      <label class="f" for="s-datum">Odečet k datu</label>
      <input class="f" id="s-datum" type="date" value="${esc(s.datum)}">
      ${kol.length ? `<label class="f" for="s-kolega">Zobrazovat objekty kolegy</label>
      <select class="f" id="s-kolega"><option value="">— všechny —</option>${kol.map((k) => `<option ${norm(k) === norm(s.kolega) ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select>` : ''}
      <button class="btn primary" data-act="savesettings">Uložit nastavení</button>
    </div>
    <h2>Seznam měřidel</h2>
    <p class="hint">Načteno ${S.meters.length} měřidel. Při načtení nového seznamu zůstanou odečty u měřidel, která v něm jsou se stejnou adresou, názvem, umístěním a výrobním číslem.</p>
    <button class="btn" data-act="import">📄 Načíst (nový) seznam z Excelu</button>
    <button class="btn" data-act="demo">Nahrát ukázková data</button>
    <button class="btn link" data-act="template">Stáhnout vzor tabulky</button>
    <h2>Smazání</h2>
    <button class="btn danger" data-act="delsent">Smazat z telefonu odeslané fotky</button>
    <button class="btn danger" data-act="wipe">Smazat všechny odečty (nový odečtový rok)</button>
    <p class="hint">Aplikace nic neposílá na žádný server – vše je jen v tomto telefonu, dokud to sami neodešlete.</p>
  </main>`;
}

/* ------------------------------------------------------------------ */
/* Směrování a události                                                */
/* ------------------------------------------------------------------ */
function render() {
  const h = location.hash || '#/';
  let html;
  if (h.startsWith('#/objekt/')) html = viewObject(decodeURIComponent(h.slice(9)));
  else if (h.startsWith('#/potvrdit')) html = viewConfirm();
  else if (h.startsWith('#/meridlo/')) html = viewDetail(h.slice(10));
  else if (h.startsWith('#/stav/')) html = viewEditStav(h.slice(7));
  else if (h.startsWith('#/odeslat')) html = viewSend();
  else if (h.startsWith('#/nastaveni')) html = viewSettings();
  else if (h.startsWith('#/kdo')) html = viewWho();
  else html = viewHome();
  if (!html) return;
  app.innerHTML = html;
  if (S.flash) {
    const el = document.getElementById('it-' + S.flash);
    const next = app.querySelector('.item.dalsi') || el;
    if (next) next.scrollIntoView({ block: 'center', behavior: 'smooth' });
    S.flash = null;
  } else {
    window.scrollTo(0, 0);
  }
}
window.addEventListener('hashchange', () => {
  if (!location.hash.startsWith('#/odeslat')) S.sendParts = null;
  S.galerieDum = null; // výběr z galerie platí jen pro jednu fotku, pak se zase fotí
  render();
});

app.addEventListener('input', (e) => {
  if (e.target.dataset.act === 'search') {
    S.search = e.target.value;
    const pos = e.target.selectionStart;
    render();
    const inp = app.querySelector('.search');
    if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch (er) { /* */ } }
  }
});

app.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act],[data-go]');
  if (!el) return;
  if (el.dataset.go) { go(el.dataset.go); return; }
  const act = el.dataset.act;
  const id = el.dataset.id;
  switch (act) {
    case 'back':
      if (history.length > 1) history.back(); else location.replace('#/');
      break;
    case 'import': xlsInput.value = ''; xlsInput.click(); break;
    case 'template': downloadTemplate(); break;
    case 'demo':
      if (S.meters.length && !S.settings.demo && !confirm('Nahradit současný seznam měřidel ukázkovými daty? Odečty skutečných měřidel zůstanou v telefonu, ale nebudou vidět, dokud znovu nenačtete svůj Excel.')) break;
      await loadDemo();
      location.hash === '#/' ? render() : location.replace('#/');
      break;
    case 'shoot': shoot(id); break;
    case 'detail': go('#/meridlo/' + id); break;
    case 'gallery': fromGallery(id); break;
    case 'galmode': {
      S.galerieDum = S.galerieDum ? null : el.dataset.adresa;
      render();
      const gi = document.getElementById('galinfo');
      if (gi) gi.scrollIntoView({ block: 'center' });
      break;
    }
    case 'retake': (S.pending.galerie ? fromGallery : shoot)(S.pending.meterId); break;
    case 'showstav':
      document.getElementById('stavbox').hidden = false;
      el.hidden = true;
      document.getElementById('stav').focus();
      break;
    case 'save': {
      const stav = (document.getElementById('stav') || {}).value || '';
      const poznamka = (document.getElementById('pozn') || {}).value || '';
      el.disabled = true;
      try {
        await savePending({ stav: stav.trim(), poznamka: poznamka.trim() });
        if (navigator.vibrate) navigator.vibrate(40);
        history.back();
      } catch (er) {
        el.disabled = false;
        alert('Uložení se nepovedlo: ' + er.message);
      }
      break;
    }
    case 'editstav': go('#/stav/' + id); break;
    case 'savestav': {
      const r = S.readings.get(id);
      r.stav = document.getElementById('stav').value.trim();
      r.poznamka = document.getElementById('pozn').value.trim();
      r.sentAt = null; // změna → poslat znovu
      await readingPut(r);
      toast('Uloženo');
      history.back();
      break;
    }
    case 'delreading':
      if (confirm('Opravdu smazat fotku a odečet tohoto měřidla?')) {
        await readingDel(id); await photoDel(id);
        S.readings.delete(id);
        history.back();
      }
      break;
    case 'prepare':
      busy(true, 'Připravuji fotky…');
      try { S.sendParts = await prepareParts(el.dataset.only === '1'); } catch (er) { alert('Chyba: ' + er.message); }
      busy(false);
      render();
      break;
    case 'sharepart': await sharePart(S.sendParts[+el.dataset.i]); break;
    case 'zip': await downloadZip(false); break;
    case 'pickwho': await finishImport(el.dataset.k); break;
    case 'savesettings': {
      S.settings.jmeno = document.getElementById('s-jmeno').value.trim();
      S.settings.email = document.getElementById('s-email').value.trim() || ODECTY_EMAIL;
      S.settings.datum = document.getElementById('s-datum').value || DEFAULT_SETTINGS.datum;
      const k = document.getElementById('s-kolega');
      if (k) S.settings.kolega = k.value;
      await saveSettings();
      toast('Nastavení uloženo');
      history.back();
      break;
    }
    case 'delsent': {
      const sent = [...S.readings.values()].filter((r) => r.sentAt);
      if (!sent.length) { toast('Žádné odeslané fotky'); break; }
      if (confirm(`Smazat ${sent.length} odeslaných fotek z telefonu? Měřidla pak budou zase šedá.`)) {
        for (const r of sent) { await readingDel(r.meterId); await photoDel(r.meterId); S.readings.delete(r.meterId); }
        toast('Smazáno'); render();
      }
      break;
    }
    case 'wipe':
      if (confirm('Smazat VŠECHNY fotky a odečty z telefonu?') && confirm('Opravdu? Neodeslané fotky budou ztraceny.')) {
        await clearAllReadings(); S.readings.clear(); toast('Vše smazáno'); render();
      }
      break;
  }
});

xlsInput.addEventListener('change', () => {
  const f = xlsInput.files && xlsInput.files[0];
  if (f) importFile(f);
});

/* ------------------------------------------------------------------ */
/* Start                                                               */
/* ------------------------------------------------------------------ */
(async function start() {
  try {
    await loadState();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  } catch (e) {
    app.innerHTML = `<main><div class="card"><b>Aplikace nemůže ukládat data v tomto prohlížeči.</b><p>${esc(e.message || e)}</p><p>Nepoužívejte anonymní/soukromé okno.</p></div></main>`;
    return;
  }
  if (location.hash.startsWith('#/potvrdit') || location.hash.startsWith('#/kdo')) location.replace('#/');
  render();
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();

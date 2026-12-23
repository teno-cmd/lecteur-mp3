'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/* ---------- Stockage local (IndexedDB) ---------- */
let db;
const openDb = () => new Promise((ok, ko) => {
  const r = indexedDB.open('lecteur-mp3', 2);
  r.onupgradeneeded = () => {
    const has = n => r.result.objectStoreNames.contains(n);
    if (!has('tracks')) r.result.createObjectStore('tracks', { keyPath: 'id' }); // infos + pochette
    if (!has('files')) r.result.createObjectStore('files');                      // les MP3
    if (!has('playlists')) r.result.createObjectStore('playlists', { keyPath: 'id' });
  };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => ko(r.error);
});
const get = (store, key) => new Promise((ok, ko) => {
  const s = db.transaction(store).objectStore(store);
  const r = key === undefined ? s.getAll() : s.get(key);
  r.onsuccess = () => ok(r.result);
  r.onerror = () => ko(r.error);
});
const write = fn => new Promise((ok, ko) => {
  const t = db.transaction(['tracks', 'files', 'playlists'], 'readwrite');
  t.oncomplete = () => ok();
  t.onerror = t.onabort = () => ko(t.error);
  fn(t.objectStore('tracks'), t.objectStore('files'), t.objectStore('playlists'));
});

/* ---------- Lecture des étiquettes ID3v2 (titre, artiste, pochette) ---------- */
function decodeText(b) {
  if (!b.length) return '';
  const enc = ['windows-1252', 'utf-16', 'utf-16be', 'utf-8'][b[0]];
  if (!enc) return '';
  let d = b.subarray(1), label = enc;
  if (b[0] === 1 && d[0] === 0xFE && d[1] === 0xFF) label = 'utf-16be';
  return new TextDecoder(label).decode(d).replace(/^\uFEFF/, '').split('\0').filter(Boolean).join(', ').trim();
}
const deUnsync = b => {
  const out = new Uint8Array(b.length);
  let n = 0;
  for (let i = 0; i < b.length; i++) {
    out[n++] = b[i];
    if (b[i] === 0xFF && b[i + 1] === 0) i++;
  }
  return out.subarray(0, n);
};
async function readTags(file) {
  const tags = {};
  const h = new Uint8Array(await file.slice(0, 10).arrayBuffer());
  if (h.length < 10 || h[0] !== 0x49 || h[1] !== 0x44 || h[2] !== 0x33) return tags;
  const synch = (a, i) => a[i] << 21 | a[i + 1] << 14 | a[i + 2] << 7 | a[i + 3];
  const big = (a, i) => (a[i] << 24 | a[i + 1] << 16 | a[i + 2] << 8 | a[i + 3]) >>> 0;
  const v = h[3];
  let b = new Uint8Array(await file.slice(10, 10 + synch(h, 6)).arrayBuffer());
  if (h[5] & 0x80 && v < 4) b = deUnsync(b);
  let p = 0;
  if (h[5] & 0x40 && v > 2) p = v === 4 ? synch(b, 0) : big(b, 0) + 4;
  const idLen = v === 2 ? 3 : 4, head = v === 2 ? 6 : 10;
  while (p + head < b.length && b[p]) {
    const id = String.fromCharCode(...b.subarray(p, p + idLen));
    const size = v === 2 ? b[p + 3] << 16 | b[p + 4] << 8 | b[p + 5] : v === 4 ? synch(b, p + 4) : big(b, p + 4);
    if (!size || p + head + size > b.length) break;
    let d = b.subarray(p + head, p + head + size);
    if (v === 4) {
      const f = b[p + 9];
      if (f & 1) d = d.subarray(4);
      if (f & 2) d = deUnsync(d);
    }
    if (id === 'TIT2' || id === 'TT2') tags.title = decodeText(d);
    else if (id === 'TPE1' || id === 'TP1') tags.artist = decodeText(d);
    else if (id === 'TALB' || id === 'TAL') tags.album = decodeText(d);
    else if (id === 'TRCK' || id === 'TRK') tags.no = parseInt(decodeText(d), 10) || 0;
    else if ((id === 'APIC' || id === 'PIC') && !tags.picture) {
      let i = 1;
      if (id === 'PIC') i = 4; else { while (i < d.length && d[i]) i++; i++; }
      i++; // type d'image
      if (d[0] === 1 || d[0] === 2) { while (i < d.length && (d[i] || d[i + 1])) i += 2; i += 2; }
      else { while (i < d.length && d[i]) i++; i++; }
      if (i < d.length) tags.picture = new Blob([d.slice(i)]);
    }
    p += head + size;
  }
  return tags;
}
// Couleur dominante de la pochette, assombrie pour rester lisible sous du texte blanc.
function mainColor(src) {
  const c = document.createElement('canvas');
  c.width = c.height = 24;
  const x = c.getContext('2d');
  x.drawImage(src, 0, 0, 24, 24);
  const p = x.getImageData(0, 0, 24, 24).data, bins = Array.from({ length: 12 }, () => [0, 0, 0, 0]);
  for (let i = 0; i < p.length; i += 4) {
    const [r, g, b] = [p[i], p[i + 1], p[i + 2]], max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    if (d < 24) continue;
    const h = (max === r ? (g - b) / d + 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) % 6;
    const w = d / 255, bin = bins[Math.floor(h * 2) % 12];
    bin[0] += w; bin[1] += h * 60 * w; bin[2] += d / max * w;
  }
  const best = bins.reduce((a, b) => b[0] > a[0] ? b : a);
  if (best[0] < 3) return 'hsl(0 0% 30%)';
  return `hsl(${Math.round(best[1] / best[0])} ${Math.round(Math.min(60, best[2] / best[0] * 70))}% 30%)`;
}
async function shrink(picture) {
  const url = URL.createObjectURL(picture);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const color = mainColor(c);
    return { cover: await new Promise(ok => c.toBlob(ok, 'image/jpeg', .85)), color };
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}
const readDuration = file => new Promise(ok => {
  const a = new Audio(), url = URL.createObjectURL(file);
  const done = d => { clearTimeout(t); a.removeAttribute('src'); a.load(); URL.revokeObjectURL(url); ok(d); };
  const t = setTimeout(() => done(0), 3000);
  a.preload = 'metadata';
  a.onloadedmetadata = () => done(isFinite(a.duration) ? a.duration : 0);
  a.onerror = () => { if (a.getAttribute('src')) done(0); };
  a.src = url;
});


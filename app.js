'use strict';
const audio = $('#audio'), view = $('#view');
let tracks = [], playlists = [];

/* ---------- Outils ---------- */
const byId = id => tracks.find(t => t.id === id);
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const pad = n => String(n).padStart(2, '0');
const time = s => {
  s = Math.floor(s || 0);
  const m = Math.floor(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)}:${pad(m % 60)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
};
const long = s => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${pad(m % 60)} min`; };
const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const cmp = (a, b) => a.localeCompare(b, 'fr', { numeric: true, sensitivity: 'base' });
const artistOf = t => t.artist || 'Artiste inconnu';
const uniq = a => [...new Set(a)];
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on') || k === 'value') e[k] = v;
    else if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter(k => k !== null && k !== undefined && k !== false));
  return e;
}
const icon = name => {
  const ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'), u = document.createElementNS(ns, 'use');
  u.setAttribute('href', '#i-' + name);
  s.append(u);
  return s;
};
const setIcon = (b, name) => $('use', b).setAttribute('href', '#i-' + name);
const ib = (name, label, onclick, cls = '') => h('button', { class: 'ib ' + cls, 'aria-label': label, onclick }, icon(name));
let toastTimer;
function toast(msg, stay) {
  $('#toast').textContent = msg;
  $('#toast').classList.add('show');
  clearTimeout(toastTimer);
  if (!stay) toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 3000);
}
const saveTrack = t => write(ts => ts.put(t)).catch(() => toast("La modification n'a pas pu être enregistrée."));
const saveList = p => write((ts, fs, ps) => ps.put(p)).catch(() => toast("La playlist n'a pas pu être enregistrée."));

/* ---------- Pochettes et couleurs ---------- */
const covers = new Map();
function coverUrl(t) {
  if (t.cover && !covers.has(t.id)) covers.set(t.id, URL.createObjectURL(t.cover));
  return covers.get(t.id);
}
const hashColor = s => { let x = 7; for (const c of s) x = (x * 31 + c.codePointAt(0)) % 360; return `hsl(${x} 45% 32%)`; };
const colorOf = t => t.color || hashColor(t.album || t.title);
function paint(e, t) {
  const u = coverUrl(t);
  e.style.background = u ? `center/cover url("${u}")` : hashColor(t.album || t.title);
  e.replaceChildren(u ? '' : icon('note'));
  return e;
}
const art = (t, cls = '') => paint(h('span', { class: 'art ' + cls }), t);

/* ---------- Collections : playlist, artiste, album, likés, tout ---------- */
const hash = (kind, id) => `#/${kind}${id === undefined ? '' : '/' + encodeURIComponent(id)}`;
function collection(kind, id) {
  const c = { kind, id, hash: hash(kind, id) };
  if (kind === 'liked') return { ...c, name: 'Titres likés', type: 'Playlist', color: '#4a36b0', tracks: tracks.filter(t => t.liked).sort((a, b) => b.liked - a.liked) };
  if (kind === 'all') return { ...c, name: 'Tous les titres', type: 'Playlist', color: '#17613c', tracks };
  if (kind === 'playlist') {
    const p = playlists.find(x => x.id === id);
    if (!p) return null;
    const list = p.tracks.map(byId).filter(Boolean);
    return { ...c, name: p.name, type: 'Playlist', playlist: p, tracks: list, color: list[0] ? colorOf(list[0]) : '#444' };
  }
  if (kind !== 'artist' && kind !== 'album') return null;
  const list = kind === 'artist' ? tracks.filter(t => t.artist === id)
    : tracks.filter(t => t.album === id).sort((a, b) => (a.no || 999) - (b.no || 999) || cmp(a.title, b.title));
  if (!list.length) return null;
  return { ...c, name: id || 'Artiste inconnu', type: kind === 'artist' ? 'Artiste' : 'Album', tracks: list, color: colorOf(list.find(t => t.cover) || list[0]) };
}
function collArt(c) {
  if (c.kind === 'liked') return h('span', { class: 'art liked' }, icon('hearted'));
  if (c.kind === 'all') return h('span', { class: 'art all' }, icon('note'));
  const withCover = c.tracks.filter(t => t.cover);
  if (c.kind === 'playlist') {
    const four = uniq(withCover.map(t => t.album || t.id)).slice(0, 4).map(k => withCover.find(t => (t.album || t.id) === k));
    if (four.length === 4) return h('span', { class: 'art mosaic' }, four.map(t => { const s = h('span'); s.style.backgroundImage = `url("${coverUrl(t)}")`; return s; }));
  }
  const t = withCover[0] || c.tracks[0];
  return t ? art(t, c.kind === 'artist' ? 'round' : '') : h('span', { class: 'art' }, icon('note'));
}
const collSub = c => c.kind === 'artist' ? 'Artiste' : c.kind === 'album' ? `Album, ${uniq(c.tracks.map(artistOf)).length > 1 ? 'artistes variés' : artistOf(c.tracks[0])}` : `Playlist, ${plural(c.tracks.length, 'titre')}`;
const artists = () => uniq(tracks.map(t => t.artist)).sort(cmp).map(a => collection('artist', a));
const albums = () => uniq(tracks.map(t => t.album).filter(Boolean)).sort(cmp).map(a => collection('album', a));
const myLists = () => [...playlists].sort((a, b) => b.created - a.created).map(p => collection('playlist', p.id));

/* ---------- Lignes ---------- */
function trackRow(t, list, ctx, end) {
  const play = h('button', { onclick: () => t.id === currentId && ctx.hash === source.hash ? toggle() : playList(list(), ctx, t.id) },
    art(t), h('span', { class: 'txt' }, h('b', null, t.title), h('i', null, t.liked ? icon('hearted') : null, artistOf(t))),
    h('span', { class: 'eq' }, h('u'), h('u'), h('u')));
  return h('div', { class: 'item', 'data-id': t.id }, play, end || ib('more', `Options de ${t.title}`, () => trackSheet(t, ctx)));
}
const collRow = c => h('div', { class: 'item big' }, h('a', { href: c.hash }, collArt(c), h('span', { class: 'txt' }, h('b', null, c.name), h('i', null, collSub(c)))));
const card = (cover, title, sub, props) => h(props.href ? 'a' : 'button', { class: 'card', ...props }, cover, h('span', { class: 'txt' }, h('b', null, title), h('i', null, sub)));

/* ---------- Écrans ---------- */
const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
const emptyState = () => h('div', { class: 'empty' }, h('h2', null, 'Ajoute ta musique'),
  h('p', null, "Choisis des MP3 dans l'app Fichiers. Ils sont copiés ici et s'écoutent sans connexion."),
  h('button', { class: 'pill', onclick: () => pick() }, 'Ajouter des MP3'),
  h('p', { style: 'margin-top:18px' }, h('a', { class: 'pill ghost', href: '#/receive' }, 'Recevoir depuis mon PC')));

const screens = {
  home() {
    const hour = new Date().getHours();
    const out = [h('div', { class: 'head' }, h('h1', null, hour < 5 || hour >= 18 ? 'Bonsoir' : 'Bonjour'), ib('plus', 'Ajouter', addSheet))];
    if (!standalone && /iPhone|iPad|iPod/.test(navigator.userAgent))
      out.push(h('p', { class: 'note' }, "Pour installer l'appli : bouton Partager de Safari, puis « Sur l'écran d'accueil ». Ouvre-la depuis son icône avant d'ajouter ta musique."));
    if (!standalone && !/iPhone|iPad|iPod|Android/.test(navigator.userAgent))
      out.push(h('div', { class: 'note' }, h('p', null, 'Tu es sur ton PC ? Envoie tes MP3 directement sur ton iPhone.'), h('a', { class: 'pill', href: '#/send' }, 'Envoyer vers mon téléphone')));
    if (!tracks.length) return [...out, emptyState()];
    const quick = uniq([hash('liked'), hash('all'), ...recents, ...myLists().map(c => c.hash)]).map(fromHash).filter(Boolean).slice(0, 8);
    out.push(h('div', { class: 'tiles' }, quick.map(c => h('a', { class: 'tile', href: c.hash }, collArt(c), h('span', null, c.name)))));
    const shelf = (title, list) => {
      if (!list.length) return;
      const ctx = { name: title, hash: '#/home/' + title };
      out.push(h('h2', null, title), h('div', { class: 'row' }, list.map(t => card(art(t), t.title, artistOf(t), { onclick: () => playList(list, ctx, t.id) }))));
    };
    shelf('Écoutés récemment', tracks.filter(t => t.last).sort((a, b) => b.last - a.last).slice(0, 12));
    shelf('Tes titres préférés du moment', tracks.filter(t => t.plays > 1).sort((a, b) => b.plays - a.plays).slice(0, 12));
    shelf('Ajoutés récemment', [...tracks].sort((a, b) => (b.added || 0) - (a.added || 0)).slice(0, 12));
    const al = albums();
    if (al.length) out.push(h('h2', null, 'Tes albums'), h('div', { class: 'row' }, al.slice(0, 20).map(c => card(collArt(c), c.name, artistOf(c.tracks[0]), { href: c.hash }))));
    return out;
  },
  search() {
    const results = h('div'), field = h('input', { type: 'search', placeholder: 'Titre, artiste, album ou playlist', 'aria-label': 'Rechercher', autocomplete: 'off', autocorrect: 'off', value: query });
    const fill = () => {
      query = field.value;
      const q = norm(query.trim());
      if (!q) {
        const a = artists();
        results.replaceChildren(...(a.length ? [h('h2', null, 'Parcourir tes artistes'), h('div', { class: 'genres' }, a.map(c => {
          const g = h('a', { class: 'genre', href: c.hash }, h('span', null, c.name), art(c.tracks.find(t => t.cover) || c.tracks[0]));
          g.style.background = hashColor(c.name);
          return g;
        }))] : [emptyState()]));
        return;
      }
      const hit = c => norm(c.name).includes(q);
      const found = tracks.filter(t => norm(`${t.title} ${t.artist} ${t.album || ''}`).includes(q));
      const cs = [...artists().filter(hit), ...albums().filter(hit), ...[collection('liked'), ...myLists()].filter(hit)];
      const ctx = { name: `Recherche « ${query.trim()} »`, hash: '#/search/' + q };
      results.replaceChildren(...cs.slice(0, 6).map(collRow), ...found.map(t => trackRow(t, () => found, ctx)));
      if (!cs.length && !found.length) results.append(h('div', { class: 'empty' }, h('h2', null, 'Aucun résultat'), h('p', null, 'Vérifie l’orthographe ou essaie un autre mot.')));
      mark();
    };
    field.oninput = fill;
    fill();
    return [h('div', { class: 'head' }, h('h1', null, 'Rechercher')), field, results];
  },
  library() {
    const kinds = [['playlists', 'Playlists'], ['artists', 'Artistes'], ['albums', 'Albums'], ['titles', 'Titres']];
    const lists = [collection('liked'), collection('all'), ...myLists()];
    const out = [h('div', { class: 'head' }, h('h1', null, 'Bibliothèque'), ib('plus', 'Ajouter', addSheet)),
      h('div', { class: 'chips' }, kinds.map(([k, label]) => h('button', { class: 'chip', 'aria-pressed': String(filter === k), onclick: () => { filter = filter === k ? '' : k; render(); } }, label)))];
    if (!tracks.length && !playlists.length) return [...out, emptyState()];
    if (filter === 'titles') return [...out, ...tracks.map(t => trackRow(t, () => tracks, collection('all')))];
    const show = filter === 'artists' ? artists() : filter === 'albums' ? albums() : filter === 'playlists' ? lists : [...lists, ...albums(), ...artists()];
    if (!show.length) out.push(h('div', { class: 'empty' }, h('p', null, 'Rien ici pour le moment. Les albums viennent des informations contenues dans tes MP3.')));
    return [...out, ...show.map(collRow)];
  },
  collection(c) {
    const p = c.playlist, sum = c.tracks.reduce((a, t) => a + (t.duration || 0), 0);
    const hero = h('div', { class: 'hero' }, ib('back', 'Retour', back, 'back'), collArt(c), h('h1', null, c.name),
      h('p', null, c.tracks.length ? `${c.type}, ${plural(c.tracks.length, 'titre')}, ${long(sum)}` : c.type));
    hero.style.setProperty('--c', c.color);
    const go = h('button', { class: 'go', 'data-ctx': c.hash, 'aria-label': 'Lecture', onclick: () => source.hash === c.hash && currentId ? toggle() : playList(c.tracks, c) }, icon('play'));
    const out = [hero, h('div', { class: 'actions' },
      p && ib('plus', 'Ajouter des titres', () => fillSheet(p)), p && ib('more', 'Options de la playlist', () => listSheet(p)),
      c.kind === 'all' && ib('plus', 'Ajouter des MP3', () => pick()),
      h('span', { class: 'gap' }), c.tracks.length ? [ib('shuffle', 'Lecture aléatoire', toggleShuffle, 'shuffle'), go] : null)];
    if (!c.tracks.length) out.push(h('div', { class: 'empty', style: 'padding-top:24px' },
      h('p', null, c.kind === 'liked' ? 'Touche le cœur pendant la lecture pour retrouver tes titres ici.' : 'Cette playlist est vide.'),
      p && h('button', { class: 'pill', onclick: () => fillSheet(p) }, 'Ajouter des titres')));
    out.push(...c.tracks.map(t => trackRow(t, () => c.tracks, c)));
    return out;
  }
};

/* ---------- Navigation ---------- */
let query = '', filter = '', lastTab = 'home', shown = '', depth = 0;
const scrolls = new Map();
function fromHash(x) {
  const m = x.match(/^#\/(\w+)(?:\/(.*))?$/);
  if (!m) return null;
  try { return collection(m[1], m[2] === undefined ? undefined : decodeURIComponent(m[2])); } catch { return null; }
}
function render() {
  const key = location.hash || '#/home', tab = key.slice(2), c = fromHash(key);
  let nodes;
  if (['home', 'search', 'library'].includes(tab)) { lastTab = tab; nodes = screens[tab](); }
  else if (tab === 'send' || tab === 'receive') nodes = Transfer.screen(tab);
  else if (c) nodes = screens.collection(c);
  else { location.replace('#/' + lastTab); return; }
  if (tab !== 'send' && tab !== 'receive') Transfer.leave();
  if (nodes[0] !== view.firstChild) view.replaceChildren(...nodes);
  $$('nav a').forEach(a => a.hash === '#/' + lastTab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  mark();
}
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
addEventListener('scroll', () => { if (shown) scrolls.set(shown, scrollY); }, { passive: true });
let goingBack = false;
addEventListener('hashchange', () => {
  const key = location.hash;
  const tab = /^#\/(home|search|library)$/.test(key);
  render();
  shown = key;
  scrollTo(0, goingBack || tab ? scrolls.get(key) || 0 : 0);
  goingBack = false;
  depth++;
});
addEventListener('popstate', e => { if (e.state && e.state.seen) goingBack = true; else history.replaceState({ seen: true }, ''); });
function back() { if (depth > 0) history.back(); else location.hash = '#/' + lastTab; }

/* ---------- Feuilles du bas ---------- */
const sheetBox = $('#sheet');
function sheet(...nodes) {
  sheetBox.replaceChildren(...nodes.flat().filter(Boolean));
  sheetBox.scrollTop = 0;
  if (!sheetBox.open) sheetBox.showModal();
}
const closeSheet = () => { if (sheetBox.open) sheetBox.close(); };
sheetBox.onclick = e => { if (e.target === sheetBox && e.clientY < sheetBox.getBoundingClientRect().top) closeSheet(); };
const opt = (ic, label, fn, cls = '') => h('button', { class: 'opt ' + cls, onclick: fn }, icon(ic), label);
const closing = fn => () => { closeSheet(); fn(); };
function dangerOpt(label, again, fn) {
  let armed = false;
  const b = opt('trash', label, () => { if (armed) return closing(fn)(); armed = true; b.lastChild.textContent = again; }, 'danger');
  return b;
}
function form(title, fields, save) {
  const inputs = fields.map(([label, value]) => h('input', { type: 'text', 'aria-label': label, autocomplete: 'off', value }));
  sheet(h('h2', null, title), h('form', { onsubmit: e => { e.preventDefault(); closeSheet(); save(...inputs.map(i => i.value.trim())); } },
    fields.map(([label], i) => h('label', null, label, inputs[i])), h('button', { class: 'pill' }, 'Enregistrer')));
  inputs[0].focus();
}
function addSheet() {
  sheet(h('h2', null, 'Ajouter'), opt('note', 'Ajouter des MP3', closing(() => pick())),
    opt('receive', 'Recevoir depuis mon PC', closing(() => goTo('#/receive'))), opt('send', 'Envoyer vers mon téléphone', closing(() => goTo('#/send'))),
    opt('plus', 'Créer une playlist', () => newPlaylist()));
}
function newPlaylist(first) {
  form('Nouvelle playlist', [['Nom', `Ma playlist n° ${playlists.length + 1}`]], async name => {
    const p = { id: newId(), name: name || 'Ma playlist', created: Date.now(), tracks: first ? [first] : [] };
    playlists.push(p);
    await saveList(p);
    if (first) { toast(`Ajouté à ${p.name}`); render(); }
    else location.hash = hash('playlist', p.id);
  });
}
function trackSheet(t, ctx = {}) {
  const p = ctx.playlist;
  sheet(h('div', { class: 'for' }, art(t), h('span', { class: 'txt' }, h('b', null, t.title), h('i', null, artistOf(t)))),
    opt(t.liked ? 'hearted' : 'heart', t.liked ? 'Retirer des titres likés' : 'Liker', closing(() => like(t))),
    opt('plus', 'Ajouter à une playlist', () => chooseList(t)),
    p && opt('minus', 'Retirer de cette playlist', closing(async () => { p.tracks = p.tracks.filter(x => x !== t.id); await saveList(p); render(); })),
    opt('queue', "Ajouter à la file d'attente", closing(() => {
      if (!currentId) return playList([t], { name: 'File d’attente', hash: '#/queue' }, t.id);
      manual.push(t.id); prepareNext(); savePrefs(); toast("Ajouté à la file d'attente");
    })),
    opt('user', "Voir l'artiste", closing(() => goTo(hash('artist', t.artist)))),
    t.album && opt('disc', "Voir l'album", closing(() => goTo(hash('album', t.album)))),
    opt('pen', 'Modifier les informations', () => form('Modifier', [['Titre', t.title], ['Artiste', t.artist], ['Album', t.album || '']], async (title, artist, album) => {
      Object.assign(t, { title: title || t.title, artist, album });
      await saveTrack(t);
      sortTracks(); render();
      if (t.id === currentId) showTrack();
    })),
    dangerOpt("Supprimer de l'appli", 'Toucher encore pour supprimer', () => removeTrack(t)));
}
function goTo(x) { closePlayer(); location.hash = x; }
function chooseList(t) {
  sheet(h('h2', null, 'Ajouter à une playlist'), opt('plus', 'Nouvelle playlist', () => newPlaylist(t.id)),
    myLists().map(c => {
      const p = c.playlist, sub = h('i', null, collSub(c)), state = h('span', { class: 'ib on' }, p.tracks.includes(t.id) ? icon('check') : '');
      return h('div', { class: 'item' }, h('button', { onclick: async () => {
        const had = p.tracks.includes(t.id);
        p.tracks = had ? p.tracks.filter(x => x !== t.id) : [...p.tracks, t.id];
        state.replaceChildren(had ? '' : icon('check'));
        sub.textContent = `Playlist, ${plural(p.tracks.length, 'titre')}`;
        await saveList(p); render();
      } }, collArt(c), h('span', { class: 'txt' }, h('b', null, c.name), sub), state));
    }), h('button', { class: 'pill', style: 'width:100%;margin-top:14px', onclick: closeSheet }, 'Terminé'));
}
function fillSheet(p) {
  sheet(h('h2', null, `Ajouter à ${p.name}`), opt('note', 'Importer de nouveaux MP3', closing(() => pick(p.id))),
    tracks.map(t => {
      const state = h('span', { class: 'ib' }), draw = () => { const has = p.tracks.includes(t.id); state.replaceChildren(icon(has ? 'check' : 'plus')); state.classList.toggle('on', has); };
      draw();
      return h('div', { class: 'item' }, h('button', { onclick: async () => {
        p.tracks = p.tracks.includes(t.id) ? p.tracks.filter(x => x !== t.id) : [...p.tracks, t.id];
        draw(); await saveList(p); render();
      } }, art(t), h('span', { class: 'txt' }, h('b', null, t.title), h('i', null, artistOf(t))), state));
    }), h('button', { class: 'pill', style: 'width:100%;margin-top:14px;position:sticky;bottom:0', onclick: closeSheet }, 'Terminé'));
}
function listSheet(p) {
  sheet(h('h2', null, p.name), opt('pen', 'Renommer', () => form('Renommer la playlist', [['Nom', p.name]], async n => { p.name = n || p.name; await saveList(p); render(); })),
    dangerOpt('Supprimer la playlist', 'Toucher encore (les titres sont gardés)', async () => {
      try { await write((ts, fs, ps) => ps.delete(p.id)); } catch { return toast("La playlist n'a pas pu être supprimée."); }
      playlists = playlists.filter(x => x !== p);
      location.replace('#/library');
    }));
}
function queueSheet() {
  const line = (id, go, remove) => {
    const t = byId(id);
    return t && h('div', { class: 'item' }, h('button', { onclick: go }, art(t), h('span', { class: 'txt' }, h('b', null, t.title), h('i', null, artistOf(t)))), remove && ib('minus', `Retirer ${t.title}`, remove));
  };
  const after = order.slice(pos + 1, pos + 51), refresh = () => { prepareNext(); savePrefs(); queueSheet(); };
  sheet(h('h2', null, "File d'attente"), h('h3', null, 'En cours'), line(currentId, closeSheet),
    manual.length ? h('h3', null, "Suivants dans la file d'attente") : null,
    manual.map((id, i) => line(id, () => { manual.splice(0, i + 1); load(id, true).then(queueSheet); }, () => { manual.splice(i, 1); refresh(); })),
    after.length ? h('h3', null, `À suivre depuis ${source.name}`) : null,
    after.map((id, i) => line(id, () => { pos += i + 1; load(id, true).then(queueSheet); }, () => { order.splice(pos + 1 + i, 1); refresh(); })));
}
function sleepSheet() {
  const set = (label, at) => opt('moon', label, closing(() => { sleepAt = at; modes(); toast(at ? 'Minuterie activée' : 'Minuterie désactivée'); }));
  sheet(h('h2', null, 'Minuterie de sommeil'), [5, 15, 30, 60].map(m => set(m === 60 ? '1 heure' : `${m} minutes`, Date.now() + m * 60000)),
    set('Fin du titre', 'end'), sleepAt && set('Désactiver', 0));
}

/* ---------- Ajout de fichiers ---------- */
const sortTracks = () => tracks.sort((a, b) => cmp(a.title, b.title));
let pickFor = null;
function pick(playlistId) { pickFor = playlistId || null; $('#picker').click(); }
$('#picker').onchange = async e => { const files = [...e.target.files]; e.target.value = ''; await importFiles(files, pickFor); };
async function importFiles(files, playlistId) {
  let added = 0, known = 0, bad = 0, full = false;
  const ids = [];
  for (const [i, f] of files.entries()) {
    toast(`Ajout ${i + 1} sur ${files.length}…`, true);
    if (!/\.mp3$/i.test(f.name) && !/^audio\//.test(f.type)) { bad++; continue; }
    const same = tracks.find(t => t.name === f.name && t.size === f.size);
    if (same) { known++; ids.push(same.id); continue; }
    try {
      const tags = await readTags(f).catch(() => ({}));
      const base = f.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim(), cut = base.match(/^(.+?) - (.+)$/);
      const pic = tags.picture ? await shrink(tags.picture) : null;
      const t = {
        id: newId(), name: f.name, size: f.size, added: Date.now(),
        title: tags.title || (cut ? cut[2] : base) || 'Sans titre',
        artist: tags.artist || (!tags.title && cut ? cut[1] : ''),
        album: tags.album || '', no: tags.no || 0, duration: await readDuration(f),
        cover: pic && pic.cover, color: pic && pic.color, liked: 0, plays: 0, last: 0
      };
      const blob = new Blob([f], { type: f.type || 'audio/mpeg' });
      await write((ts, fs) => { ts.put(t); fs.put(blob, t.id); });
      tracks.push(t); ids.push(t.id); added++;
    } catch (err) {
      console.error(err);
      if (err && err.name === 'QuotaExceededError') { full = true; break; }
      bad++;
    }
  }
  sortTracks();
  const p = playlists.find(x => x.id === playlistId);
  if (p) { p.tracks = uniq([...p.tracks, ...ids]); await saveList(p); }
  render();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  toast([full && 'Plus assez de place', plural(added, 'titre') + ` ajouté${added > 1 ? 's' : ''}`, known && `${known} déjà présent${known > 1 ? 's' : ''}`, bad && `${bad} non lisible${bad > 1 ? 's' : ''}`].filter(Boolean).join(', '));
  return { added, known, bad, full };
}
async function removeTrack(t) {
  const { id } = t, touched = playlists.filter(p => p.tracks.includes(id));
  try {
    await write((ts, fs, ps) => { ts.delete(id); fs.delete(id); touched.forEach(p => ps.put({ ...p, tracks: p.tracks.filter(x => x !== id) })); });
  } catch { return toast("Le titre n'a pas pu être supprimé."); }
  touched.forEach(p => { p.tracks = p.tracks.filter(x => x !== id); });
  tracks = tracks.filter(x => x !== t);
  if (id === currentId) stop();
  const at = order.indexOf(id);
  order = order.filter(x => x !== id);
  if (at >= 0 && at <= pos) pos = Math.max(0, pos - 1);
  manual = manual.filter(x => x !== id);
  source.ids = source.ids.filter(x => x !== id);
  if (ready && ready.id === id) { URL.revokeObjectURL(ready.url); ready = null; }
  if (covers.has(id)) { URL.revokeObjectURL(covers.get(id)); covers.delete(id); }
  render(); prepareNext(); savePrefs();
  toast('Titre supprimé');
}

/* ---------- Lecture ---------- */
let currentId = null, source = { name: '', hash: '', ids: [] }, order = [], pos = 0, manual = [];
let shuffle = false, repeat = 0; // 0 non, 1 tout, 2 un seul
let url = null, ready = null, token = 0, seeking = false, resumeAt = 0, counted = false, sleepAt = 0, recents = [];
const prefs = (() => { try { return JSON.parse(localStorage.getItem('prefs2')) || {}; } catch { return {}; } })();
const savePrefs = () => {
  try { localStorage.setItem('prefs2', JSON.stringify({ id: currentId, at: resumeAt || audio.currentTime || 0, shuffle, repeat, source, order, pos, manual, recents })); } catch {}
};
function arrange(first) {
  order = [...source.ids];
  if (shuffle) {
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    if (first) order = [first, ...order.filter(x => x !== first)];
  }
  pos = Math.max(0, order.indexOf(first));
}
function playList(list, ctx, id) {
  if (!list.length) return;
  source = { name: ctx.name, hash: ctx.hash, ids: list.map(t => t.id) };
  arrange(id || (shuffle ? null : source.ids[0]));
  if (fromHash(ctx.hash)) recents = uniq([ctx.hash, ...recents]).slice(0, 8);
  return load(order[pos], true);
}
const peek = wrap => manual[0] || order[pos + 1] || (wrap ? order[0] : null);
function advance(wrap) {
  const id = peek(wrap);
  if (!id) return;
  if (manual.length) manual.shift(); else pos = pos + 1 < order.length ? pos + 1 : 0;
  if (id === currentId) { audio.currentTime = 0; play(); prepareNext(); } else load(id, true);
}
// Le titre suivant est préparé d'avance : écran verrouillé, iOS n'accepte
// l'enchaînement que s'il est lancé immédiatement à la fin du titre.
async function prepareNext() {
  const id = peek(true);
  if (!id || id === currentId || (ready && ready.id === id)) return;
  const blob = await get('files', id).catch(() => null);
  if (!blob || peek(true) !== id || (ready && ready.id === id)) return;
  if (ready) URL.revokeObjectURL(ready.url);
  ready = { id, url: URL.createObjectURL(blob) };
}
async function load(id, autoplay, at = 0) {
  const mine = ++token;
  let nextUrl;
  if (ready && ready.id === id) { nextUrl = ready.url; ready = null; }
  else {
    const blob = await get('files', id).catch(() => null);
    if (mine !== token) return;
    if (!blob) return toast('Ce fichier est introuvable.');
    nextUrl = URL.createObjectURL(blob);
  }
  const old = url;
  url = nextUrl; currentId = id; resumeAt = at; counted = false;
  audio.src = url;
  if (autoplay) play();
  if (old) URL.revokeObjectURL(old);
  showTrack(); savePrefs(); prepareNext();
}
function play() {
  const p = audio.play();
  if (p) p.catch(e => { if (e.name === 'NotSupportedError') toast('Ce fichier ne peut pas être lu.'); });
}
function toggle() { if (currentId) audio.paused ? play() : audio.pause(); }
const next = () => advance(true);
function prev() {
  if (audio.currentTime > 3 || order.length < 2) { audio.currentTime = 0; return play(); }
  if (order[pos] === currentId) pos = (pos - 1 + order.length) % order.length;
  load(order[pos], true);
}
function stop() {
  token++;
  audio.pause(); audio.removeAttribute('src'); audio.load();
  if (url) URL.revokeObjectURL(url);
  url = null; currentId = null; resumeAt = 0;
  $('#mini').hidden = true;
  closePlayer();
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
}
audio.onended = () => {
  if (sleepAt === 'end') { sleepAt = 0; return modes(); }
  if (repeat === 2) { audio.currentTime = 0; return play(); }
  advance(repeat === 1);
};
audio.onplay = audio.onpause = () => {
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing';
  mark(); savePrefs();
};
audio.onloadedmetadata = () => {
  if (resumeAt) { audio.currentTime = resumeAt; resumeAt = 0; }
  const t = byId(currentId);
  if (t && !t.duration && isFinite(audio.duration)) { t.duration = audio.duration; saveTrack(t); }
  progress();
};
let lastSave = 0;
audio.ontimeupdate = () => {
  progress();
  if (typeof sleepAt === 'number' && sleepAt && Date.now() > sleepAt) { sleepAt = 0; audio.pause(); modes(); }
  const t = byId(currentId);
  if (t && !counted && !audio.paused && audio.currentTime > Math.min(30, (audio.duration || 60) / 2)) {
    counted = true; t.plays = (t.plays || 0) + 1; t.last = Date.now(); saveTrack(t);
    if ((location.hash || '#/home') === '#/home') render();
  }
  if (Date.now() - lastSave > 5000) { lastSave = Date.now(); savePrefs(); }
};
audio.onseeked = progress;

function progress() {
  const t = byId(currentId), d = isFinite(audio.duration) && audio.duration || (t && t.duration) || 0, s = $('#seek');
  s.max = d || 1;
  if (!seeking) s.value = resumeAt || audio.currentTime;
  const k = d ? Math.min(1, s.value / d) : 0;
  s.style.setProperty('--p', `${k * 100}%`);
  s.setAttribute('aria-valuetext', `${time(s.value)} sur ${time(d)}`);
  $('.bar div').style.transform = `scaleX(${k})`;
  $('#now').textContent = time(s.value);
  $('#total').textContent = time(d);
  if (d && navigator.mediaSession && navigator.mediaSession.setPositionState) {
    try { navigator.mediaSession.setPositionState({ duration: d, position: Math.min(audio.currentTime, d), playbackRate: 1 }); } catch {}
  }
}
function showTrack() {
  const t = byId(currentId);
  if (!t) return;
  for (const box of [$('#mini'), $('#player')]) {
    paint($('.art', box), t);
    $('.txt b', box).textContent = t.title;
    $('.txt i', box).textContent = artistOf(t);
    box.style.setProperty('--c', colorOf(t));
  }
  $('#from').textContent = source.name;
  $('#mini').hidden = false;
  mark(); progress();
  if ('mediaSession' in navigator) {
    const c = coverUrl(t);
    navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist || '', album: t.album || '',
      artwork: [c ? { src: c, sizes: '600x600', type: 'image/jpeg' } : { src: new URL('icon-512.png', location.href).href, sizes: '512x512', type: 'image/png' }] });
  }
}
// Met à jour tout ce qui dépend de la lecture sans redessiner l'écran.
function mark() {
  const on = !audio.paused, t = byId(currentId), flip = (b, x) => { setIcon(b, x ? 'pause' : 'play'); b.setAttribute('aria-label', x ? 'Pause' : 'Lecture'); };
  document.body.classList.toggle('playing', on);
  $$('.toggle').forEach(b => flip(b, on));
  $$('.go').forEach(b => flip(b, on && b.dataset.ctx === source.hash));
  $$('.item[data-id]').forEach(e => e.classList.toggle('current', e.dataset.id === currentId));
  $$('.like').forEach(b => {
    const l = !!(t && t.liked);
    setIcon(b, l ? 'hearted' : 'heart'); b.classList.toggle('on', l); b.setAttribute('aria-label', l ? 'Retirer des titres likés' : 'Liker');
  });
  modes();
}
function modes() {
  $$('.shuffle').forEach(b => { b.classList.toggle('on', shuffle); b.setAttribute('aria-pressed', shuffle); });
  $('#repeat').classList.toggle('on', repeat > 0);
  $('#repeat').setAttribute('aria-label', ['Répétition désactivée', 'Répéter tout', 'Répéter ce titre'][repeat]);
  $('#repeat em').textContent = repeat === 2 ? '1' : '';
  $('#sleep').classList.toggle('on', !!sleepAt);
}
async function like(t) {
  t.liked = t.liked ? 0 : Date.now();
  mark();
  toast(t.liked ? 'Ajouté aux titres likés' : 'Retiré des titres likés');
  await saveTrack(t);
  render();
}
function toggleShuffle() { shuffle = !shuffle; if (order.length) arrange(order[pos]); modes(); savePrefs(); prepareNext(); }

$$('.toggle').forEach(b => { b.onclick = toggle; });
$$('.like').forEach(b => { b.onclick = () => { const t = byId(currentId); if (t) like(t); }; });
$('#next').onclick = next;
$('#prev').onclick = prev;
$('#player .shuffle').onclick = toggleShuffle;
$('#repeat').onclick = () => { repeat = (repeat + 1) % 3; modes(); savePrefs(); };
$('#queue').onclick = queueSheet;
$('#sleep').onclick = sleepSheet;
$('#playerMore').onclick = () => { const t = byId(currentId); if (t) trackSheet(t); };
$('#seek').oninput = () => { seeking = true; progress(); };
$('#seek').onchange = () => {
  const v = +$('#seek').value;
  if (audio.readyState) audio.currentTime = v; else resumeAt = v;
  seeking = false; progress();
};
const rest = [view, $('#mini'), $('nav')];
function openPlayer() { $('#player').inert = false; $('#player').classList.add('open'); rest.forEach(e => { e.inert = true; }); document.body.style.overflow = 'hidden'; }
function closePlayer() { $('#player').inert = true; $('#player').classList.remove('open'); rest.forEach(e => { e.inert = false; }); document.body.style.overflow = ''; }
$('#openPlayer').onclick = openPlayer;
$('#closePlayer').onclick = closePlayer;
addEventListener('keydown', e => { if (e.key === 'Escape' && !sheetBox.open) closePlayer(); });

// Glisser : gauche/droite change de titre, haut/bas ouvre ou ferme le lecteur.
function swipe(zone, moving, on) {
  let x, y;
  const end = e => {
    if (x === undefined) return;
    const p = e.changedTouches[0], dx = p.clientX - x, dy = p.clientY - y;
    x = undefined; moving.style.transform = '';
    if (e.type === 'touchcancel') return;
    if (Math.abs(dx) > Math.abs(dy)) { if (dx < -60) next(); else if (dx > 60) prev(); }
    else if (on.up && dy < -40) on.up(); else if (on.down && dy > 70) on.down();
  };
  zone.addEventListener('touchstart', e => { x = e.touches[0].clientX; y = e.touches[0].clientY; }, { passive: true });
  zone.addEventListener('touchmove', e => { const dx = e.touches[0].clientX - x, dy = e.touches[0].clientY - y; moving.style.transform = Math.abs(dx) > Math.abs(dy) ? `translateX(${dx * .8}px)` : ''; }, { passive: true });
  zone.addEventListener('touchend', end);
  zone.addEventListener('touchcancel', end);
}
swipe($('.stage'), $('#player .art'), { down: closePlayer });
swipe($('.top'), $('.top > div'), { down: closePlayer });
swipe($('#openPlayer'), $('#mini .txt'), { up: openPlayer });

if ('mediaSession' in navigator) {
  const on = (a, f) => { try { navigator.mediaSession.setActionHandler(a, f); } catch {} };
  on('play', play); on('pause', () => audio.pause()); on('nexttrack', next); on('previoustrack', prev);
  on('seekto', d => { audio.currentTime = d.seekTime; });
}

/* ---------- Démarrage ---------- */
(async () => {
  if ('serviceWorker' in navigator) {
    // Nouvelle version installée : on recharge, sauf si une lecture ou un transfert est en cours.
    const had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && audio.paused && !Transfer.busy) location.reload(); });
    navigator.serviceWorker.register('sw.js').catch(console.error);
  }
  try {
    db = await openDb();
    [tracks, playlists] = await Promise.all([get('tracks'), get('playlists')]);
  } catch (e) {
    console.error(e);
    return toast('Le stockage est bloqué. Quitte la navigation privée puis réessaie.', true);
  }
  shuffle = !!prefs.shuffle; repeat = prefs.repeat || 0; recents = prefs.recents || [];
  sortTracks();
  history.replaceState({ seen: true }, '');
  render();
  shown = location.hash || '#/home';
  if (prefs.id && byId(prefs.id) && prefs.source) {
    const alive = a => (a || []).filter(byId);
    source = { ...prefs.source, ids: alive(prefs.source.ids) };
    order = alive(prefs.order); manual = alive(prefs.manual);
    pos = Math.max(0, Math.min(prefs.pos || 0, order.length - 1));
    load(prefs.id, false, prefs.at || 0);
  }
})();
addEventListener('pagehide', savePrefs);

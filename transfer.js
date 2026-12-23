'use strict';
/* Envoi de MP3 d'un appareil à l'autre (PC vers iPhone).
   Le téléphone affiche un code, le PC le saisit, puis les fichiers passent par
   une connexion WebRTC chiffrée. Le serveur PeerJS ne sert qu'à la mise en relation. */
const Transfer = (() => {
  const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ', PREFIX = 'mesmp3-v1-', CHUNK = 65536;
  let peer = null, conn = null, node = null, kind = '', wake = null, busy = false, generation = 0;

  const newCode = () => {
    let s = '';
    while (s.length < 6) { const n = crypto.getRandomValues(new Uint8Array(1))[0]; if (n < 248) s += ALPHABET[n % 31]; }
    return s;
  };
  const say = (o, c = conn) => { if (c && c.open) c.send(JSON.stringify(o)); };
  async function awake(on) {
    try {
      if (on && !wake && navigator.wakeLock) { wake = await navigator.wakeLock.request('screen'); wake.onrelease = () => { wake = null; }; }
      else if (!on && wake) { await wake.release(); wake = null; }
    } catch {}
  }
  function stop() {
    generation++;
    if (peer) peer.destroy();
    peer = conn = node = null; kind = ''; busy = false;
    awake(false);
  }
  const netError = e => e.type === 'peer-unavailable' ? "Aucun téléphone avec ce code. Vérifie-le, et garde l'écran « Recevoir » ouvert sur l'iPhone."
    : ['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type) ? 'Connexion internet nécessaire pour relier les deux appareils.'
    : e.type === 'browser-incompatible' ? 'Ce navigateur ne permet pas le transfert.' : 'La connexion a échoué. Réessaie.';
  const page = (title, ...kids) => h('div', { class: 'transfer' }, h('div', { class: 'head' }, ib('back', 'Retour', back, 'back'), h('h1', null, title)), kids);

  /* ----- Téléphone : recevoir ----- */
  function receive() {
    const code = h('div', { class: 'code', 'aria-label': 'Code' }, '······'), status = h('p', { class: 'status', role: 'status' }, 'Préparation…');
    const log = h('div'), bar = h('progress', { max: 1, value: 0 }), mine = ++generation;
    bar.hidden = true;
    const steps = h('ol', null, h('li', null, 'Sur ton PC, ouvre ', h('b', null, location.host + location.pathname)), h('li', null, 'Clique sur « Envoyer vers mon téléphone »'), h('li', null, 'Tape ce code :'));
    node = page('Recevoir depuis mon PC', steps, code, status, bar, log, h('p', { class: 'hint' }, "Laisse cet écran ouvert jusqu'à la fin du transfert."));
    let count = 0, file = null, parts = [], got = 0;
    const waiting = () => { status.textContent = 'En attente du PC…'; };

    async function message(data, c) {
      if (typeof data !== 'string') {
        if (!file) return;
        parts.push(data); got += data.byteLength;
        bar.value = file.size ? got / file.size : 0;
        return;
      }
      const m = JSON.parse(data);
      if (m.type === 'file') {
        if (tracks.some(t => t.name === m.name && t.size === m.size)) return say({ type: 'done', result: 'known' }, c);
        file = m; parts = []; got = 0; bar.hidden = false; bar.value = 0;
        status.textContent = `Réception ${m.index} sur ${m.total} : ${m.name}`;
        say({ type: 'go' }, c);
      } else if (m.type === 'end' && file) {
        const f = file, whole = got === f.size, blob = new File(parts, f.name, { type: f.mime || 'audio/mpeg' });
        file = null; parts = [];
        const r = whole ? await importFiles([blob]) : { bad: 1 };
        const result = r.full ? 'full' : r.bad ? 'bad' : 'ok';
        if (result === 'ok') { count++; log.prepend(h('div', { class: 'sent' }, icon('check'), f.name)); }
        say({ type: 'done', result }, c);
      } else if (m.type === 'finished') {
        bar.hidden = true;
        status.textContent = `Terminé. ${plural(count, 'titre')} reçu${count > 1 ? 's' : ''}. Tu peux en envoyer d'autres ou quitter cet écran.`;
      }
    }
    function open(tries = 0) {
      if (mine !== generation) return;
      const c = newCode();
      const p = peer = new Peer(PREFIX + c.toLowerCase());
      p.on('open', () => { if (peer !== p) return; code.textContent = c; if (!conn) waiting(); });
      p.on('connection', inc => {
        if (conn && conn.open) { inc.on('open', () => inc.close()); return; }
        // Les messages sont traités un par un, dans l'ordre d'arrivée.
        let chain = Promise.resolve();
        inc.on('data', d => { chain = chain.then(() => message(d, inc)).catch(console.error); });
        inc.on('open', () => {
          if (conn && conn.open) return inc.close();
          conn = inc; busy = true; status.textContent = 'PC connecté. Choisis les MP3 sur le PC.'; awake(true);
        });
        inc.on('close', () => {
          if (conn !== inc) return;
          conn = null; busy = false; file = null; parts = []; bar.hidden = true; awake(false);
          status.textContent = count ? `PC déconnecté. ${plural(count, 'titre')} reçu${count > 1 ? 's' : ''}.` : 'PC déconnecté. Le code reste valable.';
        });
      });
      p.on('disconnected', () => setTimeout(() => { if (peer === p && !p.destroyed && p.disconnected) p.reconnect(); }, 1500));
      p.on('error', e => {
        if (peer !== p) return;
        if (e.type === 'unavailable-id' && tries < 4) { p.destroy(); return open(tries + 1); }
        if (conn && conn.open) return;
        status.textContent = netError(e);
        if (e.type !== 'browser-incompatible') setTimeout(() => { if (peer === p && !conn) { p.destroy(); open(); } }, 5000);
      });
    }
    open();
    return node;
  }

  /* ----- PC : envoyer ----- */
  function send() {
    const mine = ++generation;
    const field = h('input', { type: 'text', class: 'codefield', maxlength: 7, placeholder: 'Code', 'aria-label': 'Code affiché sur le téléphone', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
    const status = h('p', { class: 'status', role: 'status' }), go = h('button', { class: 'pill' }, 'Connecter');
    const input = h('input', { type: 'file', multiple: true, accept: '.mp3,audio/mpeg,audio/*', hidden: true });
    const drop = h('button', { type: 'button', class: 'drop', onclick: () => input.click() }, icon('note'), h('b', null, 'Dépose tes MP3 ou un dossier ici'), h('span', null, 'ou clique pour les choisir'));
    const list = h('div'), step1 = h('form', null,
      h('p', null, 'Sur ton iPhone, ouvre l’appli, touche le + puis « Recevoir depuis mon PC ». Tape ici le code affiché.'), field, go);
    drop.hidden = true;
    node = page('Envoyer vers mon téléphone', step1, drop, input, status, list);
    let queue = [], total = 0, sent = 0, running = false, reply = null;

    step1.onsubmit = e => {
      e.preventDefault();
      const code = field.value.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (code.length !== 6) { status.textContent = 'Le code contient 6 caractères.'; return; }
      go.disabled = true; status.textContent = 'Connexion…';
      if (peer) peer.destroy();
      const p = peer = new Peer();
      const fail = msg => { if (peer !== p) return; clearTimeout(timer); peer = null; p.destroy(); go.disabled = false; status.textContent = msg; };
      const timer = setTimeout(() => fail('Le téléphone ne répond pas. Mets les deux appareils sur le même Wi-Fi puis réessaie.'), 25000);
      p.on('error', x => { if (!(conn && conn.open)) fail(netError(x)); });
      p.on('open', () => {
        if (mine !== generation || peer !== p) return p.destroy();
        const c = p.connect(PREFIX + code, { serialization: 'raw', reliable: true });
        c.on('open', () => {
          clearTimeout(timer);
          conn = c; busy = true; step1.hidden = true; drop.hidden = false; status.textContent = 'Téléphone connecté.';
        });
        c.on('data', d => { if (reply) { const r = reply; reply = null; r.ok(JSON.parse(d)); } });
        c.on('close', () => {
          if (conn !== c) return;
          conn = null; busy = false; running = false;
          if (reply) { reply.ko(new Error('closed')); reply = null; }
          queue.forEach(q => q.mark('Non envoyé', 'danger')); queue = []; total = sent = 0;
          step1.hidden = false; drop.hidden = true;
          fail("Le téléphone s'est déconnecté. Garde l'écran « Recevoir » ouvert, puis reconnecte-toi.");
        });
      });
    };
    const answer = () => new Promise((ok, ko) => {
      const t = setTimeout(() => { reply = null; ko(new Error('timeout')); }, 60000);
      reply = { ok: v => { clearTimeout(t); ok(v); }, ko: e => { clearTimeout(t); ko(e); } };
    });
    const ask = m => { const a = answer(); say(m); return a; };
    async function sendOne(q) {
      const f = q.file;
      q.mark('Envoi…');
      let r = await ask({ type: 'file', name: f.name, size: f.size, mime: f.type, index: ++sent, total });
      if (r.type === 'go') {
        for (let at = 0; at < f.size; at += CHUNK * 16) {
          const block = await f.slice(at, at + CHUNK * 16).arrayBuffer();
          for (let i = 0; i < block.byteLength; i += CHUNK) {
            // On ralentit si le téléphone ne suit pas.
            while (conn && conn.open && conn.dataChannel.bufferedAmount > 1 << 20) await new Promise(x => setTimeout(x, 15));
            if (!conn || !conn.open) throw new Error('closed');
            conn.send(block.slice(i, i + CHUNK));
          }
          q.mark(`${Math.min(99, Math.round((at + block.byteLength) / f.size * 100))} %`);
        }
        r = await ask({ type: 'end' });
      }
      return r.result;
    }
    async function run() {
      if (running) return;
      running = true;
      while (queue.length && conn && conn.open) {
        const q = queue[0];
        status.textContent = `Envoi ${sent + 1} sur ${total}`;
        try {
          const r = await sendOne(q);
          if (r === 'full') {
            queue.forEach(x => x.mark('Plus de place', 'danger')); queue = [];
            status.textContent = "Il n'y a plus assez de place sur le téléphone."; total = sent = 0; running = false; say({ type: 'finished' });
            return;
          }
          q.mark({ ok: 'Envoyé', known: 'Déjà présent' }[r] || 'Non lisible', r === 'bad' ? 'danger' : 'on');
        } catch (e) {
          if (e.message === 'closed') return; // géré par la fermeture
          q.mark('Échec', 'danger');
          if (e.message === 'timeout') { if (conn) conn.close(); return; }
        }
        queue.shift();
      }
      if (conn && conn.open) { status.textContent = 'Terminé. Tu peux en envoyer d’autres.'; say({ type: 'finished' }); }
      total = sent = 0; running = false;
    }
    function add(files) {
      const good = files.filter(f => /\.mp3$/i.test(f.name) || /^audio\//.test(f.type));
      if (!good.length) { status.textContent = 'Aucun MP3 trouvé dans cette sélection.'; return; }
      for (const f of good) {
        const state = h('span', { class: 'state' }, 'En attente');
        list.append(h('div', { class: 'sent' }, h('span', null, f.name), state));
        queue.push({ file: f, mark: (s, cls = '') => { state.textContent = s; state.className = 'state ' + cls; } });
      }
      total += good.length;
      run();
    }
    input.onchange = () => { const f = [...input.files]; input.value = ''; add(f); };
    async function walk(entry) {
      if (entry.isFile) return [await new Promise((ok, ko) => entry.file(ok, ko))];
      const reader = entry.createReader(), out = [];
      for (;;) {
        const some = await new Promise((ok, ko) => reader.readEntries(ok, ko));
        if (!some.length) return out;
        for (const e of some) out.push(...await walk(e));
      }
    }
    node.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
    node.ondragleave = () => drop.classList.remove('over');
    node.ondrop = async e => {
      e.preventDefault(); drop.classList.remove('over');
      if (!conn) { status.textContent = 'Connecte d’abord le téléphone avec son code.'; return; }
      const entries = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean), plain = [...e.dataTransfer.files];
      try { add(entries.length ? (await Promise.all(entries.map(walk))).flat() : plain); } catch { status.textContent = "Ce dossier n'a pas pu être lu."; }
    };
    setTimeout(() => field.focus(), 50);
    return node;
  }

  return {
    // L'écran est gardé tel quel tant qu'on ne le quitte pas.
    screen(k) { if (kind !== k || !node) { stop(); kind = k; k === 'send' ? send() : receive(); } return [node]; },
    leave() { if (kind) stop(); },
    get busy() { return busy; }
  };
})();
addEventListener('beforeunload', e => { if (Transfer.busy) e.preventDefault(); });

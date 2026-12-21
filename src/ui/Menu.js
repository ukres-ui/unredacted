import { CONTROLS } from './Hud.js';
import { fetchRooms, privateRoomId, newRoomCode, inviteLink, roomStatus } from '../net/Net.js';
import { getMap, MAP_IDS } from '../shared/maps/index.js';
import * as ROOM from '../shared/Room.js';
import { PRESET_NAME, detectPreset } from '../core/Quality.js';
import { DEFAULTS } from '../core/Settings.js';
import { Progress, rankOf, MAX_LEVEL } from '../core/Progress.js';
import { rankBadge } from './icons.js';
import { LoadoutView, fmt } from './Loadout.js';
import { renderCareer } from './Career.js';

// Hauptmenü und Pausemenü: ein Gerüst. Links das Dock (Name, Auswahl, Spielerkarte), rechts das Aktenblatt.
// Bedienbar mit Maus und Tastatur (Pfeile im Dock, Tab, Enter, Esc).
const { SERVERS, MODES } = ROOM;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const asset = (p) => { try { return new URL('assets/ui/' + p, document.baseURI).href; } catch (e) { return 'assets/ui/' + p; } };

// Standardwerte neuer Einstellungen, solange Settings.js sie noch nicht kennt
const FALLBACK = { crosshair: true, minimap: true, nameTags: true, showFps: false, adsSensitivity: 1, adsToggle: false, renderScale: 1 };
const MODE_TEXT = {
  rounds: 'Ein Leben pro Runde. Angreifer sichern Ziel A oder B, Verteidiger halten dagegen. Sieg bei 7 Runden.',
  tdm: 'Zwei Teams, Wiedereinstieg nach 4 Sekunden. Wer zuerst 50 Abschüsse hat, gewinnt.',
  ffa: 'Jeder gegen jeden. Wer zuerst 25 Abschüsse hat, gewinnt.',
  dom: 'Drei Punkte A, B und C halten. Das erste Team mit 150 Punkten gewinnt.',
  gun: 'Jeder Abschuss bringt dir die nächste Waffe. Wer zuletzt mit dem Messer trifft, gewinnt.',
};
const modeName = (m) => (MODES[m] && MODES[m].name) || m;

const CREDITS = `
<h3>Waffen und Animationen (Sketchfab, CC-BY 4.0)</h3>
<table>
<tr><td>Glock 17 Gen 5 + Olight PL-2</td><td>haoliu95</td></tr>
<tr><td>FPS-Animationen Pistole + AK-74M (Rig, Animation)</td><td>ccransh</td></tr>
<tr><td>Ego-Arme</td><td>bumstrum (DJMaesen)</td></tr>
<tr><td>AK-74M Modell</td><td>creationwasteland</td></tr>
<tr><td>Springfield XD (ersetzt durch Glock)</td><td>raimeiyonke</td></tr>
<tr><td>Messer mit Animation</td><td>bumstrum</td></tr>
<tr><td>M67 Granate</td><td>Firewarden</td></tr>
<tr><td>PP-19-01 Vityaz</td><td>suspensy</td></tr>
<tr><td>AR-15 style rifle, SV-98</td><td>jeandiz</td></tr>
<tr><td>Saiga-12, RPK-16</td><td>42manako</td></tr>
<tr><td>Desert Eagle</td><td>ELIZION</td></tr>
</table>
<h3>Figuren (Sketchfab, CC-BY 4.0) und Bewegungen (CC0)</h3>
<table>
<tr><td>S.W.A.T. Operator, FSB Operator</td><td>jeandiz</td></tr>
<tr><td>Universal Animation Library 1 + 2</td><td>Quaternius (CC0)</td></tr>
</table>
<h3>Welt</h3>
<table>
<tr><td>Container (rostig)</td><td>sousinho (CC-BY)</td></tr>
<tr><td>Betonsperre (Scan)</td><td>widthRider (CC-BY)</td></tr>
<tr><td>Betonrohr</td><td>ahmagh2e (CC-BY)</td></tr>
<tr><td>Sandsack-Barriere</td><td>G4AGamingLabs (CC-BY)</td></tr>
<tr><td>Holzkiste auf Palette</td><td>sergei_8888 (CC-BY)</td></tr>
<tr><td>Texturen, Himmel, Requisiten, Büsche, Bäume, Auto, Bett, Schreibtisch, Sprühdosen, Rolltor, Lampen</td><td>Poly Haven (CC0)</td></tr>
<tr><td>Graffiti- und Kartenbilder</td><td>selbst erzeugt (Dunkelkammer, lokal)</td></tr>
</table>
<h3>Ton</h3>
<p>Alle Geräusche: freesound.org, Lizenz CC0 (u. a. serøutōnin--deprivəd, qubodup, unfa, florianreichelt, morganpurkis, GrayJoy, Kinoton, Nox_Sound, leonelmail). Raumhall: Tim_Verberne, newlocknew (CC0). Vollständige Liste: CREDITS.md</p>
<h3>Schrift</h3>
<p>Geist und Geist Mono (Vercel), SIL Open Font License 1.1, lokal eingebunden.</p>
<h3>Technik</h3>
<p>three.js (MIT), Rapier (Apache 2.0), Vite (MIT), Cloudflare Workers + Durable Objects (Server)</p>`;

export class Menu {
  constructor(game) {
    this.game = game;
    this.mode = 'menu';
    this.view = null;
    this.list = [];
    this.online = false;
    this.sel = null;                 // gewählter Server in der Liste
    this.note = '';                  // dauerhafte Meldung (z. B. Verbindung verloren), bleibt nach dem Aktualisieren stehen
    this.base = '';
    this.refreshing = 0;
    this.joining = false;
    this.ready_ = false;
    this.settingsTab = 'BILD';
    this.needReload = false;
    this.root = $('menu');
    this.root.className = 'screen';
    this._build();
    // alte Reste aus früheren Ständen entfernen (Pause und Unterseiten sind jetzt Teil dieses Gerüsts)
    for (const id of ['pause', 'panel']) { const el = $(id); if (el) el.remove(); }
    this.noImg = new Set();           // Karten ohne Bild bekommen einen sauberen Platzhalter mit dem Kartennamen
    for (const id of MAP_IDS) { const im = new Image(); im.onerror = () => { this.noImg.add(id); document.querySelectorAll(`[data-map="${id}"]`).forEach((e) => e.classList.add('noimg')); }; im.src = asset('maps/' + id + '.png'); }
    this.show('menu');
    this._clock();
    setInterval(() => this._clock(), 1000);
  }

  get progressData() { return this.game.progress || (this.game.progress = new Progress()); }

  // ------------------------------------------------------------------ Gerüst
  _build() {
    this.root.setAttribute('data-state', 'loading');
    this.root.innerHTML = `
      <div class="scrim"></div>
      <header class="topbar">
        <div class="rec"><i class="dot"></i><span>REC</span><time id="m-time">--:--:--</time><span id="m-date"></span></div>
        <div class="conn" id="m-conn"></div>
      </header>
      <aside class="dock">
        <div class="wm-wrap"><small>Beweismittel 17-0412-B</small><div class="wm" aria-label="UNREDACTED"><span class="un">UN</span><span class="rd">REDACTED</span></div></div>
        <nav class="nav" id="nav" aria-label="Hauptauswahl"></nav>
        <div class="idcard" id="idcard">
          <span id="id-badge"></span>
          <label for="name">Dein Name</label>
          <input id="name" maxlength="16" spellcheck="false" autocomplete="off">
          <div class="rk" id="id-rank"></div>
          <div class="xpbar" style="grid-column:2"><i id="id-xp"></i></div>
          <div class="xpl" id="id-xpl"></div>
        </div>
      </aside>
      <main class="stage" id="stage">
        <div class="load" id="load-wrap"><div class="l1" id="load-label">Aufnahme wird geladen …</div><div class="lb"><i id="load-fill"></i></div></div>
        <section class="view" id="view" tabindex="-1" aria-live="polite"></section>
      </main>
      <footer class="keys"><span><kbd>↑</kbd> <kbd>↓</kbd> Auswahl</span><span><kbd>Enter</kbd> bestätigen</span><span><kbd>Tab</kbd> weiter</span><span><kbd>Esc</kbd> zurück zur Auswahl</span></footer>`;
    const nm = $('name');
    nm.value = localStorage.getItem('unredacted.name') || 'Spieler' + Math.floor(100 + Math.random() * 900);
    nm.onchange = () => { localStorage.setItem('unredacted.name', nm.value.trim().slice(0, 16)); };
    $('idcard').addEventListener('click', (e) => { if (e.target.id !== 'name' && this.mode === 'menu' && this.ready_) this.open('career'); });
    $('nav').addEventListener('keydown', (e) => this._navKeys(e));
    $('view').addEventListener('keydown', (e) => { if (e.key === 'Escape' && !/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) { const c = $('nav').querySelector('[aria-current="page"]') || $('nav').querySelector('button'); if (c) { c.focus(); e.stopPropagation(); } } });
    this.progressData.on((ev) => { if (ev === 'level' || ev === 'reset') this._card(); });
    this._card();
  }

  _navItems() {
    const g = this.game, teams = !!(g.mode && g.mode.teams);
    if (this.mode === 'pause') return [
      ['resume', 'Weiter', 'Zurück ins Spiel', 'action'],
      teams ? ['team', 'Team wechseln', 'Wechselt sofort', 'action'] : null,
      ['gear', 'Ausrüstung', 'Gilt ab dem nächsten Leben'],
      ['settings', 'Einstellungen'],
      ['guide', 'Steuerung'],
      ['leave', 'Server verlassen', '', 'action leave'],
    ].filter(Boolean);
    return [
      ['play', 'Spielen', 'Server, Schnellstart, Training'],
      ['gear', 'Ausrüstung', 'Waffen, Aufsätze, Tarnungen'],
      ['career', 'Laufbahn', 'Stufe, Statistik, Aufträge'],
      ['settings', 'Einstellungen', 'Grafik, Steuerung, Ton'],
      ['friends', 'Mit Freunden', 'Privaten Raum öffnen'],
      ['guide', 'Anleitung', 'Steuerung und Hilfe'],
      ['credits', 'Quellen', 'Lizenzen und Dank'],
    ];
  }
  _buildNav() {
    const nav = $('nav');
    nav.innerHTML = this._navItems().map(([id, t, sub, cls]) => `<button data-v="${id}" class="${cls || ''}">${t}${sub ? `<small>${sub}</small>` : ''}</button>`).join('');
    nav.querySelectorAll('button').forEach((b) => { b.onclick = (e) => this._navClick(b.dataset.v, e.detail === 0); });
  }
  _navKeys(e) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    const bs = [...$('nav').querySelectorAll('button:not(:disabled)')];
    const i = bs.indexOf(document.activeElement);
    const n = e.key === 'Home' ? 0 : e.key === 'End' ? bs.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length;
    e.preventDefault();
    bs[n].focus();
  }
  _navClick(v, byKey) {
    const g = this.game;
    if (v === 'resume') return g.resume();
    if (v === 'team') { if (!g.mode || !g.mode.teams) return; g.net.send({ t: 'team', team: g.myTeam === 'A' ? 'B' : 'A' }); return g.resume(); }
    if (v === 'leave') { g.paused = false; return g.leave(); }
    this.open(v, byKey);
  }

  // Ansicht öffnen
  open(v, focusIn) {
    if (!this.ready_ && this.mode === 'menu') return;
    this.view = v;
    $('nav').querySelectorAll('button').forEach((b) => { if (b.dataset.v === v) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    const el = $('view');
    el.dataset.v = v;
    const r = { play: () => this._viewPlay(el), gear: () => { this.gearView = new LoadoutView(this, el, this.mode === 'pause'); }, career: () => renderCareer(el, this.game),
      settings: () => this._viewSettings(el), friends: () => this._viewFriends(el), guide: () => this._viewGuide(el), credits: () => { el.innerHTML = `<h2>Quellen und Lizenzen</h2><p class="lead">Danke an alle, deren Arbeit in UNREDACTED steckt.</p><div class="credits">${CREDITS}</div>`; }, paused: () => this._viewPaused(el) };
    (r[v] || r.play)();
    el.scrollTop = 0;
    if (focusIn) { const f = el.querySelector('button:not(:disabled), input, select'); if (f) f.focus(); }
  }

  // ------------------------------------------------------------------ Kopfzeile, Spielerkarte
  _clock() {
    if (this.root.classList.contains('hidden')) return;
    const t = new Date();
    const a = $('m-time'), b = $('m-date');
    if (a) a.textContent = `${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`;
    if (b) b.textContent = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
  }
  _conn() {
    const c = $('m-conn');
    if (this.mode === 'pause') { c.className = 'conn on'; c.textContent = `${this.game.serverName || ''} · ${this.game.mode ? this.game.mode.name : ''}`; return; }
    if (!this.ready_) { c.className = 'conn'; c.textContent = ''; return; }
    c.className = 'conn ' + (this.online ? 'on' : 'off');
    c.textContent = this.online ? `Online · ${this.list.length} Server` : 'Offline · Training gegen Bots möglich';
  }
  _card() {
    const p = this.progressData, rk = p.rank;
    $('id-badge').outerHTML = `<span id="id-badge">${rankBadge(rk.tier, { size: 56 })}</span>`;
    $('id-rank').innerHTML = `<b>${rk.name}</b><br>Stufe ${p.level}`;
    const max = p.level >= MAX_LEVEL;
    $('id-xp').style.width = (max ? 100 : Math.round(p.xpInLevel / Math.max(1, p.xpForLevel) * 100)) + '%';
    $('id-xpl').textContent = max ? 'Höchste Stufe' : `${fmt(p.xpInLevel)} / ${fmt(p.xpForLevel)} XP`;
  }

  // ------------------------------------------------------------------ Meldungen von Game.js
  progress(f, label) { if (label) try { performance.mark(String(label)); } catch (e) { /* egal */ }
    $('load-fill').style.width = `${Math.round(f * 100)}%`;
    if (label) $('load-label').textContent = label;
  }
  ready() {
    this.ready_ = true;
    this.root.setAttribute('data-state', 'ready');
    this._buildNav();
    this._card();
    this.open('play');
    this.refresh();
  }
  error(msg) {
    const l = $('load-label');
    l.textContent = `Fehler beim Laden: ${msg}. Seite neu laden (F5). Hilft das nicht, Grafik-Einstellungen senken oder anderen Browser probieren.`;
    l.classList.add('err');
  }
  // Meldungen: Fehler werden auf Deutsch erklärt und bleiben nach dem Aktualisieren stehen
  status(t) {
    if (/^Fehler: /.test(t)) {
      const why = t.slice(8);
      let msg;
      if (/Verbindung fehlgeschlagen|Failed|NetworkError/i.test(why)) msg = 'Server nicht erreichbar. Er ist vielleicht gerade aus oder überlastet. Probier es später noch einmal oder übe offline gegen Bots.';
      else if (/antwortet nicht|timeout/i.test(why)) msg = 'Der Server antwortet nicht (Zeitüberschreitung). Probier einen anderen Server oder übe offline gegen Bots.';
      else msg = `Beitritt nicht möglich: ${why}`;
      this.note = msg;
      this._show(msg, true);
    } else if (/verloren/.test(t)) {
      this.note = 'Verbindung zum Server verloren, du bist zurück im Menü.';
      this._show(this.note, true);
    } else {
      if (/^(Verbinde|Lade Karte)/.test(t)) this.note = '';
      this._show(t, false);
    }
  }
  _show(t, warn) {
    this.lastMsg = { t, warn };
    const el = $('lobby-status');
    if (!el) return;
    el.textContent = this.note && t !== this.note ? `${this.note} ${t}` : t;
    el.classList.toggle('err', !!warn || !!this.note);
  }

  // Bildschirm wechseln: 'menu' (Hauptmenü), 'pause' (Pause), alles andere blendet aus
  show(id) {
    if (id !== 'menu' && id !== 'pause') { this.root.classList.add('hidden'); return; }
    this.root.classList.remove('hidden');
    this.mode = id;
    this.root.setAttribute('data-mode', id);
    this.view = null;
    if (this.ready_ || id === 'pause') {
      this._buildNav();
      if (id === 'pause') { this.open('paused'); $('nav').querySelector('button')?.focus(); }
      else this.open('play');
    }
    this._conn();
    this._clock();
  }
  hideAll() { this.root.classList.add('hidden'); }

  // ------------------------------------------------------------------ Spielen: Serverliste
  async refresh() {
    const my = ++this.refreshing;
    const rb = $('btn-refresh');
    if (rb) rb.disabled = true;
    this._show('Suche Server …');
    const r = await fetchRooms();
    if (my !== this.refreshing) return;
    this.online = r.online;
    this.list = r.list;
    if (!this.list.find((s) => s.id === this.sel)) this.sel = (this.list.find((s) => s.players < s.max) || this.list[0] || {}).id || null;
    this.base = r.online ? 'Wähle einen Server. Server mit „ohne Bots“ sind nur für echte Spieler.'
      : 'Der Online-Server ist gerade nicht erreichbar. Du kannst trotzdem gegen Bots spielen: gleiche Regeln, gleiche Karten.';
    this._conn();
    if (this.view === 'play') this._serverArea();
    this._show(this.base, false);
    this._invite();
  }
  _serverBots(s) { const d = SERVERS.find((x) => x.id === s.id); return !(d && d.bots === false); }

  _viewPlay(el) {
    const maps = MAP_IDS.map((id) => `<option value="${id}">${esc(getMap(id).NAME)}</option>`).join('');
    const modes = Object.keys(MODES).map((id) => `<option value="${id}">${esc(modeName(id))}</option>`).join('');
    el.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:20px"><div><h2>Spielen</h2>
        <p class="lead">Spring direkt rein oder such dir einen Server aus.</p></div>
        <button class="btn small" id="btn-refresh">Server aktualisieren</button></div>
      <div id="invite" class="hidden"></div>
      <div class="playtop">
        <button class="btn primary quick" id="btn-quick">Schnell spielen<small>Der Server mit den meisten Mitspielern, in dem noch Platz ist</small></button>
        <div class="train"><div class="lb"><b>Training offline</b> gegen Bots, ohne Internet</div>
          <select class="sel" id="tr-mode" aria-label="Spielmodus">${modes}</select>
          <select class="sel" id="tr-map" aria-label="Karte">${maps}</select>
          <button class="btn" id="btn-offline">Training starten</button></div>
      </div>
      <div id="lobby-status" role="status"></div>
      <div class="split"><div id="servers" role="listbox" aria-label="Serverliste"></div><aside class="brief" id="brief"></aside></div>`;
    $('btn-refresh').onclick = () => this.refresh();
    $('btn-quick').onclick = () => this.quick();
    const lastMap = this.game.level ? this.game.level.mapId : 'ruine';
    $('tr-map').value = lastMap;
    $('tr-mode').value = localStorage.getItem('unredacted.trmode') || 'rounds';
    $('tr-mode').onchange = () => localStorage.setItem('unredacted.trmode', $('tr-mode').value);
    $('btn-offline').onclick = () => this.join(`offline:${$('tr-mode').value}:${$('tr-map').value}`);
    this._serverArea();
    if (this.lastMsg) this._show(this.lastMsg.t, this.lastMsg.warn); else this._show(this.base || 'Suche Server …');
    this._invite();
  }
  quick() {
    if (!this.online) return this.join(`offline:rounds:${this.game.level ? this.game.level.mapId : 'ruine'}`);
    const open = this.list.filter((s) => s.players < s.max);
    const withBots = open.filter((s) => this._serverBots(s));
    const pool = (withBots.length ? withBots : open);
    pool.sort((a, b) => b.players - a.players);
    if (pool[0]) this.join(pool[0].id); else this._show('Alle Server sind voll. Probier es gleich noch einmal oder übe offline.', true);
  }
  _serverArea() {
    const box = $('servers');
    if (!box) return;
    box.innerHTML = this.list.map((s) => {
      const full = s.players >= s.max, nb = !this._serverBots(s);
      const mapName = getMap(s.map).NAME;
      const pl = this.online ? `${s.players}<small>${full ? 'voll' : `von ${s.max}`}</small>` : `–<small>Offline</small>`;
      return `<button class="srv" role="option" data-id="${esc(s.id)}" aria-selected="${s.id === this.sel}" ${full ? 'disabled' : ''}>
        <span class="th${this.noImg.has(s.map) ? ' noimg' : ''}" data-map="${esc(s.map || 'ruine')}" style="--img:url('${asset('maps/' + (s.map || 'ruine') + '.png')}')"><span class="nm">${esc(mapName)}</span></span>
        <span><span class="n">${esc(s.name)} ${nb ? '<span class="tag nb">ohne Bots</span>' : ''}</span><span class="m">${esc(s.modeName || modeName(s.mode))} · ${esc(mapName)}</span></span>
        <span class="pl">${pl}</span></button>`;
    }).join('') || '<p class="note">Keine Server gefunden.</p>';
    box.querySelectorAll('.srv').forEach((b) => {
      b.onclick = () => { if (this.sel === b.dataset.id) this._joinSel(); else { this.sel = b.dataset.id; box.querySelectorAll('.srv').forEach((x) => x.setAttribute('aria-selected', x === b)); this._brief(); } };
      b.ondblclick = () => this._joinSel();
      b.onkeydown = (e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        e.preventDefault();
        const l = [...box.querySelectorAll('.srv:not(:disabled)')], i = l.indexOf(b) + (e.key === 'ArrowDown' ? 1 : -1);
        if (l[i]) { l[i].focus(); l[i].click(); }
      };
    });
    const rb = $('btn-refresh'); if (rb) rb.disabled = false;
    this._brief();
  }
  _brief() {
    const s = this.list.find((x) => x.id === this.sel), el = $('brief');
    if (!el) return;
    if (!s) { el.innerHTML = '<div class="bd"><p>Wähle links einen Server.</p></div>'; return; }
    const nb = !this._serverBots(s), full = s.players >= s.max;
    el.innerHTML = `<div class="pic${this.noImg.has(s.map) ? ' noimg' : ''}" data-map="${esc(s.map || 'ruine')}" style="--img:url('${asset('maps/' + (s.map || 'ruine') + '.png')}')"><span class="nm">${esc(getMap(s.map).NAME)}</span></div>
      <div class="bd"><h4>${esc(s.modeName || modeName(s.mode))}</h4><div class="sub">${esc(getMap(s.map).NAME)} · ${esc(s.name)}</div>
      <p>${esc(MODE_TEXT[s.mode] || '')}</p>
      <p>${this.online ? `${s.players} von ${s.max} Spielern${nb ? ', keine Bots' : `, ${s.bots || 0} Bots`}` : (nb ? 'Nur online spielbar (ohne Bots).' : 'Offline mit Bots.')}</p>
      <button class="btn primary" id="btn-join" ${full ? 'disabled' : ''}>${full ? 'Server ist voll' : 'Beitreten'}</button></div>`;
    $('btn-join').onclick = () => this._joinSel();
  }
  _joinSel() {
    const s = this.list.find((x) => x.id === this.sel);
    if (!s) return;
    if (!this._serverBots(s) && !this.online) { this._show('Server ohne Bots gehen nur online. Der Online-Server ist gerade nicht erreichbar.', true); return; }
    this.join(this.online ? s.id : `offline:${s.mode}:${s.map}`);
  }

  // Einladung aus dem Link (?room=abcde&mode=rounds&map=hof)
  _invite() {
    const box = $('invite');
    if (!box) return;
    const q = new URLSearchParams(location.search);
    const code = (q.get('room') || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!code) { box.classList.add('hidden'); return; }
    const mode = q.get('mode') || 'rounds', map = q.get('map') || 'ruine', bots = q.get('bots') === '1';
    box.innerHTML = `<div class="iv-t">Einladung in Raum ${esc(code.toUpperCase())}</div>
      <div class="iv-s">${esc(modeName(mode))} · ${esc(getMap(map).NAME)} · ${bots ? 'mit Bots' : 'ohne Bots'} · <span id="iv-n">…</span></div>
      <button class="btn primary" id="btn-invite">Raum ${esc(code.toUpperCase())} beitreten</button>`;
    box.classList.remove('hidden');
    $('btn-invite').onclick = () => {
      if (!this.online) { this._show('Der Online-Server ist gerade nicht erreichbar. Später nochmal versuchen.', true); return; }
      this.join(privateRoomId(code, mode, map, bots));
    };
    roomStatus(code, mode, map, bots).then((st) => { const n = $('iv-n'); if (n) n.textContent = st ? `${st.players} von ${st.max} Spielern drin` : 'Server nicht erreichbar'; });
  }

  async join(server) {
    if (this.joining) return;
    this.joining = true;
    this.note = '';
    const nm = $('name').value.trim().slice(0, 16) || 'Spieler';
    localStorage.setItem('unredacted.name', nm);
    const lock = (v) => document.querySelectorAll('#servers .srv, #btn-offline, #btn-quick, #btn-join').forEach((b) => { b.disabled = v; });
    lock(true);
    try { await this.game.join(server, nm); } finally {
      this.joining = false;
      lock(false);
      this._serverArea();
    }
  }

  // ------------------------------------------------------------------ Mit Freunden
  _viewFriends(el) {
    const modes = Object.keys(MODES).map((id) => `<option value="${id}">${esc(modeName(id))}</option>`).join('');
    const maps = MAP_IDS.map((id) => `<option value="${id}">${esc(getMap(id).NAME)}</option>`).join('');
    el.innerHTML = `<h2>Mit Freunden</h2>
      <p class="lead">Du machst einen eigenen Raum auf. Nur wer den Link hat, kommt rein. Ohne Bots spielt ihr nur unter euch.</p>
      <div class="row"><label for="fr-mode">Spielmodus</label><div class="ctl"><select id="fr-mode">${modes}</select></div></div>
      <div class="row"><label for="fr-map">Karte</label><div class="ctl"><select id="fr-map">${maps}</select></div></div>
      <div class="row"><label for="fr-bots">Leere Plätze mit Bots auffüllen</label><div class="ctl"><input type="checkbox" id="fr-bots"></div></div>
      <div class="btn-row"><button class="btn primary" id="fr-make">Raum erstellen</button></div>
      <div id="fr-out"></div>
      <p class="note">Kein Online-Server? Dann geht der private Raum nicht. Gegen Bots üben geht immer unter „Spielen“.</p>`;
    $('fr-mode').value = 'tdm';
    $('fr-make').onclick = () => {
      if (!this.online) { $('fr-out').innerHTML = '<p class="err">Kein Online-Server erreichbar. Private Räume gehen nur, wenn der Cloudflare-Server läuft (siehe Anleitung).</p>'; return; }
      const code = newRoomCode(), mode = $('fr-mode').value, map = $('fr-map').value, bots = $('fr-bots').checked;
      const link = inviteLink(code, mode, map, bots);
      $('fr-out').innerHTML = `<h3>Raum ${code.toUpperCase()} ist bereit</h3>
        <p class="lead" style="margin-bottom:10px">Schick diesen Link an deine Freunde (WhatsApp, Discord …):</p>
        <div class="row" style="border:0"><input id="fr-link" readonly value="${esc(link)}" aria-label="Einladungslink"></div>
        <div class="btn-row"><button class="btn" id="fr-copy">Link kopieren</button><button class="btn primary" id="fr-join">Jetzt beitreten</button></div>`;
      $('fr-copy').onclick = async () => {
        try { await navigator.clipboard.writeText(link); } catch (e) { $('fr-link').select(); document.execCommand('copy'); }
        $('fr-copy').textContent = 'Kopiert';
      };
      $('fr-join').onclick = () => { history.replaceState(null, '', link); this.join(privateRoomId(code, mode, map, bots)); };
      $('fr-join').focus();
    };
  }

  // ------------------------------------------------------------------ Anleitung und Steuerung
  _viewGuide(el) {
    el.innerHTML = `<h2>${this.mode === 'pause' ? 'Steuerung' : 'Anleitung'}</h2>
      <p class="lead">Alle Tasten auf einen Blick. Im Spiel zeigt <kbd>H</kbd> diese Liste ein und aus.</p>
      <div class="keytable">${CONTROLS.map(([k, v]) => `<div><span><kbd>${esc(k)}</kbd></span><span>${esc(v)}</span></div>`).join('')}</div>
      <p class="note">Überklettern klappt, wenn du auf ein Hindernis bis etwa 1,35 m Höhe zuläufst und die Leertaste drückst. Rutschen: sprinten und dann <kbd>C</kbd>.</p>
      <div class="btn-row"><button class="btn primary" id="btn-guide">Ausführliche Anleitung öffnen</button></div>`;
    $('btn-guide').onclick = () => window.open('anleitung.html', '_blank');
  }

  _viewPaused(el) {
    const g = this.game;
    const team = g.mode && g.mode.teams ? (g.myTeam === 'B' ? ROOM.TEAM_NAME.B : ROOM.TEAM_NAME.A) : 'keins (jeder gegen jeden)';
    el.innerHTML = `<h2>Aufnahme angehalten</h2>
      <p class="lead">Klick auf „Weiter“, um zurück ins Bild zu kommen.</p>
      <div class="paused">
        <div class="kv"><span>Server</span><span>${esc(g.serverName || '')}</span></div>
        <div class="kv"><span>Modus</span><span>${esc(g.mode ? g.mode.name : '')}</span></div>
        <div class="kv"><span>Karte</span><span>${esc(g.level ? g.level.M.NAME : '')}</span></div>
        <div class="kv"><span>Dein Team</span><span>${esc(team)}</span></div>
        <div class="kv"><span>Stufe</span><span>${this.progressData.level} · ${esc(this.progressData.rank.name)}</span></div>
      </div>`;
  }

  // ------------------------------------------------------------------ Einstellungen
  _viewSettings(el) {
    const s = this.game.settings;
    const R = 'Wirkt nach Neuladen der Seite';
    const val = (k) => { const v = s.get(k); return v === undefined ? (FALLBACK[k] ?? DEFAULTS[k]) : v; };
    const turbo = 'Potato-Modus (Notlösung für PCs ohne Grafikkarte)';
    const presetOpts = [['turbo', PRESET_NAME.turbo || turbo], ['low', PRESET_NAME.low], ['medium', PRESET_NAME.medium], ['high', PRESET_NAME.high]];
    // [Schlüssel, Beschriftung, Typ, Optionen, Anzeige, Erklärung, braucht Neuladen]
    const groups = [
      ['BILD', [
        ['preset', 'Grafikstufe', 'select', presetOpts, null, 'Stellt alles darunter passend ein. Für schwache PCs ist „Niedrig“ die empfohlene Stufe; der Potato-Modus ist nur eine Notlösung, wenn selbst das nicht läuft.', 1],
        ['detail', 'Einrichtung in Räumen', 'select', [[0, 'wenig (lädt schneller)'], [1, 'mittel'], [2, 'voll']], null, '', 1],
        ['bloom', 'Leuchten um Lampen', 'check', null, null, '', 1],
        ['textureMax', 'Texturqualität', 'select', [[4096, '4K Boden (viel Grafikspeicher)'], [2048, '2K (empfohlen)'], [1024, '1K (schwache Grafik)']], null, '', 1],
        ['shadows', 'Schatten', 'select', [[0, 'aus'], [1, 'mittel'], [2, 'hoch']], null, '', 1],
        ['ao', 'Weiche Schatten in Ecken', 'check', null, null, 'Umgebungsverdeckung, kostet Leistung.', 1],
        ['renderScale', 'Render-Auflösung', 'range', [0.35, 1, 0.05], (v) => `${Math.round(v * 100)} %`, 'Niedriger = schneller, aber unschärfer.'],
        ['autoRes', 'Auflösung automatisch senken, wenn es ruckelt', 'check'],
        ['cameraLook', 'Bodycam-Look', 'check', null, null, 'Zeitstempel, Rauschen und Randunschärfe.'],
        ['fov', 'Sichtfeld (vertikal)', 'range', [55, 80, 1], (v) => `${v}°`, '68° entspricht etwa 100° horizontal bei 16:9.'],
        ['showFps', 'Bildrate anzeigen', 'check'],
      ]],
      ['STEUERUNG', [
        ['sensitivity', 'Mausempfindlichkeit', 'range', [0.3, 2.5, 0.05], (v) => v.toFixed(2)],
        ['adsSensitivity', 'Empfindlichkeit beim Zielen', 'range', [0.3, 1.5, 0.05], (v) => v.toFixed(2), 'Faktor auf die Mausempfindlichkeit, wenn du zielst.'],
        ['adsToggle', 'Zielen umschalten statt halten', 'check', null, null, 'Rechte Maustaste einmal drücken zum Zielen, noch einmal zum Beenden.'],
        ['invertY', 'Maus Y umkehren', 'check'],
        ['freeAim', 'Freies Zielen', 'check', null, null, 'Die Waffe schwenkt etwas vor der Kamera.'],
      ]],
      ['TON', [['volume', 'Lautstärke', 'range', [0, 1, 0.01], (v) => `${Math.round(v * 100)} %`]]],
      ['ANZEIGE', [
        ['crosshair', 'Fadenkreuz', 'check', null, null, 'Weitet sich bei Bewegung und Schüssen, verschwindet beim Zielen.'],
        ['dot', 'Mittelpunkt', 'check', null, null, 'Kleiner Punkt in der Bildmitte.'],
        ['minimap', 'Mini-Karte', 'check', null, null, 'Unten links, dreht sich mit deinem Blick.'],
        ['nameTags', 'Spielernamen über Mitspielern', 'check'],
        ['hints', 'Tastenhilfe nach dem Start kurz einblenden', 'check', null, null, 'Mit H jederzeit ein- und ausschaltbar.'],
      ]],
    ];
    const rows = groups.flatMap((g) => g[1]);
    const ctl = (r) => {
      const [k, , type, opt, fmtf] = r;
      const v = val(k);
      if (type === 'select') return `<select data-k="${k}" id="s-${k}">${opt.map(([x, t]) => `<option value="${x}" ${x == v ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
      if (type === 'range') return `<input type="range" id="s-${k}" data-k="${k}" min="${opt[0]}" max="${opt[1]}" step="${opt[2]}" value="${v}"><span class="val" data-v="${k}">${fmtf(v)}</span>`;
      return `<input type="checkbox" id="s-${k}" data-k="${k}" ${v ? 'checked' : ''}>`;
    };
    const cur = groups.find((g) => g[0] === this.settingsTab) || groups[0];
    el.innerHTML = `<h2>Einstellungen</h2>
      <div class="tabs" role="tablist">${groups.map((g) => `<button role="tab" data-tab="${g[0]}" aria-selected="${g === cur}">${g[0] === 'BILD' ? 'Bild' : g[0] === 'STEUERUNG' ? 'Steuerung' : g[0] === 'TON' ? 'Ton' : 'Anzeige'}</button>`).join('')}</div>
      ${this.needReload ? '<div class="row" id="reload-row"><label>Einige Änderungen wirken erst nach dem Neuladen der Seite.<small>Beim Neuladen verlässt du den Server.</small></label><div class="ctl"><button class="btn small primary" id="btn-reload">Jetzt neu laden</button></div></div>' : ''}
      ${cur[1].map((r) => `<div class="row"><label for="s-${r[0]}">${r[1]}${r[5] || r[6] ? `<small>${r[5] || ''}${r[6] ? (r[5] ? ' ' : '') + R + '.' : ''}</small>` : ''}</label><div class="ctl">${ctl(r)}</div></div>`).join('')}
      <div class="btn-row"><button class="btn" id="btn-defaults">Auf Standard zurücksetzen</button></div>`;
    el.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { this.settingsTab = b.dataset.tab; this._viewSettings(el); el.querySelector(`[data-tab="${this.settingsTab}"]`).focus(); }; });
    const rl = $('btn-reload'); if (rl) rl.onclick = () => location.reload();
    el.querySelectorAll('[data-k]').forEach((c) => {
      const k = c.dataset.k, row = rows.find((r) => r[0] === k);
      c.oninput = c.onchange = () => {
        if (k === 'preset') { s.applyPreset(c.value); this.needReload = true; this._viewSettings(el); const n = $('s-preset'); if (n) n.focus(); return; }
        const v = c.type === 'checkbox' ? c.checked : Number(c.value);
        s.set(k, v);
        if (row[6] && !this.needReload) { this.needReload = true; if (!$('reload-row')) { const first = el.querySelector('.row'); first.insertAdjacentHTML('beforebegin', '<div class="row" id="reload-row"><label>Einige Änderungen wirken erst nach dem Neuladen der Seite.<small>Beim Neuladen verlässt du den Server.</small></label><div class="ctl"><button class="btn small primary" id="btn-reload">Jetzt neu laden</button></div></div>'); $('btn-reload').onclick = () => location.reload(); } }
        const vs = el.querySelector(`[data-v="${k}"]`);
        if (vs && typeof row[4] === 'function') vs.textContent = row[4](v);
      };
    });
    $('btn-defaults').onclick = () => {
      for (const r of rows) s.set(r[0], DEFAULTS[r[0]] !== undefined ? DEFAULTS[r[0]] : FALLBACK[r[0]]);
      s.applyPreset(detectPreset().preset);      // Grafik passend zu diesem Rechner
      this.needReload = true;
      this._viewSettings(el);
    };
  }
}

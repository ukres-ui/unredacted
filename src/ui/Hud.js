// Anzeige im Spiel (Bodycam): Munition, Leben, dynamisches Fadenkreuz, Treffermarker, XP-Meldungen, Mini-Karte,
// Abschussliste, Serienleiste, Todesbild, Endbildschirm, Punktetafel. Pro Bild wird nur geschrieben, was sich ändert.
//
// Öffentliche Methoden (Game.js ruft sie): show, meta, hitConfirm, killfeed, feed, banner, secure, fade, update, toggleHelp
// neu: xp(menge, schlüssel), killConfirm(head), streakReady(k), streakUsed(k), death({name, farbe, waffe, dist}), endMatch(meta),
//      uav(sekunden), levelUp(level, freigeschaltet[]), hitFrom(weltpunkt), shotSeen(id, leise)
import WD from '../data/weapons.json' with { type: 'json' };
import * as ROOM from '../shared/Room.js';
import { weaponImg, weaponSvg, STREAK_SVG } from './icons.js';
import { MiniMap } from './MiniMap.js';
import { rankOf, xpToReach } from '../core/Progress.js';

const TEAM_NAME = ROOM.TEAM_NAME;
const PCOL = ROOM.PLAYER_COLORS || ['#ff4d4d', '#ff9f1a', '#ffe14d', '#b6f23a', '#2ee66b', '#22d3c5', '#3fc1ff', '#5b7cff', '#a66bff', '#ff6bd5', '#d9d9d9', '#9a7b5a'];
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const fmt = (n) => Math.round(n).toLocaleString('de-DE');
const wname = (id) => (id === 'fall' ? 'Sturz' : (WD[id] && WD[id].name) || id || '');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// das Nötigste für die ersten Sekunden im Spiel, der Rest steht hinter H
const START_KEYS = [['Rechte Maus', 'Zielen'], ['R', 'Nachladen'], ['Umschalt', 'Sprinten, dann Strg zum Rutschen'], ['Q / E', 'Um die Ecke spähen'], ['G', 'Granate werfen'], ['J', 'Drohne starten'], ['H', 'Alle Tasten zeigen']];
export const CONTROLS = [
  ['W A S D', 'Gehen'], ['Umschalt', 'Sprinten'], ['Alt (halten)', 'Schleichen'], ['C', 'Ducken an/aus (im Sprint: Rutschen)'],
  ['Strg (halten)', 'Ducken halten, im Sprint: Rutschen'], ['X', 'Hinlegen / Kriechen'], ['Leertaste', 'Springen / Überklettern'],
  ['Q / E', 'Um die Ecke spähen (peeken)'], ['Q + E (geduckt)', 'Über die Deckung spähen'],
  ['Linke Maus', 'Schießen / Zustechen / Granate'], ['Rechte Maus', 'Zielen / schwerer Stich / Granate rollen'],
  ['R', 'Nachladen'], ['R (halten)', 'Magazin prüfen'], ['B', 'Feuermodus umschalten'], ['F', 'Taschenlampe'], ['G', 'Schnellwurf (Granate oder gewählter Wurf-Gegenstand)'], ['Z', 'Taktischer Gegenstand (Taste neben X, auf QWERTZ „Y“)'], ['V', 'Messer'],
  ['1 2 3 4', 'Zweitwaffe / Hauptwaffe / Messer / Granate'], ['5 / 6 / 7', 'Serienbelohnung: Aufklärer / Versorgung / Luftschlag'],
  ['T (halten)', 'Ziel sichern (Angreifer, Team-Runden)'], ['Tab (halten)', 'Punkte'], ['M', 'Taktische 3D-Karte (ohne Gegner)'],
  ['Linke Maus (tot)', 'Zuschauen: nächster Mitspieler'], ['J', 'FPV-Drohne starten (lädt etwa 70 s, Linksklick zündet)'], ['H', 'Hilfe ein/aus'], ['ESC', 'Pause, Ausrüstung, Team wechseln'],
];

// Gründe für XP (Schlüssel wie vom Server)
const XP_TEXT = { kill: 'Abschuss', head: 'Kopfschuss', assist: 'Unterstützung', first: 'Erster Abschuss', revenge: 'Rache', double: 'Doppelabschuss', multi: 'Mehrfachabschuss',
  long: 'Weitschuss', stop: 'Serie beendet', capture: 'Punkt erobert', defend: 'Punkt verteidigt', secure: 'Ziel gesichert', win: 'Sieg', match: 'Spielende', streak: 'Serienbelohnung',
  gunup: 'Waffenstufe', drone: 'Drohne abgeschossen', order: 'Tagesauftrag erledigt', misc: 'Bonus' };
const XP_GROUP = [['Abschüsse', ['kill', 'head', 'assist', 'first', 'revenge', 'double', 'multi', 'long', 'stop', 'drone']], ['Ziele und Punkte', ['capture', 'defend', 'secure']],
  ['Sieg und Spielende', ['win', 'match']], ['Serien und Waffenstufen', ['streak', 'gunup']], ['Tagesaufträge', ['order', 'misc']]];
const goalOf = (id) => { const m = ROOM.MODES[id]; return m ? m.win || m.scoreLimit || m.killLimit || (m.ladder ? m.ladder.length : 0) : 0; };
const STREAKS = [{ k: 'uav', need: 3, key: '5', name: 'Aufklärer' }, { k: 'supply', need: 5, key: '6', name: 'Versorgung' }, { k: 'strike', need: 7, key: '7', name: 'Luftschlag' }];

export class Hud {
  constructor(game) {
    this.game = game;
    $('hud').insertAdjacentHTML('afterbegin', `
      <div id="edge"></div><div id="damage"></div><div id="hitdirs"></div>
      <div id="xhair"><i></i><i></i><i></i><i></i></div><div id="dot"></div>
      <div id="hitmark"><i></i><i></i><i></i><i></i></div>
      <div id="xp"><div class="tot"></div><div class="ls"></div></div>
      <div id="feed"></div>
      <div id="banner"><div class="t"></div><div class="s"></div></div>
      <div id="round"><span class="sc" id="r-a"><u><i></i></u><b>0</b></span><span id="r-mid"><b id="r-time">0:00</b></span><span class="sc" id="r-b"><u><i></i></u><b>0</b></span><i id="r-info"></i></div>
      <div id="domrow"></div>
      <div id="killfeed"></div>
      <div id="secure"><div class="l" id="secure-l"></div><div class="bar"><div id="secure-fill"></div></div></div>
      <div id="spec"></div>
      <div id="death"><div class="k">Ausgeschaltet</div><div class="by"></div><div class="cd"></div></div>
      <div id="ammo"><div class="wi"></div><div class="wn"><span class="n"></span><em></em></div><div class="nums"><span class="mag"></span><span class="res"></span></div><div class="strip"><i></i></div><div class="rl"></div></div>
      <div id="hotbar"><div id="hb-slots"></div></div>
      <div id="streaks"></div>
      <div id="bl"><div id="uav"></div><div id="minimap"><canvas></canvas></div><div id="vit"><span class="num">100</span><div class="hp"><i></i></div></div></div>
      <div id="fps"></div><div id="hint"></div>
      <div id="board" class="hidden"><div class="case" id="board-title"></div><div id="board-body"></div></div>
      <div id="levelup"></div><div id="endscreen" class="hidden"></div>
      <div id="fade"></div>`);
    const q = (s, r = document) => r.querySelector(s);
    this.el = { hud: $('hud'), osd: $('osd'), time: $('osd-time'), date: $('osd-date'), mode: $('osd-mode'), dot: $('dot'), xhair: $('xhair'), hit: $('hitmark'), hitdirs: $('hitdirs'),
      xp: $('xp'), xpTot: q('#xp .tot'), xpLs: q('#xp .ls'), feed: $('feed'), banner: $('banner'), round: $('round'), ra: $('r-a'), rb: $('r-b'), rt: $('r-time'), ri: $('r-info'),
      dom: $('domrow'), kf: $('killfeed'), secure: $('secure'), secL: $('secure-l'), secF: $('secure-fill'), spec: $('spec'), death: $('death'),
      ammo: $('ammo'), aWi: q('#ammo .wi'), aN: q('#ammo .wn .n'), aM: q('#ammo .wn em'), aMag: q('#ammo .mag'), aRes: q('#ammo .res'), aRl: q('#ammo .rl'), aSt: q('#ammo .strip'),
      hotbar: $('hotbar'), slots: $('hb-slots'), streaks: $('streaks'), bl: $('bl'), uav: $('uav'), mm: $('minimap'), mmc: q('#minimap canvas'), vit: $('vit'), vitN: q('#vit .num'), vitB: q('#vit .hp i'),
      fps: $('fps'), hint: $('hint'), board: $('board'), boardT: $('board-title'), boardB: $('board-body'), lvl: $('levelup'), end: $('endscreen'), edge: $('edge'), damage: $('damage'), fade: $('fade') };
    this.mini = new MiniMap(game, this.el.mmc);
    this.feedItems = []; this.kills = [];
    this.slotKey = ''; this.hintUntil = 0; this.showHelp = false; this.lastSec = -1;
    this.m = null; this.tl = 0; this.tlAt = 0; this.secT = 0;
    this.c = {};                 // zuletzt geschriebene Werte
    this.xg = 6; this.kick = 0; this.lastMag = -1; this.lastW = '';
    this.xpSum = 0; this.xpMap = new Map(); this.xpT = 0;
    this.streak = 0; this.ready = {}; this.used = {};
    this.matchXp = {}; this.xpStart = 0; this.lvStart = 1;
    this.lvQueue = []; this.lvBusy = 0; this.lastLvShown = 0;
    this.deathInfo = null; this.deadSeen = false;
    this.endShown = false; this.lastPh = '';
    this.uavUntil = 0;
    this.fpsT = 0; this.fpsN = 0;
    this.mmT = 0;
    this.bound = false;
  }

  get prog() { return this.game.progress || null; }
  opt(k, d) { const v = this.game.settings.get(k); return v === undefined ? d : v; }
  _w(el, v, prop = 'textContent') { if (el['_' + prop] !== v) { el['_' + prop] = v; el[prop] = v; } }       // nur schreiben, wenn anders
  _cls(el, name, on) { const k = '_c_' + name; if (el[k] !== !!on) { el[k] = !!on; el.classList.toggle(name, !!on); } }

  // Fortschritt abonnieren (Level-Aufstieg zeigt die Anzeige selbst, doppelte Meldungen werden ignoriert)
  _bind() {
    const p = this.prog;
    if (this.bound || !p) return;
    this.bound = true;
    p.on((ev, d) => { if (ev === 'level') this.levelUp(d.level, d.unlocked); });
  }

  show(v) {
    this.el.hud.classList.toggle('hidden', !v);
    this.el.osd.classList.toggle('hidden', !v || !this.game.settings.get('cameraLook'));
    if (v) {
      this._bind();
      this.hintUntil = performance.now() / 1000 + 14;
      this.matchXp = {}; this.xpStart = this.prog ? this.prog.xp : 0; this.lvStart = this.prog ? this.prog.level : 1;
      this.streak = 0; this.ready = {}; this.used = {};
    } else {
      // beim Verlassen alles zurücksetzen, damit beim nächsten Beitritt keine alten Daten stehen
      this.el.kf.innerHTML = ''; this.kills = [];
      this.el.feed.innerHTML = ''; this.feedItems = [];
      this.el.board.classList.add('hidden');
      this.el.end.classList.add('hidden'); this.endShown = false; this.lastPh = '';
      this.el.secure.classList.remove('show');
      this._w(this.el.spec, ''); this._w(this.el.hint, '', 'innerHTML');
      this.el.death.classList.remove('show'); this.deathInfo = null; this.deadSeen = false;
      this.el.xp.classList.remove('show'); this.xpSum = 0; this.xpMap.clear();
      this.el.lvl.classList.remove('show'); this.lvQueue = []; this.lvBusy = 0;
      this.el.hitdirs.innerHTML = '';
      this.m = null; this.showHelp = false; this.lastSec = -1;
      this.c = {};
    }
  }

  // Punkte und Balken (Weg zum Sieg) oben
  _score(m, a, b) {
    const goal = goalOf(m.mode) || Math.max(10, a, b);
    for (const [el, v] of [[this.el.ra, a], [this.el.rb, b]]) {
      el.querySelector('b').textContent = v;
      el.querySelector('i').style.width = Math.min(100, (Number(v) || 0) / goal * 100) + '%';
    }
  }

  toggleHelp() { this.showHelp = !this.showHelp; this.hintUntil = 0; }

  // ------------------------------------------------------------------ Spielstand vom Server (alle 0,5 s)
  meta(m) {
    this.m = m;
    this.tl = m.tl; this.tlAt = performance.now() / 1000;
    const g = this.game, my = g.myTeam;
    const teams = m.mode !== 'ffa' && m.mode !== 'gun';
    this.el.round.classList.toggle('ffa', !teams);
    const key = JSON.stringify([m.mode, m.sc, my, m.rn, m.att, m.ph, m.list.map((e) => [e[2], e[4], e[6]])]);
    if (key !== this.c.metaKey) {
      this.c.metaKey = key;
      if (teams) {
        const left = my === 'B' ? 'B' : 'A', right = left === 'A' ? 'B' : 'A';
        this._score(m, this._teamScore(m, left), this._teamScore(m, right));
        this.el.ra.style.color = left === 'A' ? 'var(--team-a)' : 'var(--team-b)'; this.el.rb.style.color = right === 'A' ? 'var(--team-a)' : 'var(--team-b)';
        let info = '';
        if (m.mode === 'rounds') {
          const aliveL = m.list.filter((e) => e[2] === left && e[6]).length, aliveR = m.list.filter((e) => e[2] === right && e[6]).length;
          info = `Runde ${m.rn}, ${m.att === left ? 'Angriff' : 'Verteidigung'}, ${aliveL} gegen ${aliveR}`;
          if (m.ph === 'wait') info = 'Warte auf Spieler';
        } else if (m.mode === 'dom') info = 'Bis 150 Punkte';
        else info = `Bis ${goalOf(m.mode)} Abschüsse`;
        this.el.ri.textContent = info;
      } else {
        const me = m.list.find((e) => e[0] === g.net.myId);
        const top = Math.max(0, ...m.list.map((e) => e[4]));
        this._score(m, me ? me[4] : 0, top);
        this.el.ra.style.color = ''; this.el.rb.style.color = '';
        this.el.ri.textContent = m.mode === 'gun' ? 'Du gegen den Besten' : `Du gegen den Besten, bis ${goalOf(m.mode)}`;
      }
    }
    this._dom(m);
    if (!this.el.board.classList.contains('hidden')) this._board();
    // Spielende erkennen (auch ohne Aufruf von Game.js)
    if (m.ph === 'end' && !this.endShown && this.lastPh !== 'end') this.endMatch(m);
    if (m.ph !== 'end' && this.lastPh === 'end') { this.el.end.classList.add('hidden'); this.endShown = false; this.matchXp = {}; this.xpStart = this.prog ? this.prog.xp : 0; this.lvStart = this.prog ? this.prog.level : 1; }
    this.lastPh = m.ph;
  }
  _teamScore(m, t) {
    if ((m.mode === 'rounds' || m.mode === 'dom') && m.sc && typeof m.sc[t] === 'number') return m.sc[t];
    return m.list.filter((e) => e[2] === t).reduce((s, e) => s + e[4], 0);
  }
  _dom(m) {
    const el = this.el.dom;
    if (m.mode !== 'dom' || !m.dom) { if (el._k) { el._k = ''; el.innerHTML = ''; } return; }
    const my = this.game.myTeam;
    const k = JSON.stringify(m.dom.map((d) => [d.id, d.o, d.c, Math.round(d.f * 10)]));
    if (k === el._k) return;
    el._k = k;
    el.innerHTML = m.dom.map((d) => `<div class="dp ${d.o ? (d.o === my ? 'mine' : 'theirs') : ''}${d.c && d.c !== d.o ? ' cap' : ''}" title="Punkt ${d.id}"><i style="height:${Math.round(clamp(d.f, 0, 1) * 100)}%"></i><span>${d.id}</span></div>`).join('');
  }

  // ------------------------------------------------------------------ Treffer, Abschüsse, XP
  _sound(a, b) { try { const au = this.game.audio; au.play(a[0], a[1]); if (b) au.play(b[0], b[1]); } catch (e) { /* egal */ } }
  _mark(cls) { const h = this.el.hit; h.className = cls; void h.offsetWidth; h.classList.add('show'); }
  hitConfirm(head) {
    this._mark(head ? 'head' : '');
    // jeder Treffer klingt anders: Körper = kurzes Ticken, Kopf = helles Metall-Ping
    // Koerper: kurzes, trockenes Ticken; Kopf: helles, lauteres Metall-Ping (klar zu unterscheiden)
    if (head) this._sound(['knife_metal', { volume: 0.45, rate: 2.5, reverb: 0, pitch: 0.02 }], ['cam_beep', { volume: 0.2, rate: 3.0, reverb: 0 }]);
    else this._sound(['casing', { volume: 0.34, rate: 2.3, reverb: 0, pitch: 0.04 }], ['cam_beep', { volume: 0.07, rate: 2.0, reverb: 0 }]);
  }
  killConfirm(head) {
    this._mark('kill');
    this.streak++;
    if (this.prog) this.prog.noteStreak(this.streak);
    // Ausschaltung: tiefer, laenger, dazu ein Metallschlag (Kopf heller)
    this._sound(['cam_beep', { volume: 0.55, rate: head ? 1.0 : 0.72, reverb: 0 }], ['casing', { volume: 0.4, rate: 0.6, reverb: 0 }]);
    setTimeout(() => this._sound(['knife_metal', { volume: head ? 0.3 : 0.2, rate: head ? 1.6 : 1.1, reverb: 0 }]), 70);
    this.feed(head ? 'Ausgeschaltet, Kopftreffer' : 'Ausgeschaltet');
  }
  // XP-Meldung: Summe in der Mitte, darunter die Gründe (gleiche Gründe werden zusammengezählt)
  xp(menge, key = 'misc') {
    menge = Math.round(menge);
    if (!(menge > 0)) return;
    this.xpSum += menge;
    const e = this.xpMap.get(key) || { n: 0, sum: 0 };
    e.n++; e.sum += menge; this.xpMap.set(key, e);
    this.matchXp[key] = (this.matchXp[key] || 0) + menge;
    const el = this.el;
    el.xpTot.textContent = `+${fmt(this.xpSum)}`;
    el.xpTot.classList.remove('pop'); void el.xpTot.offsetWidth; el.xpTot.classList.add('pop');
    const rows = [...this.xpMap.entries()].slice(-4);
    el.xpLs.innerHTML = rows.map(([k, v]) => `<div><span>${XP_TEXT[k] || k}${v.n > 1 ? ' ×' + v.n : ''}</span><b>+${fmt(v.sum)}</b></div>`).join('');
    el.xp.classList.add('show');
    clearTimeout(this.xpTm);
    this.xpTm = setTimeout(() => { el.xp.classList.remove('show'); this.xpSum = 0; this.xpMap.clear(); }, 2300);
    if (!el.end.classList.contains('hidden')) this._end();
  }
  streakReady(k) {
    this.ready[k] = true;
    const s = STREAKS.find((x) => x.k === k);
    if (s) { this.feed(`${s.name} bereit, Taste ${s.key}`); this._sound(['cam_beep', { volume: 0.5, rate: 1.4, reverb: 0 }]); }
  }
  streakUsed(k) {
    if (k === 'all') { this.ready = {}; this.used = {}; return; }      // neues Leben: Serie beginnt von vorn
    this.ready[k] = false; this.used[k] = true;
  }
  uav(sec) { this.uavUntil = performance.now() / 1000 + sec; this.mini.uav(sec); }
  // ein Gegner hat gehört werden können geschossen (Schalldämpfer: leise = unsichtbar auf der Karte)
  shotSeen(id, leise) { if (!leise) this.mini.ping(id); }
  // Schaden von einem Weltpunkt: Pfeil in Richtung der Quelle
  hitFrom(pos) {
    const p = this.game.player;
    if (!pos || !p) return;
    const dx = pos.x - p.feet.x, dz = pos.z - p.feet.z;
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    const ang = Math.atan2(fx * dz - fz * dx, fx * dx + fz * dz) * 180 / Math.PI;    // 0 = vorn, + = rechts
    const d = document.createElement('div');
    d.className = 'hd'; d.style.transform = `rotate(${ang.toFixed(0)}deg)`;
    this.el.hitdirs.appendChild(d);
    while (this.el.hitdirs.children.length > 4) this.el.hitdirs.firstChild.remove();
    setTimeout(() => d.remove(), 1600);
  }

  // Abschussliste mit Waffensymbol; ruhig gehalten: du weiß, eigenes Team blau, Gegner rot
  _col(name, mine) {
    const g = this.game, m = this.m;
    let row = null;
    if (m && m.list) row = name === 'DU' ? m.list.find((e) => e[0] === g.net.myId) : m.list.find((e) => e[1] === name);
    if (name === 'DU' || (row && row[0] === g.net.myId)) return '#fff';
    const teams = m && m.mode !== 'ffa' && m.mode !== 'gun';
    return row && teams && row[2] === g.myTeam ? 'var(--team-a)' : 'var(--team-b)';
  }
  killfeed(killer, victim, wid, head, mine, self, info = {}) {
    const el = document.createElement('div');
    el.className = 'kf' + (mine ? ' mine' : '');
    const ic = info.drone ? '<span class="hs">Drohne</span>' : wid ? weaponSvg(wid === 'fall' ? 'fall' : wid) : '';
    const n = (name) => `<b style="color:${this._col(name, mine)}">${esc(name)}</b>`;
    el.innerHTML = self ? `${n(victim)}${ic}` : `${n(killer)}${ic}${head ? '<span class="hs">Kopf</span>' : ''}${n(victim)}`;
    this.el.kf.appendChild(el);
    this.kills.push({ el, t: performance.now() / 1000 });
    while (this.kills.length > 5) this.kills.shift().el.remove();
  }
  secure(id, f) {
    this.secT = performance.now() / 1000 + 0.8;
    this.el.secL.textContent = f >= 1 ? `Ziel ${id} gesichert` : `Ziel ${id} wird gesichert`;
    this.el.secF.style.width = `${Math.round(Math.min(1, f) * 100)}%`;
  }
  feed(text) {
    if (!text) return;
    const el = document.createElement('div');
    el.className = 'fi'; el.textContent = text;
    this.el.feed.appendChild(el);
    this.feedItems.push({ el, t: performance.now() / 1000 });
    while (this.feedItems.length > 4) this.feedItems.shift().el.remove();
  }
  banner(title, sub) {
    const b = this.el.banner;
    b.querySelector('.t').textContent = title; b.querySelector('.s').textContent = sub || '';
    b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
    clearTimeout(this.bannerT);
    this.bannerT = setTimeout(() => b.classList.remove('show'), 3600);
  }
  medHint(text) { this.feed(text); }
  fade(v) { this.el.fade.style.opacity = v ? '1' : '0'; }

  // ------------------------------------------------------------------ Level-Aufstieg
  levelUp(level, items = []) {
    if (level === this.lastLvShown && performance.now() - (this.lastLvAt || 0) < 3000) return;     // doppelte Meldung (Hud + Game)
    this.lastLvShown = level; this.lastLvAt = performance.now();
    this.lvQueue.push({ level, items });
    if (!this.lvBusy) this._lvNext();
  }
  _lvNext() {
    const n = this.lvQueue.shift();
    if (!n) { this.lvBusy = 0; return; }
    this.lvBusy = 1;
    const labels = (n.items || []).map((i) => (typeof i === 'string' ? i : i.label)).filter(Boolean);
    const rk = rankOf(n.level);
    const el = this.el.lvl;
    el.innerHTML = `<div class="a">Freigabe erweitert</div><div class="b">Stufe ${n.level}</div><div class="c">${rk.name}</div>${labels.length ? `<ul>${labels.slice(0, 5).map((l, i) => `<li style="--i:${i}">${esc(l)}</li>`).join('')}</ul>` : ''}`;
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    this._sound(['cam_beep', { volume: 0.5, rate: 1.2, reverb: 0 }]);
    setTimeout(() => this._sound(['cam_beep', { volume: 0.5, rate: 1.6, reverb: 0 }]), 220);
    setTimeout(() => { el.classList.remove('show'); this._lvNext(); }, 5400);
  }

  // ------------------------------------------------------------------ Tod
  death(info = {}) {
    this.deathInfo = info; this.deadSeen = true;
    this.streak = 0; this.ready = {}; this.used = {};
    if (this.prog) this.prog.noteDeath();
    const by = this.el.death.querySelector('.by');
    if (info.name) {
      const col = typeof info.farbe === 'number' && PCOL[info.farbe] ? PCOL[info.farbe] : 'var(--ink)';
      by.innerHTML = `von <b style="color:${col}">${esc(info.name)}</b>${info.waffe ? ` mit <b>${esc(wname(info.waffe))}</b>` : ''}${info.dist != null ? `, <small>${Math.round(info.dist)} m</small>` : ''}`;
    } else by.textContent = '';
    this.el.death.classList.add('show');
  }

  // ------------------------------------------------------------------ Punktetafel (Tab) und Endbildschirm
  _rows(list, myId) {
    return list.map((e) => `<tr class="${e[0] === myId ? 'me' : ''}${e[6] ? '' : ' dead'}"><td><span class="pc" style="background:${PCOL[e[11]] || 'var(--mute)'}"></span>${esc(e[1])}${e[3] ? '<i>Bot</i>' : ''}<span class="lvl">${e[10] ? 'Stufe ' + e[10] : ''}</span></td><td>${e[4]}</td><td>${e[5]}</td><td>${e[9] != null ? e[9] : 0}</td><td>${e[7]}</td><td>${e[3] ? '–' : e[8] + ' ms'}</td></tr>`).join('');
  }
  _board() {
    const m = this.m, g = this.game;
    if (!m) { this.el.boardB.innerHTML = '<p class="empty">Warte auf Daten vom Server …</p>'; return; }
    const head = '<tr><th>Name</th><th>Abschüsse</th><th>Tode</th><th>Hilfe</th><th>Punkte</th><th>Ping</th></tr>';
    const sort = (a, b) => b[7] - a[7] || b[4] - a[4];
    let html = '';
    if (m.mode === 'ffa' || m.mode === 'gun') html = `<table class="sb">${head}${this._rows(m.list.slice().sort(sort), g.net.myId)}</table>`;
    else for (const t of ['A', 'B']) html += `<h3 class="t${t}">${TEAM_NAME[t]} <small>${[g.myTeam === t ? 'Dein Team' : '', m.mode === 'rounds' || m.mode === 'dom' ? this._teamScore(m, t) + ' Punkte' : ''].filter(Boolean).join(', ')}</small></h3><table class="sb">${head}${this._rows(m.list.filter((e) => e[2] === t).sort(sort), g.net.myId)}</table>`;
    this.el.boardT.textContent = `${g.serverName || ''}, ${g.mode ? g.mode.name : ''}, ${g.level ? g.level.M.NAME : ''}`;
    this.el.boardB.innerHTML = html + '<p class="foot">Wer grau ist, ist gerade ausgeschaltet.</p>';
  }
  endMatch(m) {
    if (m) this.m = m;
    if (!this.m) return;
    this.endShown = true;
    this.el.board.classList.add('hidden');
    this.el.end.classList.remove('hidden');
    this._end();
  }
  _end() {
    const m = this.m, g = this.game, my = g.net.myId, p = this.prog;
    if (!m) return;
    const sort = (a, b) => b[7] - a[7] || b[4] - a[4];
    const all = m.list.slice().sort(sort);
    const place = all.findIndex((e) => e[0] === my) + 1;
    const teams = m.mode !== 'ffa' && m.mode !== 'gun';
    let res = '', win = false, sub = `${g.mode ? g.mode.name : ''}, ${g.level ? g.level.M.NAME : ''}`;
    if (teams) {
      const a = this._teamScore(m, g.myTeam === 'B' ? 'B' : 'A'), b = this._teamScore(m, g.myTeam === 'B' ? 'A' : 'B');
      win = a > b; res = a > b ? 'Sieg' : a < b ? 'Niederlage' : 'Unentschieden';
      sub += `, ${a} zu ${b}`;
    } else { win = place === 1; res = place === 1 ? 'Sieg' : `Platz ${place}`; }
    // XP dieser Runde nach Gruppen
    const groups = XP_GROUP.map(([name, keys]) => [name, keys.reduce((s, k) => s + (this.matchXp[k] || 0), 0)]).filter((x) => x[1] > 0);
    const total = Object.values(this.matchXp).reduce((s, v) => s + v, 0);
    const mx = Math.max(1, ...groups.map((x) => x[1]));
    let lv = '';
    if (p) {
      const before = this.lvStart, after = p.level;
      const fb = before >= 60 ? 1 : (this.xpStart - xpToReach(before)) / Math.max(1, xpToReach(before + 1) - xpToReach(before));
      const fa = p.level >= 60 ? 1 : p.xpInLevel / Math.max(1, p.xpForLevel);
      lv = `<div class="lvl2"><span>Stufe ${after}${after > before ? `, vorher ${before}` : ''}</span><span>${rankOf(after).name}</span></div>
        <div class="lvbar"><i class="n" style="width:${Math.round((after > before ? 1 : fa) * 100)}%"></i><i class="o" style="width:${Math.round((after > before ? 0 : fb) * 100)}%"></i></div>`;
    }
    this.el.end.innerHTML = `<div class="eh"><span class="res${win ? ' win' : ''}">${res}</span><span class="sub">${esc(sub)}</span></div>
      <div class="eb">
        <div><h4>Tabelle</h4><table class="sb"><tr><th>Name</th><th>Abschüsse</th><th>Tode</th><th>Hilfe</th><th>Punkte</th><th></th></tr>${this._rows(all.slice(0, 10), my).replace(/<td>(–|\d+ ms)<\/td>/g, '<td></td>')}</table></div>
        <div><div class="place">Platz ${place || '–'} <small>von ${all.length}</small></div>
          <h4>Erfahrung dieser Runde</h4>
          ${groups.map(([n, v]) => `<div class="xb"><span>${n}</span><b>+${fmt(v)}</b><div class="tr"><i style="width:${Math.round(v / mx * 100)}%"></i></div></div>`).join('') || '<p class="none">Noch keine XP gesammelt.</p>'}
          <div class="xtot"><span>Gesamt</span><b>+${fmt(total)} XP</b></div>${lv}</div>
      </div>`;
  }

  // ------------------------------------------------------------------ pro Bild
  update(dt) {
    const g = this.game, p = g.player, w = g.weapons;
    const now = performance.now() / 1000;
    const E = this.el;
    const playing = g.state === 'play' || g.state === 'dead';
    const sec = Math.floor(now);
    if (sec !== this.lastSec) {
      this.lastSec = sec;
      const t = new Date();
      this._w(E.time, `${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`);
      this._w(E.date, `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`);
      if (this.m) {
        const left = Math.max(0, Math.round(this.tl - (now - this.tlAt)));
        const ph = this.m.ph;
        this._w(E.rt, ph === 'prep' ? `Start ${left}` : `${Math.floor(left / 60)}:${pad(left % 60)}`);
        E.rt.className = ph === 'prep' ? 'prep' : left <= 15 && ph === 'live' ? 'low' : '';
      }
      if (this.prog) this.prog.checkDay();
    }
    this._cls(E.osd, 'hidden', !playing || !g.settings.get('cameraLook'));
    this._cls(E.hud, 'ended', this.endShown);
    this._cls(E.hud, 'dead', !!this.deathInfo && !!p.dead);
    const st = g.serverName ? `${g.serverName}, ${g.mode ? g.mode.short : ''}` : '';
    this._w(E.mode, st);
    if (this.prog && g.state === 'play' && !g.paused) this.prog.tickTime(dt);

    // Bildrate
    if (this.opt('showFps', false)) {
      this.fpsT += dt; this.fpsN++;
      if (this.fpsT >= 0.5) { this._w(E.fps, `${Math.round(this.fpsN / this.fpsT)} Bilder/s`); this.fpsT = 0; this.fpsN = 0; }
    } else if (E.fps.textContent) { E.fps.textContent = ''; E.fps._textContent = ''; }

    // Fadenkreuz: weitet sich bei Bewegung und Feuer, weg beim Zielen
    const cur = w.current;
    const aiming = !!p.aiming, dead = !!p.dead;
    const showX = this.opt('crosshair', true) && !aiming && !dead && g.state === 'play';
    this._cls(E.xhair, 'hidden', !showX);
    if (showX) {
      if (cur && cur.mag !== undefined) {
        if (cur.id === this.lastW && this.lastMag >= 0 && cur.mag < this.lastMag) this.kick = Math.min(1.2, this.kick + 0.55);
        this.lastMag = cur.mag;
      } else this.lastMag = -1;
      this.lastW = cur ? cur.id : '';
      this.kick *= Math.exp(-dt * 7);
      const sp = clamp((p.speedH || 0) / 6, 0, 1.2);
      const target = 6 + sp * 16 + this.kick * 12 + (p.sprinting ? 6 : 0) - (p.stance === 'crouch' ? 2 : 0) + (p.grounded === false ? 8 : 0);
      this.xg += (target - this.xg) * Math.min(1, dt * 16);
      const gv = Math.round(this.xg * 2) / 2;
      if (gv !== this.c.xg) { this.c.xg = gv; E.xhair.style.setProperty('--g', gv + 'px'); }
      this._cls(E.xhair, 'sprint', p.sprinting);
    }
    this._cls(E.dot, 'hidden', !(this.opt('dot', false) && !aiming && !dead));

    // Munition
    if (cur) {
      const id = cur.isGear ? 'gear_' + cur.kind : cur.id || '';       // Zusatz-Gegenstaende haben ihr Bild schon in der eigenen Leiste
      if (id !== this.c.wid) { this.c.wid = id; E.aWi.innerHTML = cur.isGear ? '' : weaponImg(id); this._w(E.aN, (cur.isGear ? '' : wname(id)) || cur.name || ''); }
      let mag = '', res = '', mode = '';
      if (cur.mag !== undefined) { mag = String(cur.mag); res = String(cur.reserve); mode = cur.data && cur.data.auto ? (cur.auto ? 'Auto' : 'Einzel') : ''; }
      else if (cur.count !== undefined) { mag = String(cur.count); res = ''; mode = 'Stück'; }
      else { mag = ''; res = ''; mode = ''; }
      this._w(E.aMag, mag); this._w(E.aRes, res); this._w(E.aM, mode); E.aM.style.display = mode ? '' : 'none';
      const lowAmmo = cur.mag !== undefined && cur.data && cur.mag <= Math.max(3, Math.ceil(cur.data.magSize * 0.2));
      this._cls(E.ammo, 'low', lowAmmo && cur.mag > 0);
      this._cls(E.ammo, 'empty', cur.mag === 0);
      // Magazinstreifen: ein Strich je Patrone, beim Nachladen läuft er gelb voll
      const rl = cur.reloading, size = cur.magMax || (cur.data && cur.data.magSize) || 0;
      const an = cur.vm && cur.vm.anim;
      const fill = rl ? (an && an.onceName === rl.name ? Math.min(1, an.onceProgress) : 1) : size ? Math.min(1, cur.mag / size) : 0;
      this._cls(E.aSt, 'none', !size); this._cls(E.ammo, 'reload', !!rl);
      const fk = size + ':' + fill.toFixed(3);
      if (fk !== this.c.strip) { this.c.strip = fk; E.aSt.style.setProperty('--n', Math.max(1, Math.min(60, size))); E.aSt.style.setProperty('--f', fill.toFixed(3)); }
      const rt = rl ? 'Lädt nach' : cur.mag === 0 ? (cur.reserve > 0 ? '<kbd>R</kbd>Nachladen' : 'Keine Munition') : '';
      if (rt !== this.c.rt) { this.c.rt = rt; E.aRl.innerHTML = rt; }
    }
    // Ausblenden: Munition und Serien zeigen sich nur, wenn etwas passiert (Schuss, Nachladen, Waffenwechsel, Zielen, wenig Munition, bereit)
    const fade = this.opt('hudFade', true), all = !fade || g.input.down.has('Tab') || !E.board.classList.contains('hidden');
    if (cur) {
      const ak = `${cur.id}:${cur.mag}:${cur.count}:${cur.reserve}:${cur.auto}`;
      if (ak !== this.c.ak) { this.c.ak = ak; this.ammoT = now + 4; }
      const lowA = cur.mag !== undefined && cur.data && cur.mag <= Math.max(3, Math.ceil(cur.data.magSize * 0.2));
      if (cur.reloading || lowA) this.ammoT = now + 1.5;
    }
    const sk = `${this.streak}:${Object.keys(this.ready).join()}`;
    if (sk !== this.c.skT) { this.c.skT = sk; this.streakT = now + 5; }
    if (dead) this.ammoT = this.streakT = now + 5;               // nach dem Einstieg kurz alles zeigen
    const anyReady = Object.keys(this.ready).some((k) => this.ready[k]);
    this._cls(E.ammo, 'away', !all && now > (this.ammoT || 0));
    this._cls(E.streaks, 'away', !all && !anyReady && now > (this.streakT || 0));
    this._cls(E.vit, 'away', !all && p.health >= 99.5);
    this._cls(document.body, 'hudfade', !all);
    this._cls(E.ammo, 'dim', dead || !playing);
    this._hotbar(now);
    this._streaks();

    // Leben: Bildrand, kleiner Balken
    const hp = dead ? 0 : Math.max(0, Math.round(p.health));
    const hcls = hp < 35 ? 'crit' : hp < 70 ? 'hurt' : '';
    if (hp !== this.c.hp) {
      this.c.hp = hp;
      E.vitN.textContent = String(hp); E.vitB.style.width = `${hp}%`;
      E.vit.className = hcls;
      const a = clamp((70 - hp) / 70, 0, 1);
      E.edge.style.opacity = dead ? '0' : a.toFixed(2);
      this._cls(E.edge, 'crit', hp < 30 && !dead);
    }
    E.damage.style.opacity = Math.min(1, p.damageFlash * 0.7).toFixed(2);
    this._cls(E.vit, 'hidden', dead);

    // Mini-Karte (höchstens 20 Bilder pro Sekunde, im Turbo 8)
    const mmOn = this.opt('minimap', true) && playing;
    this._cls(E.mm, 'hidden', !mmOn);
    if (mmOn) {
      this.mmT += dt;
      const iv = this.opt('turbo', false) || g.settings.get('preset') === 'turbo' ? 0.125 : 0.05;
      if (this.mmT >= iv) { this.mmT = 0; this.mini.draw(now); }
    }
    const uavLeft = this.uavUntil - now;
    this._w(E.uav, uavLeft > 0 ? `Aufklärer aktiv, ${Math.ceil(uavLeft)} s` : '');

    // Listen aufräumen
    if (this.feedItems.length && now - this.feedItems[0].t > 2.6) this.feedItems.shift().el.remove();
    if (this.kills.length && now - this.kills[0].t > 7) this.kills.shift().el.remove();

    // Punktetafel (Tab)
    const tab = g.input.down.has('Tab') && !g.paused && !this.endShown;
    if (tab !== !E.board.classList.contains('hidden')) { E.board.classList.toggle('hidden', !tab); if (tab) this._board(); }

    // Ziel sichern
    let inObj = null;
    if (this.m && this.m.mode === 'rounds' && this.m.ph === 'live' && this.m.att === g.myTeam && !dead) {
      const f = p.feet;
      inObj = g.level.M.OBJECTIVES.find((o) => f.x > o.min[0] && f.x < o.max[0] && f.z > o.min[2] && f.z < o.max[2] && f.y > o.min[1] - 0.5 && f.y < o.max[1]);
    }
    if (inObj && now >= this.secT) { E.secL.textContent = `T halten: Ziel ${inObj.id} sichern`; E.secF.style.width = '0%'; }
    this._cls(E.secure, 'show', now < this.secT || !!inObj);

    // Tod: Todesbild mit Zähler bis zum Wiedereinstieg, Zuschauen
    if (dead && g.state !== 'loading') {
      if (!this.deadSeen && g.deathT && now - g.deathT < 3) this.death({ name: g.killerName || '' });
      if (this.deathInfo) {
        const rs = g.mode && g.mode.respawn;
        let cd = '';
        if (g.modeId === 'rounds') cd = 'Warte auf die nächste Runde';
        else if (rs && g.deathT) { const left = Math.max(0, Math.ceil(rs - (now - g.deathT))); cd = left > 0 ? `Wiedereinstieg in ${left}` : 'Gleich geht es weiter'; }
        const cdEl = E.death.querySelector('.cd'); this._w(cdEl, cd);
      }
    } else if (!dead) {
      if (this.deadSeen || this.deathInfo) { this.deadSeen = false; this.deathInfo = null; E.death.classList.remove('show'); }
    }
    let spec = '';
    if (!g.input.locked && !g.paused && playing) spec = 'Klick ins Bild, um dich umzuschauen';
    if (dead && g.spec) spec = `Zuschauen: ${g.spec.name}, Linke Maus: weiter`;
    this._w(E.spec, spec);

    const helpOn = this.showHelp || (now < this.hintUntil && g.settings.get('hints'));
    this._cls(E.hint, 'full', this.showHelp);
    this._w(E.hint, helpOn ? (this.showHelp ? CONTROLS : START_KEYS).map(([k, v]) => `<div><kbd>${esc(k)}</kbd><span>${esc(v)}</span></div>`).join('') : '', 'innerHTML');
  }

  _hotbar(now) {
    const g = this.game, w = g.weapons;
    const show = now < w.hudUntil && !g.player.dead;
    this._cls(this.el.hotbar, 'show', show);
    if (!show) return;
    const items = w.list.slice(0, 4).map((it0, i) => {
      const it = i === 3 && g.gear && g.gear.usesGear() && g.gear.throwItem ? g.gear.throwItem : it0;      // Platz 4 zeigt den gewaehlten Wurf-Gegenstand
      const name = it.hotName ? it.hotName.charAt(0) + it.hotName.slice(1).toLowerCase() : it.count !== undefined ? 'Granate' : (WD[it.id] && (WD[it.id].name || '').replace(/ Gen\d+/, '')) || 'Messer';
      const cnt = it.mag !== undefined ? `${it.mag}/${it.reserve}` : it.count !== undefined ? `×${it.count}` : '';
      const empty = (it.count !== undefined && it.count <= 0) || (it.mag !== undefined && it.mag <= 0 && !(it.reserve > 0));
      return { i, name, cnt, empty, on: i === w.index || (it !== it0 && w.list[w.index] === it) };
    });
    const key = JSON.stringify(items);
    if (key !== this.slotKey) {
      this.slotKey = key;
      this.el.slots.innerHTML = items.map((s) => `<div class="hb${s.on ? ' on' : ''}${s.empty ? ' empty' : ''}"><span class="k">${s.i + 1}</span><span class="n">${esc(s.name)}</span><span class="c">${s.cnt || '&nbsp;'}</span></div>`).join('');
    }
  }

  _streaks() {
    const key = JSON.stringify([this.streak, this.ready, this.used, this.game.state === 'play']);
    if (key === this.c.sk) return;
    this.c.sk = key;
this.el.streaks.innerHTML = this.game.modeId === 'gun' ? '' : STREAKS.map((s) => {
      const ready = !!this.ready[s.k], used = !ready && !!this.used[s.k];
      // das Symbol füllt sich von unten mit jedem Abschuss
      const p = ready ? 1 : used ? 0 : Math.min(1, this.streak / s.need);
      return `<div class="sk${ready ? ' ready' : ''}${used ? ' used' : ''}" style="--p:${p.toFixed(3)}"><em>${s.name}</em><span class="ic">${STREAK_SVG[s.k]}<span class="fl">${STREAK_SVG[s.k]}</span></span><b>${ready ? s.key : `${Math.min(this.streak, s.need)}/${s.need}`}</b></div>`;
    }).join('');
  }
}

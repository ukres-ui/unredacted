// Anzeige im Spiel - bewusst sparsam wie in Bodycam-Spielen: kein Fadenkreuz, Munition nur kurz,
// oben eine schmale Runden-Zeile, rechts oben die Abschussliste, Tab zeigt die Punkte.
import { TEAM_NAME } from '../shared/Room.js';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const WNAME = { g17: 'GLOCK', ak74m: 'AK-74M', knife: 'MESSER', m67: 'GRANATE', fall: 'STURZ' };

export const CONTROLS = [
  ['W A S D', 'Gehen'], ['Umschalt', 'Sprinten'], ['Alt (halten)', 'Schleichen'], ['C', 'Ducken an/aus (im Sprint: Rutschen)'],
  ['Strg (halten)', 'Ducken halten'], ['X', 'Hinlegen / Kriechen'], ['Leertaste', 'Springen / Ueberklettern'],
  ['Q / E', 'Um die Ecke spaehen (peeken)'], ['Q + E (geduckt)', 'Ueber die Deckung spaehen'],
  ['Linke Maus', 'Schiessen / Zustechen / Granate'], ['Rechte Maus', 'Zielen / schwerer Stich / Granate rollen'],
  ['R', 'Nachladen'], ['R (halten)', 'Magazin pruefen'], ['B', 'Feuermodus (AK)'], ['F', 'Taschenlampe'], ['G', 'Schnellwurf Granate'], ['V', 'Messer'],
  ['1 2 3 4', 'Glock / AK / Messer / Granate'], ['T (halten)', 'Ziel sichern (Angreifer, Team-Runden)'], ['Tab (halten)', 'Punkte'], ['M', 'Taktische 3D-Karte (ohne Gegner)'],
  ['Linke Maus (tot)', 'Zuschauen: naechster Mitspieler'], ['H', 'Hilfe ein/aus'], ['ESC', 'Pause / Team wechseln'],
];

export class Hud {
  constructor(game) {
    this.game = game;
    this.el = { hud: $('hud'), osd: $('osd'), time: $('osd-time'), date: $('osd-date'), ammo: $('ammo'), aw: $('ammo-weapon'), ac: $('ammo-count'),
      hint: $('hint'), damage: $('damage'), fade: $('fade'), dot: $('dot'), hotbar: $('hotbar'), slots: $('hb-slots'), vitals: $('vitals'),
      feed: $('feed'), banner: $('banner'), mode: $('osd-mode'), round: $('round'), ra: $('r-a'), rb: $('r-b'), rt: $('r-time'), ri: $('r-info'),
      kf: $('killfeed'), secure: $('secure'), secL: $('secure-l'), secF: $('secure-fill'), spec: $('spec'), hit: $('hitmark'),
      board: $('board'), boardT: $('board-title'), boardB: $('board-body') };
    this.feedItems = [];
    this.kills = [];
    this.slotKey = '';
    this.hintUntil = 0;
    this.showHelp = false;
    this.lastSec = -1;
    this.m = null;
    this.tl = 0;
    this.secT = 0;
    this.vitalsKey = '';
  }

  show(v) {
    this.el.hud.classList.toggle('hidden', !v);
    this.el.osd.classList.toggle('hidden', !v || !this.game.settings.get('cameraLook'));
    if (v) this.hintUntil = performance.now() / 1000 + 14;
    if (!v) {
      // beim Verlassen alles zuruecksetzen, damit beim naechsten Beitritt keine alten Daten stehen
      this.el.kf.innerHTML = ''; this.kills = [];
      this.el.feed.innerHTML = ''; this.feedItems = [];
      this.el.board.classList.add('hidden');
      this.el.secure.classList.remove('show');
      this.el.spec.textContent = '';
      this.el.hint.textContent = '';
      this.m = null;
      this.showHelp = false;
      this.lastSec = -1;
    }
  }

  toggleHelp() { this.showHelp = !this.showHelp; this.hintUntil = 0; }

  // Spielstand vom Server (alle 0,5 s)
  meta(m) {
    this.m = m;
    this.tl = m.tl;
    this.tlAt = performance.now() / 1000;
    const g = this.game, my = g.myTeam;
    const teams = m.mode !== 'ffa';
    this.el.round.classList.toggle('ffa', !teams);
    if (teams) {
      // eigenes Team immer links
      const left = my === 'B' ? 'B' : 'A', right = left === 'A' ? 'B' : 'A';
      const val = (t) => (m.mode === 'rounds' ? m.sc[t] : m.list.filter((e) => e[2] === t).reduce((s, e) => s + e[4], 0));
      this.el.ra.textContent = val(left);
      this.el.rb.textContent = val(right);
      this.el.ra.className = 'mine';
      let info = '';
      if (m.mode === 'rounds') {
        const aliveL = m.list.filter((e) => e[2] === left && e[6]).length, aliveR = m.list.filter((e) => e[2] === right && e[6]).length;
        info = `RUNDE ${m.rn} · ${m.att === left ? 'ANGRIFF' : 'VERTEIDIGUNG'} · ${aliveL} gegen ${aliveR}`;
        if (m.ph === 'wait') info = 'WARTE AUF SPIELER';
      } else info = 'TEAM-DEATHMATCH';
      this.el.ri.textContent = info;
    } else {
      const me = m.list.find((e) => e[0] === g.net.myId);
      const top = Math.max(0, ...m.list.map((e) => e[4]));
      this.el.ra.textContent = me ? me[4] : 0;
      this.el.rb.textContent = top;
      this.el.ri.textContent = 'JEDER GEGEN JEDEN · DU / BESTER';
    }
    if (this.el.board.classList.contains('hidden') === false) this._board();
  }

  hitConfirm(head) {
    const h = this.el.hit;
    h.className = head ? 'head' : '';
    void h.offsetWidth;
    h.classList.add('show');
    this.game.audio.play('hit_tick', { volume: head ? 0.55 : 0.4, reverb: 0, rate: head ? 1.3 : 1 }) ||
      this.game.audio.play('casing', { volume: 0.25, rate: head ? 2.2 : 1.8, reverb: 0 });
  }

  killfeed(killer, victim, wid, head, mine, self) {
    const el = document.createElement('div');
    el.className = 'kf' + (mine ? ' mine' : '');
    el.innerHTML = self ? `<b>${esc(victim)}</b> <i>${WNAME[wid] || ''}</i>` : `<b>${esc(killer)}</b> <i>${WNAME[wid] || ''}${head ? ' · KOPF' : ''}</i> <b>${esc(victim)}</b>`;
    this.el.kf.appendChild(el);
    this.kills.push({ el, t: performance.now() / 1000 });
    while (this.kills.length > 5) this.kills.shift().el.remove();
  }

  secure(id, f) {
    this.secT = performance.now() / 1000 + 0.8;
    this.el.secL.textContent = f >= 1 ? `ZIEL ${id} GESICHERT` : `ZIEL ${id} WIRD GESICHERT`;
    this.el.secF.style.width = `${Math.round(Math.min(1, f) * 100)}%`;
  }

  _board() {
    const m = this.m, g = this.game;
    if (!m) { this.el.boardB.innerHTML = '<p class="empty">Warte auf Daten vom Server …</p>'; return; }
    const row = (e) => `<tr class="${e[0] === g.net.myId ? 'me' : ''}${e[6] ? '' : ' dead'}"><td>${esc(e[1])}${e[3] ? ' <i>BOT</i>' : ''}</td><td>${e[4]}</td><td>${e[5]}</td><td>${e[7]}</td><td>${e[3] ? '–' : e[8] + ' ms'}</td></tr>`;
    const head = '<tr><th>NAME</th><th>ABSCH.</th><th>TODE</th><th>PUNKTE</th><th>PING</th></tr>';
    const sort = (a, b) => b[7] - a[7] || b[4] - a[4];
    let html = '';
    if (m.mode === 'ffa') html = `<table>${head}${m.list.slice().sort(sort).map(row).join('')}</table>`;
    else for (const t of ['A', 'B']) html += `<h3 class="t${t}">${TEAM_NAME[t]}${m.mode === 'rounds' ? ' · ' + m.sc[t] : ''}${g.myTeam === t ? ' (DEIN TEAM)' : ''}</h3><table>${head}${m.list.filter((e) => e[2] === t).sort(sort).map(row).join('')}</table>`;
    this.el.boardT.textContent = `${g.serverName || ''} · ${g.mode ? g.mode.name.toUpperCase() : ''} · ${g.level.M.NAME.toUpperCase()}`;
    this.el.boardB.innerHTML = html + '<p class="foot">Tab loslassen zum Schließen · ausgegraut = ausgeschaltet</p>';
  }

  update(dt) {
    const g = this.game, p = g.player, w = g.weapons;
    const now = performance.now() / 1000;
    const sec = Math.floor(now);
    if (sec !== this.lastSec) {
      this.lastSec = sec;
      // echte Systemzeit als Bodycam-Zeitstempel (lokale Zeit des Spielers)
      const t = new Date();
      this.el.time.textContent = `${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`;
      this.el.date.textContent = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
      // Rundenzeit
      if (this.m) {
        const left = Math.max(0, Math.round(this.tl - (now - this.tlAt)));
        const ph = this.m.ph;
        this.el.rt.textContent = ph === 'prep' ? `START ${left}` : `${Math.floor(left / 60)}:${pad(left % 60)}`;
        this.el.rt.className = ph === 'prep' ? 'prep' : left <= 15 && ph === 'live' ? 'low' : '';
      }
    }
    this.el.osd.classList.toggle('hidden', !(g.state === 'play' || g.state === 'dead') || !g.settings.get('cameraLook'));
    this.el.dot.style.display = g.settings.get('dot') && !p.aiming && !p.dead ? 'block' : 'none';
    const cur = w.current;
    if (cur) {
      this.el.aw.textContent = cur.name; this.el.ac.textContent = cur.hud;
      // Magazin fast leer: Zahl wird hell/rot, damit man es im Gefecht sieht
      const lowAmmo = cur.mag !== undefined && cur.mag <= 4;
      this.el.ammo.classList.toggle('low', lowAmmo);
      this.el.ammo.classList.toggle('empty', cur.mag === 0);
    }
    this.el.ammo.classList.toggle('show', now < w.hudUntil && !p.dead);
    this._hotbar(now);
    const st = g.serverName ? `${g.serverName} · ${g.mode ? g.mode.short : ''}` : '';
    if (this.el.mode.textContent !== st) this.el.mode.textContent = st;
    if (this.feedItems.length && now - this.feedItems[0].t > 2.6) this.feedItems.shift().el.remove();
    if (this.kills.length && now - this.kills[0].t > 7) this.kills.shift().el.remove();
    // Punkte (Tab)
    const tab = g.input.down.has('Tab') && !g.paused;
    if (tab !== !this.el.board.classList.contains('hidden')) { this.el.board.classList.toggle('hidden', !tab); if (tab) this._board(); }
    // Ziel sichern (Angreifer im Zielbereich bekommen einen Hinweis)
    let inObj = null;
    if (this.m && this.m.mode === 'rounds' && this.m.ph === 'live' && this.m.att === g.myTeam && !p.dead) {
      const f = p.feet;
      inObj = g.level.M.OBJECTIVES.find((o) => f.x > o.min[0] && f.x < o.max[0] && f.z > o.min[2] && f.z < o.max[2] && f.y > o.min[1] - 0.5 && f.y < o.max[1]);
    }
    if (inObj && now >= this.secT) { this.el.secL.textContent = `T HALTEN: ZIEL ${inObj.id} SICHERN`; this.el.secF.style.width = '0%'; }
    this.el.secure.classList.toggle('show', now < this.secT || !!inObj);
    // Zuschauen / Tod
    let spec = '';
    if (p.dead) {
      if (g.spec) spec = `ZUSCHAUEN: ${g.spec.name}  ·  LINKE MAUS: WEITER`;
      else if (g.modeId === 'rounds') spec = g.killerName ? `AUSGESCHALTET VON ${g.killerName}  ·  WARTE AUF DIE NAECHSTE RUNDE` : 'WARTE AUF DIE NAECHSTE RUNDE';
      else spec = g.killerName ? `AUSGESCHALTET VON ${g.killerName}  ·  GLEICH GEHT ES WEITER` : 'GLEICH GEHT ES WEITER';
    }
    if (this.el.spec.textContent !== spec) this.el.spec.textContent = spec;
    const helpOn = this.showHelp || (now < this.hintUntil && g.settings.get('hints'));
    const txt = helpOn ? CONTROLS.map(([k, v]) => `${k.padEnd(16)} ${v}`).join('\n') : '';
    if (this.el.hint.textContent !== txt) this.el.hint.textContent = txt;
    this._vitals();
    this.el.damage.style.opacity = Math.min(1, p.damageFlash * 0.7).toFixed(3);
  }

  // Lebenszustand: nur sichtbar, wenn etwas nicht stimmt (sonst bleibt das Bild frei wie bei einer echten Bodycam)
  _vitals() {
    const g = this.game, p = g.player;
    let txt = '', cls = '';
    if (!p.dead && g.state === 'play') {
      const hp = Math.max(0, Math.round(p.health));
      const bleed = g.medical && g.medical.bleeding;
      if (hp < 35) { txt = `KRITISCH · ${hp}`; cls = 'crit'; }
      else if (hp < 70) { txt = `VERLETZT · ${hp}`; cls = 'hurt'; }
      if (bleed) { txt += (txt ? ' · ' : '') + 'BLUTUNG'; cls = 'crit'; }
    }
    const key = txt + '|' + cls;
    if (key === this.vitalsKey) return;
    this.vitalsKey = key;
    this.el.vitals.textContent = txt;
    this.el.vitals.className = cls;
  }

  _hotbar(now) {
    const g = this.game, w = g.weapons;
    const show = now < w.hudUntil && !g.player.dead;
    this.el.hotbar.classList.toggle('show', !!show);
    if (!show) return;
    const items = w.list.map((it, i) => {
      const name = it.id === 'g17' ? 'GLOCK 17' : it.id === 'ak74m' ? 'AK-74M' : it.count !== undefined ? 'M67' : 'MESSER';
      const cnt = it.mag !== undefined ? `${it.mag}/${it.reserve}` : it.count !== undefined ? `x${it.count}` : '';
      const empty = (it.count !== undefined && it.count <= 0) || (it.mag !== undefined && it.mag <= 0 && !(it.reserve > 0));
      return { i, name, cnt, empty, on: i === w.index };
    });
    const key = JSON.stringify(items);
    if (key !== this.slotKey) {
      this.slotKey = key;
      this.el.slots.innerHTML = items.map((s) => `<div class="hb${s.on ? ' on' : ''}${s.empty ? ' empty' : ''}"><span class="k">${s.i + 1}</span><span class="n">${s.name}</span><span class="c">${s.cnt || '&nbsp;'}</span></div>`).join('');
    }
  }

  feed(text) {
    if (!text) return;
    const el = document.createElement('div');
    el.className = 'fi';
    el.textContent = text;
    this.el.feed.appendChild(el);
    this.feedItems.push({ el, t: performance.now() / 1000 });
    while (this.feedItems.length > 4) this.feedItems.shift().el.remove();
  }

  banner(title, sub) {
    const b = this.el.banner;
    b.querySelector('.t').textContent = title;
    b.querySelector('.s').textContent = sub || '';
    b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
    clearTimeout(this.bannerT);
    this.bannerT = setTimeout(() => b.classList.remove('show'), 3600);
  }

  medHint(text) { this.feed(text); }

  fade(v) { this.el.fade.style.opacity = v ? '1' : '0'; }
}

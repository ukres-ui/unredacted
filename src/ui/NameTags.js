import * as THREE from 'three';
import { PLAYER_COLORS } from '../shared/Room.js';

// Farbige Namensschilder ueber den Koepfen der anderen Spieler (HTML-Elemente, nur transform/opacity -> kein Layout-Ruckeln).
//  - Mitspieler: Name + kleiner Lebensbalken, immer sichtbar (auch durch Waende, dann blasser).
//  - Gegner: nur wenn man sie wirklich sieht (freie Sichtlinie, unter 45 m) und das Fadenkreuz nahe an ihnen ist; weich ein-/ausgeblendet,
//    nie durch Waende. Jede Figur wird nur ca. 6 mal pro Sekunde auf Sichtlinie geprueft.
// Benutzung (Hauptsitzung): const tags = new NameTags(game); jedes Bild tags.update(dt); tags.show(false) im Menue; tags.clear() beim Verlassen.

const MAX = 12;
const ENEMY_RANGE = 45;
const LOS_EVERY = 1 / 6;
const _p = new THREE.Vector3(), _c = new THREE.Vector3(), _h = new THREE.Vector3();
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const CSS = `
.nt-root{position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;overflow:hidden;z-index:4}
.nt{position:absolute;left:0;top:0;display:none;flex-direction:column;align-items:center;gap:2px;will-change:transform,opacity;
  font:600 13px/1 Consolas,"Cascadia Mono",monospace;letter-spacing:.04em;white-space:nowrap}
.nt .nt-name{padding:2px 6px 3px;border-radius:2px;background:rgba(6,8,10,.55);text-shadow:0 1px 2px #000,0 0 3px #000;border-bottom:2px solid currentColor}
.nt .nt-bar{width:46px;height:4px;background:rgba(6,8,10,.65);box-shadow:0 0 0 1px rgba(0,0,0,.6)}
.nt .nt-fill{height:100%;width:100%;background:currentColor;transform-origin:left center}
.nt .nt-bar.low .nt-fill{background:#ff5a4d}
`;

export class NameTags {
  constructor(game) {
    this.game = game;
    this.visible = true;
    if (!document.getElementById('nt-style')) {
      const st = document.createElement('style'); st.id = 'nt-style'; st.textContent = CSS; document.head.appendChild(st);
    }
    this.root = document.createElement('div');
    this.root.className = 'nt-root';
    document.body.appendChild(this.root);
    this.tags = [];
    for (let i = 0; i < MAX; i++) {
      const el = document.createElement('div'); el.className = 'nt';
      const name = document.createElement('div'); name.className = 'nt-name';
      const bar = document.createElement('div'); bar.className = 'nt-bar';
      const fill = document.createElement('div'); fill.className = 'nt-fill';
      bar.appendChild(fill); el.append(name, bar); this.root.appendChild(el);
      this.tags.push({ el, name, bar, fill, id: 0, a: 0, text: '', color: '', shown: false, x: -9999, y: -9999, hp: -1, low: false });
    }
    this.cand = [];
    this.los = new Map();   // id -> { t, ok }
  }

  show(on) {
    this.visible = !!on;
    this.root.style.display = on ? '' : 'none';
    if (!on) this._hideAll();
  }

  clear() { this._hideAll(); this.los.clear(); for (const t of this.tags) t.id = 0; }

  _hideAll() { for (const t of this.tags) if (t.shown) { t.el.style.display = 'none'; t.shown = false; t.a = 0; } }

  // Sichtlinie von der Kamera zum Kopf oder zur Brust (gedrosselt)
  _visible(a, camPos, now) {
    let e = this.los.get(a.id);
    if (!e) { e = { t: -1, ok: false }; this.los.set(a.id, e); }
    if (now - e.t > LOS_EVERY) {
      e.t = now - Math.random() * 0.03;
      const P = this.game.physics;
      a.head(_h); _h.y += 0.1;
      let ok = P.lineOfSight(camPos, _h);
      if (!ok) { _c.set(a.pos.x, a.pos.y + 1.15, a.pos.z); ok = P.lineOfSight(camPos, _c); }
      e.ok = ok;
    }
    return e.ok;
  }

  update(dt) {
    const g = this.game;
    if (!this.visible || g.settings.get('nameTags') === false || !g.avatars || !g.engine) { if (this._any) { this._hideAll(); this._any = false; } return; }
    const cam = g.engine.camera, camPos = cam.position;
    const now = performance.now() / 1000;
    const teams = !!g.mode?.teams, myTeam = g.myTeam, myId = g.net.myId;
    const W = window.innerWidth, H = window.innerHeight, aspect = W / Math.max(1, H);
    // Kandidaten sammeln
    const cand = this.cand; cand.length = 0;
    for (const a of g.avatars.map.values()) {
      if (a.id === myId || !a.alive || a.dead || !a.root.visible || a.hiddenForSpectate) continue;
      const mate = teams && !!a.team && a.team === myTeam;
      a.head(_p); _p.y += 0.34;
      const dist = camPos.distanceTo(_p);
      if (!mate && dist > ENEMY_RANGE) continue;
      if (mate && dist > 140) continue;
      _c.copy(_p).project(cam);
      if (_c.z > 1 || Math.abs(_c.x) > 1.08 || Math.abs(_c.y) > 1.08) continue;
      let want, order;
      if (mate) {
        const los = this._visible(a, camPos, now);
        want = (los ? 1 : 0.42) * (1 - sstep(60, 140, dist));
        order = dist;
      } else {
        const r = Math.hypot(_c.x * aspect, _c.y);                   // Abstand zur Bildmitte (Fadenkreuz) in halben Bildhoehen
        const full = 0.09 + 0.6 / Math.max(dist, 3);
        const near = 1 - sstep(full, full + 0.11, r);
        want = near > 0.01 && this._visible(a, camPos, now) ? near * (1 - sstep(ENEMY_RANGE * 0.7, ENEMY_RANGE, dist)) : 0;
        order = 1000 + r;
      }
      cand.push({ a, mate, want, order, x: (_c.x * 0.5 + 0.5) * W, y: (-_c.y * 0.5 + 0.5) * H });
    }
    cand.sort((p, q) => p.order - q.order);
    // Schilder zuordnen (gleiche Spieler behalten ihr Schild)
    const used = new Set();
    let n = Math.min(cand.length, MAX);
    for (let i = 0; i < n; i++) {
      const c = cand[i];
      let t = this.tags.find((x) => x.id === c.a.id && !used.has(x));
      if (!t) t = this.tags.find((x) => !used.has(x) && !x.shown) || this.tags.find((x) => !used.has(x) && x.a < 0.05) || this.tags.find((x) => !used.has(x));
      if (!t) break;
      used.add(t);
      t.id = c.a.id;
      this._apply(t, c, dt);
    }
    // nicht benutzte ausblenden
    for (const t of this.tags) {
      if (used.has(t)) continue;
      if (t.shown) { t.a += (0 - t.a) * (1 - Math.exp(-dt * 12)); if (t.a < 0.02) { t.el.style.display = 'none'; t.shown = false; t.id = 0; } else t.el.style.opacity = t.a.toFixed(2); }
    }
    this._any = n > 0;
    // Sichtlinien-Merker alter Spieler aufraeumen (selten)
    if (this.los.size > 40) for (const id of this.los.keys()) if (!g.avatars.map.has(id)) this.los.delete(id);
  }

  _apply(t, c, dt) {
    const a = c.a;
    t.a += (c.want - t.a) * (1 - Math.exp(-dt * 10));
    if (t.a < 0.02 && c.want < 0.02) { if (t.shown) { t.el.style.display = 'none'; t.shown = false; } return; }
    if (!t.shown) { t.el.style.display = 'flex'; t.shown = true; t.x = -9999; }
    const color = PLAYER_COLORS[a.colorIdx] || '#fff';
    if (t.color !== color) { t.color = color; t.el.style.color = color; }
    if (t.text !== a.name) { t.text = a.name; t.name.textContent = a.name || '?'; }
    // Lebensbalken nur fuer Mitspieler
    if (c.mate) {
      if (t.bar.style.display !== '') t.bar.style.display = '';
      const hp = Math.max(0, Math.min(100, Math.round(a.hp)));
      if (hp !== t.hp) { t.hp = hp; t.fill.style.transform = `scaleX(${hp / 100})`; const low = hp <= 30; if (low !== t.low) { t.low = low; t.bar.classList.toggle('low', low); } }
    } else if (t.bar.style.display !== 'none') t.bar.style.display = 'none';
    // Lage (nur bei merklicher Aenderung schreiben)
    if (Math.abs(c.x - t.x) > 0.3 || Math.abs(c.y - t.y) > 0.3) {
      t.x = c.x; t.y = c.y;
      t.el.style.transform = `translate3d(${c.x.toFixed(1)}px,${c.y.toFixed(1)}px,0) translate(-50%,-100%)`;
    }
    t.el.style.opacity = t.a.toFixed(2);
  }
}

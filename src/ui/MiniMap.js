// Mini-Karte unten links (Canvas 2D): Grundriss aus den Kartendaten, dreht sich mit dem Blick.
// Mitspieler immer, Gegner nur mit Aufklärer (UAV) oder kurz, nachdem sie ohne Schalldämpfer geschossen haben.
import * as ROOM from '../shared/Room.js';

const PX_M = 4;                 // Zeichenmaßstab des Grundriss-Zwischenspeichers: Pixel je Meter
const VIEW_M = 46;              // so viele Meter zeigt die Karte in der Breite

export class MiniMap {
  constructor(game, canvas) {
    this.game = game;
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.cache = null;           // { mapId, floors: [canvas, canvas] }
    this.pings = new Map();      // Spieler-id -> Zeit des letzten lauten Schusses
    this.uavUntil = 0;
    this.last = 0;
  }
  ping(id) { this.pings.set(id, performance.now() / 1000); }
  uav(sec) { this.uavUntil = performance.now() / 1000 + sec; }

  // Grundriss je Etage einmal malen
  _build(M) {
    const w = M.MAP_SIZE.w, d = M.MAP_SIZE.d;
    const x0 = -w / 2 - 2, z0 = -d / 2 - 2, W = Math.ceil((w + 4) * PX_M), H = Math.ceil((d + 4) * PX_M);
    const floors = [];
    const f2 = M.FLOOR2 || 3.3;
    for (let f = 0; f < 2; f++) {
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const g = c.getContext('2d');
      g.fillStyle = '#0c100e'; g.fillRect(0, 0, W, H);
      const y = f * f2 + 0.9;                       // Schnitt in 0,9 m über dem Boden dieser Etage
      // Innenräume etwas heller (Raster 1 m)
      if (M.isIndoor) {
        g.fillStyle = 'rgba(120,130,118,0.16)';
        for (let x = x0; x < x0 + w + 4; x += 1) for (let z = z0; z < z0 + d + 4; z += 1) { try { if (M.isIndoor(x + 0.5, y, z + 0.5)) g.fillRect((x - x0) * PX_M, (z - z0) * PX_M, PX_M, PX_M); } catch (e) { /* egal */ } }
      }
      for (const b of M.BOX_LIST) {
        if (!(b.vis || b.kind === 'ghost' || b.kind === 'ghostwood')) continue;
        if (b.kind === 'floor' || b.kind === 'deco' || b.kind === 'bush' || b.kind === 'bound' || b.kind === 'fence') continue;
        if (!(b.min[1] < y && b.max[1] > y)) continue;
        const bw = b.max[0] - b.min[0], bd = b.max[2] - b.min[2];
        if (bw > 50 || bd > 50) continue;
        const thin = Math.min(bw, bd) < 0.7;       // dünn = Wand, sonst Gegenstand
        g.fillStyle = b.kind === 'wood' || b.kind === 'rail' ? 'rgba(170,150,110,0.7)' : thin ? 'rgba(226,222,206,0.92)' : 'rgba(150,156,146,0.8)';
        g.fillRect((b.min[0] - x0) * PX_M, (b.min[2] - z0) * PX_M, Math.max(1.5, bw * PX_M), Math.max(1.5, bd * PX_M));
      }
      floors.push(c);
    }
    this.cache = { mapId: M.ID, floors, x0, z0 };
  }

  // alle 1/20 s (turbo: 1/8 s) aufgerufen
  draw(now) {
    const g = this.game, M = g.level && g.level.M, p = g.player;
    if (!M || !p) return;
    if (!this.cache || this.cache.mapId !== M.ID) this._build(M);
    const cv = this.cv, ctx = this.ctx;
    const size = Math.round(cv.clientWidth * (window.devicePixelRatio > 1 ? 1.5 : 1)) || 200;
    if (cv.width !== size) { cv.width = size; cv.height = size; }
    const S = cv.width, ppm = S / VIEW_M;
    const feet = p.feet;
    const floor = feet.y > (M.FLOOR2 || 3.3) - 0.6 ? 1 : 0;
    const fwdx = -Math.sin(p.yaw), fwdz = -Math.cos(p.yaw);
    const rot = -Math.PI / 2 - Math.atan2(fwdz, fwdx);
    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.rotate(rot);
    // Grundriss: Weltpunkt (x,z) -> Pixel
    const sc = ppm / PX_M;
    ctx.save();
    ctx.scale(sc, sc);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.cache.floors[floor], -(feet.x - this.cache.x0) * PX_M, -(feet.z - this.cache.z0) * PX_M);
    ctx.restore();
    const px = (x) => (x - feet.x) * ppm, pz = (z) => (z - feet.z) * ppm;
    const lim = S * 0.5 - 6;
    // Ziele und Punkte
    const m = g.hud && g.hud.m;
    ctx.font = `700 ${Math.round(S * 0.075)}px Quantico, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const clampPt = (x, y) => { const r = Math.hypot(x, y); if (r <= lim) return [x, y, false]; return [x * lim / r, y * lim / r, true]; };
    const label = (txt, x, y, col, filled) => {
      const [cx, cy, edge] = clampPt(x, y);
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(-rot);
      const r = S * (edge ? 0.04 : 0.055);
      ctx.fillStyle = filled ? col : 'rgba(6,8,7,0.8)'; ctx.strokeStyle = col; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.rect(-r, -r, r * 2, r * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = filled ? '#101208' : col; ctx.fillText(txt, 0, 1); ctx.restore();
    };
    if (m && m.dom && m.dom.length) {
      for (const dp of m.dom) {
        const mine = dp.o === g.myTeam, theirs = dp.o && dp.o !== g.myTeam;
        label(dp.id, px(dp.p[0]), pz(dp.p[2]), mine ? '#8db4d3' : theirs ? '#d49c82' : '#c9c5b5', !!dp.o);
      }
    } else if (m && m.mode === 'rounds' && M.OBJECTIVES) {
      for (const o of M.OBJECTIVES) label(o.id, px((o.min[0] + o.max[0]) / 2), pz((o.min[2] + o.max[2]) / 2), '#ffe24a', false);
    }
    // Mitspieler und Gegner
    const t = now;
    const teams = !!(g.mode && g.mode.teams);
    const uav = t < this.uavUntil;
    const dot = (a, col, kind) => {
      const x = px(a.pos.x), z = pz(a.pos.z);
      const dy = a.pos.y - feet.y;
      if (Math.hypot(x, z) > lim + 4) return;
      const r = S * 0.034;
      ctx.save(); ctx.translate(x, z); ctx.rotate(-rot);
      ctx.fillStyle = col; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineWidth = 2;
      ctx.beginPath();
      if (kind === 'foe') { ctx.moveTo(0, -r * 1.35); ctx.lineTo(r * 1.2, 0); ctx.lineTo(0, r * 1.35); ctx.lineTo(-r * 1.2, 0); ctx.closePath(); }
      else ctx.arc(0, 0, r, 0, 6.2832);
      ctx.fill(); ctx.stroke();
      if (Math.abs(dy) > 2.2) { ctx.fillStyle = '#000'; ctx.font = `800 ${Math.round(S * 0.06)}px Quantico, sans-serif`; ctx.fillText(dy > 0 ? '+' : '–', 0, 0.5); }
      ctx.restore();
    };
    const info = (id) => { const row = m && m.list && m.list.find((e) => e[0] === id); return row; };
    for (const a of g.avatars ? g.avatars.list : []) {
      if (!a.alive || a.dead || a.id === g.net.myId) continue;
      const row = info(a.id);
      const friend = teams && a.team === g.myTeam;
      if (friend) { dot(a, '#6fb1ff', 'mate'); continue; }
      const pg = this.pings.get(a.id);
      const loud = pg !== undefined && t - pg < 2.2;
      if (uav || loud) dot(a, '#ff5a45', 'foe');
    }
    if (g.gear) g.gear.drawMini(ctx, px, pz, S, rot, lim, t);       // Zusatz-Gegenstaende: Melder-Meldungen und Markierte
    // ich selbst (Spitze zeigt nach oben)
    ctx.restore();
    ctx.save(); ctx.translate(S / 2, S / 2);
    ctx.fillStyle = '#ffe24a'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
    const r = S * 0.05;
    ctx.beginPath(); ctx.moveTo(0, -r * 1.3); ctx.lineTo(r, r); ctx.lineTo(0, r * 0.4); ctx.lineTo(-r, r); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    // Norden am Rand
    const na = rot - Math.PI / 2;               // Richtung nach Norden (−z) im Bild
    const nx = S / 2 + Math.cos(na + Math.PI) * 0, ny = 0;
    void nx; void ny;
    ctx.save(); ctx.translate(S / 2, S / 2); ctx.rotate(rot);
    ctx.translate(0, -(S / 2 - S * 0.07)); ctx.rotate(-rot);
    ctx.fillStyle = 'rgba(6,8,7,0.75)'; ctx.fillRect(-S * 0.05, -S * 0.05, S * 0.1, S * 0.1);
    ctx.fillStyle = '#ffe24a'; ctx.font = `800 ${Math.round(S * 0.075)}px Quantico, sans-serif`; ctx.fillText('N', 0, 1);
    ctx.restore();
    // Aufklärer-Rand
    if (uav) { ctx.strokeStyle = 'rgba(255,226,74,0.95)'; ctx.lineWidth = 3; ctx.strokeRect(1.5, 1.5, S - 3, S - 3); }
  }
}

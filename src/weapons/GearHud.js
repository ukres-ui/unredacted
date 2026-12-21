import * as THREE from 'three';
import { GEAR } from '../shared/gear.js';
import { GEAR_SVG } from '../ui/GearIcons.js';

// Anzeigen der Zusatz-Gegenstaende: Leiste mit den zwei Plaetzen, Bildstoerungen (Blendung, Schock, Rauch, Adrenalin),
// Markierungen (Farbkugel) und Zeichnungen fuer die Mini-Karte. Alles per HTML-Ebenen: wirkt auf jeder Grafikstufe gleich,
// ohne Nachbearbeitungs-Durchlauf (der fehlt auf turbo/low).

const _v = new THREE.Vector3();
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

export class GearHud {
  constructor(game, gear) {
    this.game = game;
    this.gear = gear;
    for (const id of ['gearfx', 'gearmarks', 'gearbar']) { const old = document.getElementById(id); if (old) old.remove(); }      // neues Spiel: alte Ebenen weg
    this.fx = document.createElement('div');
    this.fx.id = 'gearfx';
    this.fx.innerHTML = '<i class="smoke"></i><i class="adr"></i><i class="stun"></i><i class="flash after"></i><i class="flash"></i>';
    document.body.appendChild(this.fx);
    this.e = { smoke: this.fx.querySelector('.smoke'), adr: this.fx.querySelector('.adr'), stun: this.fx.querySelector('.stun'), after: this.fx.querySelector('.flash.after'), flash: this.fx.querySelector('.flash:not(.after)') };
    this.marks = document.createElement('div');
    this.marks.id = 'gearmarks';
    document.body.appendChild(this.marks);
    this.markEls = [];
    const hud = document.getElementById('hud');
    this.bar = document.createElement('div');
    this.bar.id = 'gearbar';
    if (hud) hud.appendChild(this.bar);
    this.key = '';
    this.dens = 0;
    this.tacKey = 'Z';
    // Beschriftung der Taste je nach Tastaturbelegung (auf QWERTZ steht auf der Taste neben X "Y")
    try {
      const km = navigator.keyboard && navigator.keyboard.getLayoutMap && navigator.keyboard.getLayoutMap();
      if (km) km.then((m) => { const c = m.get('KeyZ'); if (c) { this.tacKey = c.toUpperCase(); this.key = ''; } }).catch(() => {});
    } catch (e) { /* Standard */ }
  }

  setOpacity(el, v) {
    const s = v <= 0.003 ? '0' : v.toFixed(3);
    if (el._o !== s) { el._o = s; el.style.opacity = s; }
  }

  // Leiste: zwei Chips (Wurf, Taktisch)
  _bar(now) {
    const G = this.gear, w = this.game.weapons;
    const throwKind = G.sel.throw, tacKind = G.sel.tac;
    const tcount = throwKind === 'm67' ? (w.list[3] ? w.list[3].count : 0) : (G.counts[throwKind] | 0);
    const items = [];
    const mk = (slot, kind, cnt, key) => {
      if (!kind || kind === 'none') return;
      const left = Math.max(0, (G.cdUntil[kind] || 0) - now);
      items.push({ slot, kind, cnt, key, on: w.current && w.current.isGear && w.current.slot === slot || (slot === 'throw' && kind === 'm67' && w.current === w.list[3]), cool: left > 0.05 ? Math.min(1, left / 1.2) : 0 });
    };
    mk('throw', throwKind, tcount, 'G');
    mk('tac', tacKind, G.counts[tacKind] | 0, this.tacKey);
    const key = JSON.stringify(items.map((i) => [i.kind, i.cnt, i.on, Math.round(i.cool * 10), i.key])) + (this.game.state === 'play');
    if (key === this.key) return;
    this.key = key;
    this.bar.innerHTML = this.game.modeId === 'gun' || this.game.state !== 'play' ? '' : items.map((i) => {
      const d = GEAR[i.kind];
      return `<div class="gb${i.on ? ' on' : ''}${i.cnt <= 0 ? ' empty' : ''}${i.cool ? ' cool' : ''}" style="--p:${i.cool.toFixed(2)}"><span class="ic">${GEAR_SVG[i.kind] || ''}</span><span class="nm">${d.short}</span><span class="ct"><b>${i.key}</b>${i.cnt}x</span></div>`;
    }).join('');
  }

  update(dt, now) {
    const G = this.gear, g = this.game, E = this.e, p = g.player;
    this._bar(now);
    const dead = !p || p.dead;
    // Blendung: erst volles Weiss, dann langsam klarer (Nachbild)
    let flash = 0, after = 0;
    const f = G.fl;
    if (f && !dead) {
      const a = now - f.t0, peak = clamp(0.35 + f.k * 0.9);
      const hold = f.dur * 0.28;
      if (a < 0) flash = 0;
      else if (a < hold) flash = peak;
      else if (a < f.dur) { const k = (a - hold) / (f.dur - hold); flash = peak * (1 - k) * (1 - k); after = peak * 0.8 * (1 - k); }
      else G.fl = null;
    }
    this.setOpacity(E.flash, flash);
    this.setOpacity(E.after, after);
    document.body.classList.toggle('gear-blind', flash > 0.5);
    // Schock: flackerndes Blau, Anzeige zuckt
    let stun = 0;
    const s = G.st;
    if (s && !dead) {
      const a = now - s.t0;
      if (a < s.dur) { const fade = clamp((s.dur - a) / 0.8); stun = (0.55 + 0.35 * Math.sin(a * 37) * Math.sin(a * 11.3)) * fade; if (Math.random() < dt * 3) p.addShake(0.1); }
      else G.st = null;
    }
    this.setOpacity(E.stun, clamp(stun, 0, 1));
    document.body.classList.toggle('gear-stun', !!G.st && !dead);
    // Adrenalin: rote Raender im Herzschlag, danach ausklingen
    let adr = 0;
    const r = G.adr;
    if (r && !dead) {
      const a = now - r.t0;
      if (a < r.dur) {
        const beat = Math.pow(Math.max(0, Math.sin(a * 11)), 6);
        const fade = a < 0.4 ? a / 0.4 : a > r.dur - 1.5 ? (r.dur - a) / 1.5 : 1;
        adr = (0.35 + 0.5 * beat) * fade;
      } else if (a > r.dur + r.after) G.adr = null;
    }
    this.setOpacity(E.adr, adr);
    // Rauch: wer mitten in der Wolke steht, sieht fast nur noch Grau
    let want = 0;
    if (G.smoke && !dead) want = G.smoke.densityAt(g.engine.camera.position) * 0.92;
    this.dens += (want - this.dens) * Math.min(1, dt * 5);
    this.setOpacity(E.smoke, this.dens);
    // Markierungen (Farbkugel)
    this._marks(now);
  }

  _marks(now) {
    const G = this.gear, g = this.game, cam = g.engine.camera;
    const list = G.marks.filter((m) => m.until > now);
    G.marks = list;
    while (this.markEls.length < list.length) { const el = document.createElement('i'); this.marks.appendChild(el); this.markEls.push(el); }
    for (let i = 0; i < this.markEls.length; i++) {
      const el = this.markEls[i], m = list[i];
      if (!m || g.player.dead) { if (el._on) { el.style.display = 'none'; el._on = false; } continue; }
      // lebende Figur nehmen, sonst die letzte gemeldete Stelle
      const av = g.avatars && g.avatars.list.find((a) => a.id === m.id);
      if (av && av.pos) _v.set(av.pos.x, av.pos.y + 2.15, av.pos.z); else _v.set(m.x, m.y + 2.15, m.z);
      _v.project(cam);
      const vis = _v.z < 1 && Math.abs(_v.x) < 1.05 && Math.abs(_v.y) < 1.05;
      if (!vis) { if (el._on) { el.style.display = 'none'; el._on = false; } continue; }
      el._on = true; el.style.display = 'block';
      el.style.transform = `translate(${((_v.x + 1) / 2 * innerWidth).toFixed(1)}px, ${((1 - _v.y) / 2 * innerHeight).toFixed(1)}px)`;
    }
  }

  // Mini-Karte: Meldungen des Bewegungsmelders und Markierte. Wird von MiniMap.draw aufgerufen (ctx ist gedreht, px/pz rechnen Weltpunkte in Pixel).
  drawMini(ctx, px, pz, S, rot, lim, now) {
    const G = this.gear;
    ctx.save();
    for (const p of G.pings) {
      const age = now - p.t;
      if (age > 1.3) continue;
      const x = px(p.x), z = pz(p.z);
      if (Math.hypot(x, z) > lim + 4) continue;
      const a = 1 - age / 1.3, r = S * (p.shot ? 0.04 : 0.032);
      ctx.save(); ctx.translate(x, z); ctx.rotate(-rot);
      ctx.fillStyle = `rgba(255,138,61,${0.35 + a * 0.65})`; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.rect(-r, -r, r * 2, r * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = `rgba(255,138,61,${a * 0.7})`; ctx.beginPath(); ctx.arc(0, 0, r * (1.4 + (1 - a) * 2.2), 0, 6.2832); ctx.stroke();
      ctx.restore();
    }
    for (const m of G.marks) {
      if (m.until <= now) continue;
      const av = this.game.avatars && this.game.avatars.list.find((a) => a.id === m.id);
      const wx = av && av.pos ? av.pos.x : m.x, wz = av && av.pos ? av.pos.z : m.z;
      const x = px(wx), z = pz(wz), r = S * 0.05;
      if (Math.hypot(x, z) > lim + 4) continue;
      ctx.save(); ctx.translate(x, z); ctx.rotate(-rot);
      ctx.fillStyle = '#ff8a3d'; ctx.strokeStyle = 'rgba(0,0,0,0.9)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(r, 0); ctx.lineTo(0, r); ctx.lineTo(-r, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    // eigener und Team-Melder: kleines Quadrat mit Ring in Blau
    for (const o of G.objs.values()) {
      if (o.kind !== 'sensor' || !o.friend) continue;
      const x = px(o.pos.x), z = pz(o.pos.z);
      if (Math.hypot(x, z) > lim + 4) continue;
      ctx.save(); ctx.translate(x, z); ctx.rotate(-rot);
      ctx.strokeStyle = 'rgba(90,162,255,0.55)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, px(o.pos.x + 13) - px(o.pos.x), 0, 6.2832); ctx.stroke();
      const r = S * 0.026; ctx.fillStyle = '#5aa2ff'; ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.restore();
    }
    ctx.restore();
  }

  clear() {
    for (const k of ['flash', 'after', 'stun', 'adr', 'smoke']) this.setOpacity(this.e[k], 0);
    document.body.classList.remove('gear-blind', 'gear-stun');
    for (const el of this.markEls) { el.style.display = 'none'; el._on = false; }
    this.dens = 0; this.key = '';
  }
}

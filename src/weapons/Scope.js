// Zielfernrohr-Ueberlagerung (HTML/CSS, ohne Shader): schwarzer Rand mit rundem Okular, feines Fadenkreuz mit Mil-Punkten,
// leichtes Schwanken der Waffe, Shift = Atem anhalten (hoechstens ~3 s, danach schwerer Atem).
// Die Datei legt ihr Element und ihren Stil selbst an (index.html/style.css gehoeren der Oberflaeche).

const CSS = `
#unr-scope{position:fixed;inset:0;z-index:6;pointer-events:none;opacity:0;visibility:hidden;--r:42vmin;--cw:1px}
#unr-scope .mask{position:absolute;inset:0;background:radial-gradient(circle at 50% 50%,transparent 0,transparent calc(var(--r) - 2px),rgba(0,0,0,.55) calc(var(--r) - 0.5px),#000 calc(var(--r) + 1.2px))}
#unr-scope .rim{position:absolute;left:50%;top:50%;width:calc(var(--r)*2);height:calc(var(--r)*2);margin:calc(var(--r)*-1) 0 0 calc(var(--r)*-1);border-radius:50%;
  box-shadow:inset 0 0 calc(var(--r)*.22) calc(var(--r)*.05) rgba(0,0,0,.78),inset 0 0 0 1px rgba(160,170,180,.18);
  background:radial-gradient(circle at 32% 28%,rgba(190,215,255,.07),transparent 38%),radial-gradient(circle at 50% 50%,transparent 62%,rgba(0,0,0,.28) 100%)}
#unr-scope svg{position:absolute;left:50%;top:50%;width:calc(var(--r)*2);height:calc(var(--r)*2);margin:calc(var(--r)*-1) 0 0 calc(var(--r)*-1);overflow:visible}
#unr-scope .info{position:absolute;left:50%;top:calc(50% + var(--r) + 2.2vmin);transform:translateX(-50%);font:11px Consolas,monospace;letter-spacing:.14em;color:rgba(232,228,218,.55);text-align:center}
#unr-scope .breath{width:12vmin;height:2px;background:rgba(232,228,218,.16);margin:5px auto 0}
#unr-scope .breath i{display:block;height:100%;width:100%;background:rgba(232,228,218,.75);transform-origin:left}
`;

const SVG = `<svg viewBox="-100 -100 200 200" xmlns="http://www.w3.org/2000/svg" stroke-linecap="butt">
  <g stroke="#000" fill="none">
    <line x1="-100" y1="0" x2="-7" y2="0" stroke-width=".35"/><line x1="7" y1="0" x2="100" y2="0" stroke-width=".35"/>
    <line x1="0" y1="-100" x2="0" y2="-7" stroke-width=".35"/><line x1="0" y1="7" x2="0" y2="100" stroke-width=".35"/>
    <line x1="-100" y1="0" x2="-30" y2="0" stroke-width=".9"/><line x1="30" y1="0" x2="100" y2="0" stroke-width=".9"/>
    <line x1="0" y1="-100" x2="0" y2="-30" stroke-width=".9"/><line x1="0" y1="30" x2="0" y2="100" stroke-width=".9"/>
    <g stroke-width=".5">
      <line x1="-14" y1="-1.6" x2="-14" y2="1.6"/><line x1="-21" y1="-1.6" x2="-21" y2="1.6"/><line x1="14" y1="-1.6" x2="14" y2="1.6"/><line x1="21" y1="-1.6" x2="21" y2="1.6"/>
      <line x1="-1.6" y1="14" x2="1.6" y2="14"/><line x1="-1.6" y1="21" x2="1.6" y2="21"/><line x1="-1.6" y1="28" x2="1.6" y2="28"/>
      <line x1="-1.6" y1="-14" x2="1.6" y2="-14"/><line x1="-1.6" y1="-21" x2="1.6" y2="-21"/>
    </g>
  </g>
  <circle cx="0" cy="0" r=".5" fill="#c4281a" opacity=".85"/>
</svg>`;

export class Scope {
  constructor(game) {
    this.game = game;
    this.el = null;
    this.t = 0;
    this.breath = 1;          // 1 = voll Luft, 0 = leer
    this.hold = false;
    this.gasp = 0;
    this.sway = { x: 0, y: 0 };
    this.shown = 0;
  }

  _build() {
    if (this.el || typeof document === 'undefined') return;
    if (!document.getElementById('unr-scope-css')) {
      const st = document.createElement('style'); st.id = 'unr-scope-css'; st.textContent = CSS; document.head.appendChild(st);
    }
    const el = document.createElement('div');
    el.id = 'unr-scope';
    el.innerHTML = `<div class="mask"></div><div class="rim"></div>${SVG}<div class="info"><span class="zoom"></span><div class="breath"><i></i></div></div>`;
    document.body.appendChild(el);
    this.el = el;
    this.zoomEl = el.querySelector('.zoom');
    this.barEl = el.querySelector('.breath i');
  }

  // adsT: Zielfortschritt 0..1, zoom: Vergroesserung (Anzeige), active: Zielfernrohr-Waffe in der Hand
  update(dt, adsT, zoom, active) {
    const p = this.game.player;
    const want = active ? Math.max(0, Math.min(1, (adsT - 0.72) / 0.22)) : 0;
    this.shown += (want - this.shown) * Math.min(1, dt * 22);
    if (want === 0 && this.shown < 0.01) {
      this.shown = 0;
      if (this.el) { this.el.style.visibility = 'hidden'; this.el.style.opacity = '0'; }
      this._relax(dt);
      return false;
    }
    this._build();
    if (!this.el) return false;
    this.el.style.visibility = 'visible';
    this.el.style.opacity = String(this.shown);
    this.zoomEl.textContent = `${zoom}×`;
    // Atem anhalten: Shift (nur im Zielfernrohr)
    const input = this.game.input;
    const wantHold = !!(input && input.is && input.is('sprint')) && this.gasp <= 0 && this.breath > 0.02;
    this.hold = wantHold;
    if (this.hold) this.breath = Math.max(0, this.breath - dt / 3.2);
    else this.breath = Math.min(1, this.breath + dt / (this.gasp > 0 ? 2.6 : 4.2));
    if (this.breath <= 0.001 && input && input.is && input.is('sprint') && this.gasp <= 0) this.gasp = 1.6;   // Luft alle: schweres Atmen
    this.gasp = Math.max(0, this.gasp - dt);
    this.barEl.style.transform = `scaleX(${this.breath.toFixed(3)})`;
    // Schwanken: Waffe wandert in einer Acht; Amplitude in Grad, beim Luftanhalten fast still, nach Luftnot stark
    this.t += dt;
    const amp = this.hold ? 0.012 : this.gasp > 0 ? 0.30 : 0.085;
    const zoomK = 1 / Math.max(1, zoom * 0.5);       // staerkere Vergroesserung: Bewegung wirkt groesser, also kleiner machen
    const nx = amp * zoomK * (Math.sin(this.t * 1.7) + 0.55 * Math.sin(this.t * 3.1 + 1.3));
    const ny = amp * zoomK * (Math.sin(this.t * 1.3 + 0.7) * 0.8 + 0.5 * Math.cos(this.t * 2.6));
    const D = Math.PI / 180;
    // als Aenderung auf die Blickrichtung (Summe bleibt ~0, es gibt keinen Drift)
    if (p) { p.yaw += (nx - this.sway.x) * D; p.pitch += (ny - this.sway.y) * D; }
    this.sway.x = nx; this.sway.y = ny;
    return true;
  }

  _relax(dt) {
    // Schwanken abbauen, sobald das Zielfernrohr weg ist (Blick nicht dauerhaft verschoben lassen)
    const p = this.game.player;
    if ((this.sway.x || this.sway.y) && p) { p.yaw -= this.sway.x * Math.PI / 180; p.pitch -= this.sway.y * Math.PI / 180; }
    this.sway.x = this.sway.y = 0;
    this.breath = Math.min(1, this.breath + dt / 3);
    this.gasp = 0;
  }

  get scoped() { return this.shown > 0.5; }
  dispose() { if (this.el) { this.el.remove(); this.el = null; } }
}

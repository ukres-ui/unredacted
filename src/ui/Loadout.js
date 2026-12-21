// Ausrüstung: Waffenwahl, Werte-Balken, Aufsätze, Tarnungen. Wird im Hauptmenü und im Pausemenü benutzt.
import WD from '../data/weapons.json' with { type: 'json' };
import { PRIMARY_IDS, SECONDARY_IDS, ATTACHMENTS, CAMOS, CLASS_NAME, attachmentsFor, MAX_WEAPON_LEVEL } from '../core/Progress.js';
import { weaponImg } from './icons.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const fmt = (n) => Math.round(n).toLocaleString('de-DE');

// Balken aus weapons.json berechnet (0..100)
export function weaponStats(id) {
  const w = WD[id];
  if (!w || !w.cls) return null;
  const dmg = w.damage * (w.pellets || 1);
  const f = w.falloff || [20, 60, 0.6];
  const reach = Math.sqrt(((f[0] + f[1]) / 2 * (0.6 + 0.4 * f[2])) / 260);
  const control = 1 - clamp((w.recoilPitchDeg + w.recoilYawDeg * 0.5 - 1.5) / 6.5) * 0.85 - clamp((w.hipSpreadDeg - 1.2) / 5) * 0.15;
  const move = clamp((w.moveSpeedMult - 0.84) / 0.16) * 0.5 + (1 - clamp((w.adsTime - 0.14) / 0.24)) * 0.5;
  return {
    Schaden: Math.round(clamp(dmg / 125) * 100),
    Tempo: Math.round(clamp(Math.max(w.rpm, 60) / 800) * 100),
    Reichweite: Math.round(clamp(reach) * 100),
    Kontrolle: Math.round(clamp(control) * 100),
    Beweglichkeit: Math.round(clamp(move) * 100),
  };
}

export class LoadoutView {
  constructor(menu, root, pause) {
    this.menu = menu; this.root = root; this.pause = pause;
    this.p = menu.game.progress;
    this.slot = 'primary';
    this.sel = this.p.loadout.primary;
    this.render();
  }
  get ids() { return this.slot === 'primary' ? PRIMARY_IDS : SECONDARY_IDS; }

  render(focusSel) {
    const p = this.p, L = p.loadout;
    const id = this.sel, w = WD[id], st = weaponStats(id);
    const locked = !p.isUnlocked(id);
    const wl = p.weaponLevel(id);
    const nx = p.nextWeaponUnlock(id);
    const equipped = L.primary === id || L.secondary === id;
    const tile = (wid) => {
      const lk = !p.isUnlocked(wid), eq = L.primary === wid || L.secondary === wid;
      return `<li><button class="wtile${lk ? ' locked' : ''}" role="option" data-w="${wid}" aria-selected="${wid === id}">
        <span class="im">${weaponImg(wid)}</span>
        <span><b>${esc(WD[wid].name)}</b><small>${esc(WD[wid].klass || CLASS_NAME[WD[wid].cls] || '')}</small>${lk ? `<br><span class="lockbar">ab Stufe ${WD[wid].unlock}</span>` : eq ? '<br><span class="eq">Ausgerüstet</span>' : ''}</span></button></li>`;
    };
    const bar = (k, v) => `<div class="stat"><span>${k}</span><div class="tr"><i style="width:${v}%"></i></div><b>${v}</b></div>`;
    const atts = attachmentsFor(id).map((a) => {
      const un = p.isAttUnlocked(id, a), on = p.hasAtt(id, a.id);
      return `<button class="att${un ? '' : ' locked'}" data-att="${a.id}" aria-pressed="${on}" ${un ? '' : 'aria-disabled="true"'}>
        <b>${a.name}</b><small>${a.desc}</small><span class="st">${un ? (on ? 'AN' : 'AUS') : `<span class="lockbar">Waffenstufe ${a.lvl}</span>`}</span></button>`;
    }).join('');
    const camos = CAMOS.map((c) => {
      const un = p.isCamoUnlocked(id, c.id), on = (L.camo[id] || 'none') === c.id;
      return `<button class="camo${un ? '' : ' locked'}" data-camo="${c.id}" aria-pressed="${on}" ${un ? '' : 'aria-disabled="true"'} title="${un ? '' : `ab Waffenstufe ${c.lvl}`}">
        <i style="background:${c.col}"></i>${c.name}${un ? '' : `<br><span style="font:600 10px var(--mono)">Stufe ${c.lvl}</span>`}</button>`;
    }).join('');
    const xpIn = p.weaponXpInLevel(id), xpNeed = p.weaponXpForLevel(id);
    this.root.innerHTML = `
      <div class="gear-head"><div><h2>Ausrüstung</h2>
        <p class="lead">${this.pause ? 'Änderungen gelten ab deinem nächsten Leben.' : 'Wähle deine Waffen. Jede Waffe wird mit Abschüssen besser und schaltet Aufsätze und Tarnungen frei.'}</p></div></div>
      <div class="gear-tabs" role="tablist">
        <button role="tab" data-slot="primary" aria-selected="${this.slot === 'primary'}">Hauptwaffe<small>${esc(WD[L.primary].name)}</small></button>
        <button role="tab" data-slot="secondary" aria-selected="${this.slot === 'secondary'}">Zweitwaffe<small>${esc(WD[L.secondary].name)}</small></button>
      </div>
      <div class="gear-body">
        <ul class="wlist" role="listbox" aria-label="Waffen">${this.ids.map(tile).join('')}</ul>
        <div class="wdetail">
          <div>
            <div class="wshow"><div class="pic">${weaponImg(id)}</div>
              <h4>${esc(w.name)}</h4><div class="kl">${esc(w.klass || '')} · ${esc(w.caliber || '')}</div>
              <p>${esc(w.desc || '')}</p>
              <div class="stats">${st ? Object.entries(st).map(([k, v]) => bar(k, v)).join('') : ''}</div>
            </div>
            <div class="btn-row"><button class="btn primary" id="gear-eq" ${locked || equipped ? 'disabled' : ''}>${locked ? `Frei ab Spielerstufe ${w.unlock}` : equipped ? 'Ausgerüstet' : (this.slot === 'primary' ? 'Als Hauptwaffe wählen' : 'Als Zweitwaffe wählen')}</button></div>
          </div>
          <div class="wopts">
            <div class="wlv"><h5>Waffenstufe</h5>
              <div class="r"><b>${wl}</b><span>${wl >= MAX_WEAPON_LEVEL ? 'Höchste Stufe' : `${fmt(xpIn)} / ${fmt(xpNeed)} XP`}</span></div>
              <div class="xpbar"><i style="width:${wl >= MAX_WEAPON_LEVEL ? 100 : Math.round(xpIn / Math.max(1, xpNeed) * 100)}%"></i></div>
              <div class="nx">${nx ? `Stufe ${nx.at}: ${esc(nx.label || 'weiter')}` : 'Alles freigeschaltet.'}</div></div>
            <h5>Aufsätze</h5><div class="atts">${atts}</div>
            <h5>Tarnung</h5><div class="camos">${camos}</div>
          </div>
        </div>
      </div>`;
    this._bind();
    if (focusSel) { const el = this.root.querySelector(focusSel); if (el) el.focus(); }
  }

  _bind() {
    const r = this.root, p = this.p;
    r.querySelectorAll('[data-slot]').forEach((b) => { b.onclick = () => { this.slot = b.dataset.slot; this.sel = p.loadout[this.slot]; this.render(`[data-slot="${this.slot}"]`); }; });
    r.querySelectorAll('.wtile').forEach((b) => {
      b.onclick = () => {
        this.sel = b.dataset.w;
        // freie Waffe: gleich ausrüsten, gesperrte: nur ansehen
        if (p.isUnlocked(this.sel)) this._equip();
        this.render(`.wtile[data-w="${this.sel}"]`);
      };
      b.onkeydown = (e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        e.preventDefault();
        const list = [...r.querySelectorAll('.wtile')], i = list.indexOf(b) + (e.key === 'ArrowDown' ? 1 : -1);
        if (list[i]) list[i].focus();
      };
    });
    const eq = r.querySelector('#gear-eq');
    if (eq) eq.onclick = () => { this._equip(); this.render('#gear-eq'); };
    r.querySelectorAll('[data-att]').forEach((b) => { b.onclick = () => { if (b.classList.contains('locked')) return; p.toggleAtt(this.sel, b.dataset.att); this._after(); this.render(`[data-att="${b.dataset.att}"]`); }; });
    r.querySelectorAll('[data-camo]').forEach((b) => { b.onclick = () => { if (b.classList.contains('locked')) return; p.setCamo(this.sel, b.dataset.camo); this._after(); this.render(`[data-camo="${b.dataset.camo}"]`); }; });
  }
  _equip() { const ok = this.slot === 'primary' ? this.p.setPrimary(this.sel) : this.p.setSecondary(this.sel); if (ok) this._after(); }
  _after() { const g = this.menu.game; if (typeof g.onLoadoutChanged === 'function') g.onLoadoutChanged(this.p.loadout); }
}

// Ausrüstung: Waffenwahl, Werte-Balken, Aufsätze, Tarnungen. Wird im Hauptmenü und im Pausemenü benutzt.
import WD from '../data/weapons.json' with { type: 'json' };
import { PRIMARY_IDS, SECONDARY_IDS, ATTACHMENTS, CAMOS, CLASS_NAME, attachmentsFor, MAX_WEAPON_LEVEL } from '../core/Progress.js';
import { weaponImg } from './icons.js';
import { mountGearPick } from './GearPick.js';
import { mountCharacter } from './CharacterView.js';
import { GUN_SLOTS, GUN_SLOT_INDEX, gunUnlockLevel, ENGRAVE_MAX, sanitizeEngrave } from '../shared/cosmetics.js';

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
    this.mode = 'weapons';              // 'weapons' (Waffen und Gegenstände) oder 'char' (Charakter)
    this.sel = this.p.loadout.primary;
    this.render();
  }
  get ids() { return this.slot === 'primary' ? PRIMARY_IDS : SECONDARY_IDS; }

  // Umschalter Waffen / Charakter oben links (wird nach jedem Aufbau eingesetzt)
  _modeBar() {
    const h = this.root.querySelector('.g-left h2'); if (!h) return;
    const bar = document.createElement('div'); bar.className = 'gmode';
    bar.innerHTML = `<button data-gm="weapons" aria-pressed="${this.mode === 'weapons'}">Waffen</button><button data-gm="char" aria-pressed="${this.mode === 'char'}">Charakter</button>`;
    h.after(bar);
    bar.querySelectorAll('button').forEach((b) => { b.onclick = () => { if (this.mode === b.dataset.gm) return; this.mode = b.dataset.gm; if (this._cv) { this._cv.destroy(); this._cv = null; } this.render(`[data-gm="${this.mode}"]`); }; });
  }
  render(focusSel) {
    if (this._cv && this.mode !== 'char') { this._cv.destroy(); this._cv = null; }
    if (this.mode === 'char') { mountCharacter(this); this._modeBar(); this._focus(focusSel); return; }
    if (this.slot === 'gear') { mountGearPick(this); this._modeBar(); this._focus(focusSel); return; }        // dritte Seite: Zusatz-Gegenstaende (GearPick.js)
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
        <b>${a.name}</b><small>${a.desc}</small><span class="st">${un ? (on ? 'Dran' : 'Anbauen') : `<span class="lockbar">Waffenstufe ${a.lvl}</span>`}</span></button>`;
    }).join('');
    const camos = CAMOS.map((c) => {
      const un = p.isCamoUnlocked(id, c.id), on = (L.camo[id] || 'none') === c.id;
      return `<button class="camo${un ? '' : ' locked'}" data-camo="${c.id}" aria-pressed="${on}" ${un ? '' : 'aria-disabled="true"'} title="${un ? '' : `ab Waffenstufe ${c.lvl}`}">
        <i style="background:${c.col}"></i>${c.name}${un ? '' : `<br><span style="font:600 10px var(--mono)">Stufe ${c.lvl}</span>`}</button>`;
    }).join('');
    const xpIn = p.weaponXpInLevel(id), xpNeed = p.weaponXpForLevel(id);
    const vis = p.gunVis(id), pistol = w.cls === 'pistol';
    const vrows = GUN_SLOTS.map((S, si) => {
      if (pistol && S.pistol === false) return '';
      const ok = S.opts.map((n, k) => k).filter((k) => gunUnlockLevel(si, k) <= wl), pos = Math.max(0, ok.indexOf(vis[si]));
      return `<div class="vrow" data-vs="${si}"><span>${S.name}${S.note ? `<small>${S.note}</small>` : ''}</span><button data-vd="-1" aria-label="Zurück" ${ok.length < 2 ? 'disabled' : ''}>‹</button><b>${esc(S.opts[vis[si]] || S.opts[0] || '')}</b><button data-vd="1" aria-label="Weiter" ${ok.length < 2 ? 'disabled' : ''}>›</button><i>${pos + 1}/${ok.length}</i></div>`;
    }).join('');
    const engr = p.engraving(id);
    this.root.innerHTML = `
      <div class="g3${this.pause ? ' flat' : ''}">
        <div class="g-left"><h2>Ausrüstung</h2>
          <div class="gear-tabs" role="tablist">
            <button role="tab" data-slot="primary" aria-selected="${this.slot === 'primary'}">Hauptwaffe</button>
            <button role="tab" data-slot="secondary" aria-selected="${this.slot === 'secondary'}">Zweitwaffe</button>
            <button role="tab" data-slot="gear" aria-selected="false">Gegenstände</button>
          </div>
          <ul class="wlist" role="listbox" aria-label="Waffen">${this.ids.map(tile).join('')}</ul>
          ${this.pause ? '<p class="note">Gilt ab deinem nächsten Leben.</p>' : ''}</div>
        <div class="g-mid"><div class="wstage" title="Mit der Maus drehen">${this.pause ? weaponImg(id) : ''}</div>
          <div class="winfo"><h4>${esc(w.name)}</h4><div class="kl">${esc(w.klass || '')}, ${esc(w.caliber || '')}</div><p>${esc(w.desc || '')}</p>
            <div class="stats">${st ? Object.entries(st).map(([k, v]) => bar(k, v)).join('') : ''}</div>
            <button class="btn primary big" id="gear-eq" ${locked || equipped ? 'disabled' : ''}>${locked ? `Frei ab Stufe ${w.unlock}` : equipped ? 'Ausgerüstet' : (this.slot === 'primary' ? 'Als Hauptwaffe wählen' : 'Als Zweitwaffe wählen')}</button></div></div>
        <div class="g-right wopts">
          <div class="wlv"><h5>Waffenstufe ${wl}</h5>
            <div class="xpbar"><i style="width:${wl >= MAX_WEAPON_LEVEL ? 100 : Math.round(xpIn / Math.max(1, xpNeed) * 100)}%"></i></div>
            <div class="nx"><span>${nx ? `Stufe ${nx.at}: ${esc(nx.label || 'weiter')}` : 'Alles freigeschaltet'}</span><span>${wl >= MAX_WEAPON_LEVEL ? 'Höchste Stufe' : `${fmt(xpIn)} / ${fmt(xpNeed)} XP`}</span></div></div>
          <h5>Aufsätze</h5><div class="atts">${atts}</div>
          <h5>Tarnung</h5><div class="camos">${camos}</div>
          <h5>Optik</h5><div class="vrows">${vrows}</div>
          <h5>Gravur</h5><div class="engr"><input id="gear-engr" maxlength="${ENGRAVE_MAX}" value="${esc(engr)}" placeholder="Name auf dem Schild" spellcheck="false" autocomplete="off"><small>Ein Namensschild am Vorderschaft. Höchstens ${ENGRAVE_MAX} Zeichen.</small></div>
        </div>
      </div>`;
    // die Waffe selbst hängt als 3D-Modell in der Szene dahinter
    const ms = this.menu.game.menuScene;
    if (!this.pause && ms) ms.showWeapon(id, (L.att && L.att[id]) | 0, L.camo[id] || 'none', p.cleanGunVis(id), p.engraving(id));
    const stg = this.root.querySelector('.wstage');
    if (stg && ms) stg.onpointerdown = () => ms.startDrag();
    if (this.lastId === id) this.root.firstElementChild.classList.add('still');       // gleiche Waffe: Balken nicht noch einmal wachsen lassen
    this.lastId = id;
    this._bind();
    this._modeBar();
    this._focus(focusSel);
  }
  _focus(sel) { if (sel) { const el = this.root.querySelector(sel); if (el) el.focus(); } }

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
    r.querySelectorAll('.vrow').forEach((row) => {
      const si = +row.dataset.vs, S = GUN_SLOTS[si], wl = p.weaponLevel(this.sel);
      row.querySelectorAll('[data-vd]').forEach((b) => {
        b.onclick = () => {
          const ok = S.opts.map((n, k) => k).filter((k) => gunUnlockLevel(si, k) <= wl), cur = p.gunVis(this.sel)[si];
          if (ok.length < 2) return;
          const n = ok[(Math.max(0, ok.indexOf(cur)) + +b.dataset.vd + ok.length) % ok.length];
          p.setGunVis(this.sel, si, n); this._after(); this.render(`.vrow[data-vs="${si}"] [data-vd="${b.dataset.vd}"]`);
        };
      });
    });
    const en = r.querySelector('#gear-engr');
    if (en) {
      en.oninput = () => { clearTimeout(this._et); this._et = setTimeout(() => { p.setEngraving(this.sel, sanitizeEngrave(en.value)); this._after(); const ms = this.menu.game.menuScene; const L = p.loadout; if (!this.pause && ms) ms.showWeapon(this.sel, (L.att && L.att[this.sel]) | 0, L.camo[this.sel] || 'none', p.cleanGunVis(this.sel), p.engraving(this.sel)); }, 350); };
      en.onkeydown = (e) => e.stopPropagation();
    }
    r.querySelectorAll('[data-camo]').forEach((b) => { b.onclick = () => { if (b.classList.contains('locked')) return; p.setCamo(this.sel, b.dataset.camo); this._after(); this.render(`[data-camo="${b.dataset.camo}"]`); }; });
  }
  _equip() { const ok = this.slot === 'primary' ? this.p.setPrimary(this.sel) : this.p.setSecondary(this.sel); if (ok) this._after(); }
  _after() { const g = this.menu.game; if (typeof g.onLoadoutChanged === 'function') g.onLoadoutChanged(this.p.loadout); }
}

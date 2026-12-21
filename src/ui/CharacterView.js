// Ausrüstung, Seite "Charakter": große Figur (frei drehbar), Platzliste links, Auswahl rechts, 5 Outfit-Plätze, Zufall, Zurücksetzen.
// Die Figur wird vom Waffen-Studio (MenuScene) gezeichnet; hier liegt nur die Bedienung darüber.
import { SLOTS, SLOT_INDEX, CLOTH, SKIN, HAIR, PATCH_COL, BAND_COL, GROUPS, unlockLevel, slotNote, unlockedCount, defaultOutfit } from '../shared/cosmetics.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Markerlage: Knochen und Versatz in Meter (rechts, oben) in Kamerarichtung. Kamera: kein Platz soll auf dem anderen liegen.
const MARK = {
  helm: ['Head', 0, 0.2], aufsatz: ['Head', -0.2, 0.09], gesicht: ['Head', 0, -0.01], headset: ['Head', 0.2, 0.0],
  weste: ['Spine2', 0, 0.12], taschen: ['Spine', -0.2, 0.0], rucksack: ['Spine2', 0.24, 0.12], oberteil: ['Spine1', 0.0, -0.02],
  abzeichen: ['LeftArm', 0.13, 0.0], guertel: ['Hips', 0, 0.0], handschuhe: ['LeftHand', 0.13, -0.03], hose: ['RightUpLeg', -0.13, -0.05],
  knie: ['LeftLeg', 0.14, 0.02], stiefel: ['RightFoot', -0.14, 0.06],
};
const FOCUS = { helm: 'head', aufsatz: 'head', gesicht: 'head', headset: 'head', haut: 'head', haar: 'head', helmF: 'head', haubeF: 'head', weste: 'torso', taschen: 'torso', rucksack: 'torso', abzeichen: 'torso', oberteil: 'torso', westeF: 'torso', zubehoerF: 'torso', abzF: 'torso', binde: 'torso', guertel: 'torso', handschuhe: 'torso', hose: 'legs', knie: 'legs', stiefel: 'feet' };

export function mountCharacter(view) {
  if (view._cv) view._cv.destroy();
  view._cv = new CharacterView(view);
}

class CharacterView {
  constructor(view) {
    this.view = view; this.menu = view.menu; this.root = view.root; this.pause = view.pause;
    this.p = view.menu.game.progress; this.ms = view.menu.game.menuScene;
    this.slot = view.charSlot || 'helm';
    this.saveMode = false; this.alive = true; this.hover = null;
    this.render();
    if (!this.pause && this.ms) {
      this.ms.showCharacter(this.p.outfit).then(() => this.ms.charFocus(FOCUS[this.slot] || 'all'));
      this._loop = () => { if (!this.alive) return; if (!this.root.isConnected) { this.destroy(); return; } this._frame(); requestAnimationFrame(this._loop); };
      requestAnimationFrame(this._loop);
    }
  }
  destroy() { this.alive = false; if (this.ov) this.ov.remove(); if (this.ms && !this.pause) this.ms.leaveCharacter(); }

  slotInfo(i) { return SLOTS[i]; }
  curOpt(i) { return this.p.cos.outfit[i]; }
  optName(i, k) { return SLOTS[i].opts[k]; }

  render() {
    const p = this.p, lv = p.level, [have, all] = unlockedCount(lv);
    const rows = GROUPS.map((g) => `<h6>${g}</h6>` + SLOTS.map((s, i) => [s, i]).filter(([s]) => s.group === g).map(([s, i]) => {
      const cur = this.curOpt(i);
      return `<li><button class="csl" data-slot="${s.id}" aria-selected="${s.id === this.slot}"><b>${esc(s.name)}</b><small>${esc(cur === 0 && !s.cloth ? (s.opts[0]) : s.opts[cur])}</small></button></li>`;
    }).join('')).join('');
    const saved = [0, 1, 2, 3, 4].map((n) => `<button class="osl${p.cos.saved[n] ? ' has' : ''}" data-os="${n}" title="${p.cos.saved[n] ? (this.saveMode ? 'Überschreiben' : 'Laden') : 'Leer'}">${n + 1}</button>`).join('');
    this.root.innerHTML = `
      <div class="g3 cv${this.pause ? ' flat' : ''}">
        <div class="g-left"><h2>Ausrüstung</h2>
          <div class="cinfo"><b>${have}</b> von ${all} Teilen frei<small>Stufe ${lv}</small></div>
          <ul class="cslots" role="listbox" aria-label="Plätze">${rows}</ul></div>
        <div class="g-mid cmid">
          <div class="cbar">
            <button class="btn" id="c-rnd">Zufall</button><button class="btn" id="c-rst">Zurücksetzen</button>
            <span class="cos">
              <span class="seg"><button id="c-load" aria-pressed="${!this.saveMode}">Laden</button><button id="c-save" aria-pressed="${this.saveMode}">Speichern</button></span>
              <span class="oss" role="group" aria-label="Outfit-Plätze">${saved}</span></span>
          </div>
          ${this.pause ? '<p class="note">Die Vorschau gibt es im Hauptmenü. Hier wählst du nur. Gilt ab deinem nächsten Leben.</p>' : ''}
        </div>
        <div class="g-right copts"><div id="c-opts"></div></div>
      </div>`;
    this._renderOpts();
    this._bind();
    if (!this.pause) this._overlay();
  }

  _renderOpts() {
    const i = SLOT_INDEX[this.slot], S = SLOTS[i], p = this.p, lv = p.level, cur = this.curOpt(i);
    const note = slotNote(p.cos.outfit, this.slot);
    let list;
    const lockTxt = (k) => (unlockLevel(i, k) > lv ? `<span class="lk">Stufe ${unlockLevel(i, k)}</span>` : '');
    if (S.cloth || this.slot === 'zubehoerF') {
      const cols = S.opts.map((n, k) => {
        const c = this.slot === 'zubehoerF' ? (k === 0 ? null : CLOTH[SOLID_IDX(k - 1)]) : CLOTH[k];
        return { k, n, c };
      });
      list = `<div class="sw">${cols.map(({ k, n, c }) => {
        const un = unlockLevel(i, k) <= lv, bg = c ? (c.c.length > 1 ? `linear-gradient(115deg, ${c.c.map((x, j) => `${x} ${(j * 100 / c.c.length).toFixed(0)}% ${((j + 1) * 100 / c.c.length).toFixed(0)}%`).join(',')})` : c.c[0]) : 'repeating-linear-gradient(45deg,#333 0 4px,#222 4px 8px)';
        return `<button class="swc${un ? '' : ' locked'}" data-k="${k}" aria-pressed="${k === cur}" title="${esc(n)}${un ? '' : ' (Stufe ' + unlockLevel(i, k) + ')'}" style="background:${bg}"></button>`;
      }).join('')}</div><div class="swn" id="c-swn">${esc(S.opts[cur])}</div>`;
    } else if (S.id === 'haut' || S.id === 'haar' || S.id === 'abzF' || S.id === 'binde') {
      const arr = S.id === 'haut' ? SKIN : S.id === 'haar' ? HAIR : S.id === 'abzF' ? PATCH_COL : BAND_COL;
      list = `<div class="sw">${arr.map((c, k) => `<button class="swc" data-k="${k}" aria-pressed="${k === cur}" title="${esc(c.n)}" style="background:${c.c || 'repeating-linear-gradient(45deg,#3a3a3a 0 4px,#222 4px 8px)'}"></button>`).join('')}</div><div class="swn" id="c-swn">${esc(S.opts[cur])}</div>`;
    } else {
      list = `<ul class="ol" role="listbox">${S.opts.map((n, k) => `<li><button class="opt${unlockLevel(i, k) > lv ? ' locked' : ''}" data-k="${k}" aria-selected="${k === cur}"><span>${esc(n)}</span>${lockTxt(k)}</button></li>`).join('')}</ul>`;
    }
    this.root.querySelector('#c-opts').innerHTML = `<h5>${esc(S.name)}</h5>${note ? `<p class="cnote">${esc(note)}</p>` : ''}${list}`;
    this._bindOpts();
  }

  _bindOpts() {
    const i = SLOT_INDEX[this.slot], r = this.root, S = SLOTS[i];
    const swn = r.querySelector('#c-swn');
    r.querySelectorAll('#c-opts [data-k]').forEach((b) => {
      const k = +b.dataset.k;
      const locked = unlockLevel(i, k) > this.p.level;
      b.onclick = () => { if (locked) return; this.p.setOutfitSlot(i, k); this._changed(); };
      b.onpointerenter = () => { if (swn) swn.textContent = S.opts[k] + (locked ? ` (ab Stufe ${unlockLevel(i, k)})` : ''); this._preview(i, k); };
      b.onpointerleave = () => { if (swn) swn.textContent = S.opts[this.curOpt(i)]; this._preview(null); };
      b.onfocus = b.onpointerenter; b.onblur = b.onpointerleave;
    });
  }
  // Vorschau ohne zu speichern
  _preview(i, k) {
    if (!this.ms || this.pause) return;
    const o = this.p.outfit;
    if (i !== null && i !== undefined) o[i] = k;
    this.ms.charSet(o);
  }
  _changed() { this.ms && !this.pause && this.ms.charSet(this.p.outfit); this._refreshLists(); }
  _refreshLists() {
    const keep = this.root.querySelector('.cslots') ? this.root.querySelector('.cslots').scrollTop : 0;
    this.render();
    const l = this.root.querySelector('.cslots'); if (l) l.scrollTop = keep;
  }

  _bind() {
    const r = this.root, p = this.p;
    r.querySelectorAll('.csl').forEach((b) => {
      b.onclick = () => this._select(b.dataset.slot);
      b.onkeydown = (e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        e.preventDefault();
        const list = [...r.querySelectorAll('.csl')], j = list.indexOf(b) + (e.key === 'ArrowDown' ? 1 : -1);
        if (list[j]) { list[j].focus(); this._select(list[j].dataset.slot, true); }
      };
    });
    r.querySelector('#c-rnd').onclick = () => { p.randomizeOutfit(); this._changed(); };
    r.querySelector('#c-rst').onclick = () => { p.resetOutfit(); this._changed(); };
    r.querySelector('#c-load').onclick = () => { this.saveMode = false; this._refreshLists(); };
    r.querySelector('#c-save').onclick = () => { this.saveMode = true; this._refreshLists(); };
    r.querySelectorAll('[data-os]').forEach((b) => {
      b.onclick = () => {
        const n = +b.dataset.os;
        if (this.saveMode) { p.saveOutfitSlot(n); this._refreshLists(); } else if (p.loadOutfitSlot(n)) this._changed();
      };
    });
  }
  _select(slot, keepFocus) {
    this.slot = slot; this.view.charSlot = slot;
    this.root.querySelectorAll('.csl').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.slot === slot)));
    this._renderOpts();
    if (this.ms && !this.pause) this.ms.charFocus(FOCUS[slot] || 'all');
    void keepFocus;
  }

  // Marker und Klickfläche über der Figur
  _overlay() {
    if (this.ov) this.ov.remove();
    const ov = this.ov = document.createElement('div');
    ov.className = 'cover';
    ov.innerHTML = Object.keys(MARK).map((id) => `<button class="mk" data-mk="${id}" title="${esc(SLOTS[SLOT_INDEX[id]].name)}" aria-label="${esc(SLOTS[SLOT_INDEX[id]].name)}"></button>`).join('') + '<span class="mkn" id="mkn"></span><span class="hint">Ziehen zum Drehen. Platz anklicken zum Ändern.</span>';
    document.body.appendChild(ov);
    let down = null, moved = 0;
    ov.onpointerdown = (e) => { if (e.target.closest('.mk')) return; down = { x: e.clientX, y: e.clientY }; moved = 0; this.ms.drag = true; ov.setPointerCapture(e.pointerId); };
    ov.onpointermove = (e) => {
      if (down) { moved += Math.abs(e.movementX) + Math.abs(e.movementY); this.ms.charDrag(e.movementX); return; }
      const rc = ov.getBoundingClientRect(), s = this.ms.charPick(e.clientX - rc.left, e.clientY - rc.top);
      ov.style.cursor = s ? 'pointer' : 'grab';
    };
    ov.onpointerup = (e) => {
      this.ms.drag = false;
      if (down && moved < 6) { const rc = ov.getBoundingClientRect(), s = this.ms.charPick(e.clientX - rc.left, e.clientY - rc.top); if (s) this._select(s); }
      down = null;
    };
    ov.querySelectorAll('.mk').forEach((b) => {
      b.onclick = () => this._select(b.dataset.mk);
      b.onpointerenter = () => { const n = ov.querySelector('#mkn'); n.textContent = SLOTS[SLOT_INDEX[b.dataset.mk]].name; n.dataset.on = '1'; this._mkn = b; };
      b.onpointerleave = () => { ov.querySelector('#mkn').dataset.on = ''; this._mkn = null; };
    });
  }
  _frame() {
    const ov = this.ov, ms = this.ms; if (!ov || !ms || !ms.canvas || !ms.w) return;
    const rc = ms.canvas.getBoundingClientRect();
    ov.style.left = rc.left + 'px'; ov.style.top = rc.top + 'px'; ov.style.width = rc.width + 'px'; ov.style.height = rc.height + 'px';
    const cx = [1, 0, 0], cy = [0, 1, 0];
    void cx; void cy;
    for (const b of ov.querySelectorAll('.mk')) {
      const id = b.dataset.mk, m = MARK[id], pt = ms.charScreen(m[0], m[1], m[2]);
      if (!pt) { b.style.display = 'none'; continue; }
      b.style.display = ''; b.style.transform = `translate(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px)`;
      b.classList.toggle('sel', id === this.slot);
    }
    const n = ov.querySelector('#mkn');
    if (this._mkn) { const t = this._mkn.style.transform; n.style.transform = t; }
  }
}

// n-ter Eintrag der einfarbigen Stoffe (Zubehör-Farbe) als CLOTH-Index
import { SOLID_CLOTH } from '../shared/cosmetics.js';
const SOLID_IDX = (n) => SOLID_CLOTH[n];
void defaultOutfit;

// Anzeige im Spiel - bewusst sparsam wie in Bodycam-Spielen: kein Fadenkreuz-Geruest, Munition nur kurz.
const $ = (id) => document.getElementById(id);

export const CONTROLS = [
  ['W A S D', 'Gehen'], ['Umschalt', 'Sprinten'], ['Alt (halten)', 'Schleichen'], ['C', 'Ducken an/aus (im Sprint: Rutschen)'],
  ['Strg (halten)', 'Ducken halten'], ['X', 'Hinlegen / Kriechen'], ['Leertaste', 'Springen / Ueberklettern'], ['Q / E', 'Um die Ecke lehnen'],
  ['Linke Maus', 'Schiessen / Zustechen / Granate ziehen + werfen'], ['Rechte Maus', 'Zielen / schwerer Stich / Granate rollen'],
  ['R', 'Nachladen'], ['B', 'Feuermodus (AK)'], ['F', 'Taschenlampe'], ['G', 'Schnellwurf Granate'], ['V', 'Messer'],
  ['1 2 3 4', 'Glock / AK / Messer / Granate'], ['5 6 7 8', 'Verband / Schmerzmittel / Erste-Hilfe-Set / Adrenalin'], ['Tab (halten)', 'Hotbar zeigen'], ['Mausrad', 'Waffe wechseln'], ['N', 'Gegner zuruecksetzen'], ['H', 'Hilfe ein/aus'], ['ESC', 'Pause'],
];

export class Hud {
  constructor(game) {
    this.game = game;
    this.el = { hud: $('hud'), osd: $('osd'), time: $('osd-time'), date: $('osd-date'), ammo: $('ammo'), aw: $('ammo-weapon'), ac: $('ammo-count'),
      hint: $('hint'), course: $('course'), damage: $('damage'), fade: $('fade'), dot: $('dot'),
      hotbar: $('hotbar'), slots: $('hb-slots'), status: $('hb-status'), medhint: $('medhint'), feed: $('feed'), banner: $('banner'), mode: $('osd-mode') };
    this.feedItems = [];
    this.slotKey = '';
    this.hintUntil = 0;
    this.showHelp = false;
    this.lastSec = -1;
  }

  show(v) {
    this.el.hud.classList.toggle('hidden', !v);
    this.el.osd.classList.toggle('hidden', !v || !this.game.settings.get('cameraLook'));
    if (v) this.hintUntil = performance.now() / 1000 + 22;
  }

  toggleHelp() { this.showHelp = !this.showHelp; this.hintUntil = 0; }

  update(dt) {
    const g = this.game, p = g.player, w = g.weapons;
    const now = performance.now() / 1000;
    // Uhrzeit der "Aufnahme" (Spielzeit ab 23:41 Uhr)
    const sec = Math.floor(now);
    if (sec !== this.lastSec) {
      this.lastSec = sec;
      const t = new Date(Date.UTC(2026, 10, 28, 23, 41, 0) + (now - (g.startTime || now)) * 1000);
      const pad = (n) => String(n).padStart(2, '0');
      this.el.time.textContent = `${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}:${pad(t.getUTCSeconds())}`;
      this.el.date.textContent = `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
    }
    this.el.osd.classList.toggle('hidden', g.state !== 'play' || !g.settings.get('cameraLook'));
    this.el.dot.style.display = g.settings.get('dot') && !p.aiming ? 'block' : 'none';
    // Munition
    const cur = w.current;
    if (cur) {
      this.el.aw.textContent = cur.name;
      this.el.ac.textContent = cur.hud;
    }
    this.el.ammo.classList.toggle('show', now < w.hudUntil);
    this._hotbar(now);
    // Modus-Zeile in der Bodycam-Einblendung
    const st = g.director ? g.director.status : '';
    if (this.el.mode.textContent !== st) this.el.mode.textContent = st;
    // Meldungen (Treffer, Beute) laufen nach 2,5 s aus
    if (this.feedItems.length && now - this.feedItems[0].t > 2.6) { this.feedItems.shift().el.remove(); }
    // Hilfe
    const helpOn = this.showHelp || (now < this.hintUntil && g.settings.get('hints'));
    const txt = helpOn ? CONTROLS.map(([k, v]) => `${k.padEnd(14)} ${v}`).join('\n') : '';
    if (this.el.hint.textContent !== txt) this.el.hint.textContent = txt;
    // Parcours
    let c = '';
    if (p.courseState === 'run') c = `PARCOURS  ${p.courseT.toFixed(1)} s`;
    else if (p.courseState === 'done') c = `ZIEL  ${p.courseT.toFixed(2)} s${p.courseBest !== null ? `   BESTZEIT ${p.courseBest.toFixed(2)} s` : ''}`;
    if (this.el.course.textContent !== c) this.el.course.textContent = c;
    this.el.damage.style.opacity = Math.min(1, p.damageFlash * 0.7).toFixed(3);
  }

  _hotbar(now) {
    const g = this.game, w = g.weapons, m = g.medical;
    const show = now < w.hudUntil || g.input.down.has('Tab') || (m && m.bleeding && now < this.bleedHintUntil);
    this.el.hotbar.classList.toggle('show', !!show);
    if (!show) return;
    const items = w.list.map((it, i) => {
      const med = !!it.def;
      const name = it.def ? it.def.short : it.id === 'g17' ? 'GLOCK 17' : it.id === 'ak74m' ? 'AK-74M' : it.count !== undefined ? 'M67' : 'MESSER';
      const cnt = it.mag !== undefined ? `${it.mag}/${it.reserve}` : it.count !== undefined ? `x${it.count}` : '';
      const empty = it.count !== undefined && it.count <= 0;
      return { i, med, name, cnt, empty, on: i === w.index };
    });
    const key = JSON.stringify(items);
    if (key !== this.slotKey) {
      this.slotKey = key;
      this.el.slots.innerHTML = items.map((s) => `<div class="hb${s.on ? ' on' : ''}${s.empty ? ' empty' : ''}${s.med ? ' med' : ''}"><span class="k">${s.i + 1}</span><span class="n">${s.name}</span><span class="c">${s.cnt || '&nbsp;'}</span></div>`).join('');
    }
    let st = '';
    if (m) {
      const parts = [];
      if (m.bleeding) parts.push(`<span class="bleed">BLUTUNG ${'I'.repeat(m.wounds)}</span>`);
      if (m.painkillerT > 0) parts.push(`SCHMERZMITTEL ${Math.ceil(m.painkillerT)} s`);
      if (m.adrenalineT > 0) parts.push(`ADRENALIN ${Math.ceil(m.adrenalineT)} s`);
      if (m.healPool > 0) parts.push('HEILT');
      st = parts.join('  ·  ');
    }
    if (this.el.status.innerHTML !== st) this.el.status.innerHTML = st;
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

  medHint(text, secs = 3) {
    this.el.medhint.textContent = text;
    this.el.medhint.classList.add('show');
    clearTimeout(this.medT);
    this.medT = setTimeout(() => this.el.medhint.classList.remove('show'), secs * 1000);
  }

  fade(v) { this.el.fade.style.opacity = v ? '1' : '0'; }
}

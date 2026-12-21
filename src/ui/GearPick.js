import { GEAR, GEAR_THROW, GEAR_TAC, GEAR_OFFER } from '../shared/gear.js';
import { GEAR_SVG } from './GearIcons.js';

// Auswahl der Zusatz-Gegenstaende (Seite "Gegenstaende" in der Ausruestung, eingehaengt in Loadout.js).
// Zwei Plaetze: Wurf (Taste G) und Taktisch (eigene Taste). Frei ab einer Spielerstufe; was noch gesperrt ist, zeigt seine Stufe.
// Stil wie die Ausruestung: eckig, schwarz/weiss, Blau fuer das Gewaehlte, keine duenn umrandeten Kartenraster.

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SLOTS = {
  throw: { title: 'Wurf', key: 'G', ids: GEAR_THROW.filter((k) => GEAR_OFFER.includes(k)), empty: null },
  tac: { title: 'Taktisch', key: 'Z', ids: GEAR_TAC.filter((k) => GEAR_OFFER.includes(k)), empty: { id: 'none', name: 'Nichts', short: 'LEER', desc: 'Kein taktischer Gegenstand. Du trägst nichts zusätzlich.', level: 1 } },
};

// view: LoadoutView (hat root, p = Progress, menu, pause). Baut die ganze Seite neu auf.
export function mountGearPick(view) {
  const p = view.p, L = p.loadout;
  if (!view.gearSlot) view.gearSlot = 'throw';
  const cur = view.gearSlot;
  const slotBtn = (k) => {
    const S = SLOTS[k], id = L.gear[k], d = id === 'none' ? SLOTS.tac.empty : GEAR[id];
    return `<button class="gp-slot${k === cur ? ' open' : ''}" data-gslot="${k}">
      <span class="t"><span>${S.title.toUpperCase()}</span><b>TASTE ${S.key}</b></span>
      <span class="r"><span class="ic">${GEAR_SVG[id] || ''}</span><span><span class="n">${esc(d.name)}</span><span class="s">${id === 'none' ? 'Leer' : `${d.count} Stück je Leben`}</span></span></span></button>`;
  };
  const item = (id, k) => {
    const d = id === 'none' ? SLOTS.tac.empty : GEAR[id];
    const lock = id !== 'none' && !p.isGearUnlocked(id), sel = L.gear[k] === id;
    return `<button class="gp-it${sel ? ' sel' : ''}${lock ? ' lock' : ''}" data-git="${id}" ${lock ? 'aria-disabled="true"' : ''}>
      <span class="ic">${GEAR_SVG[id] || ''}</span><span class="n">${esc(d.name)}</span>
      <span class="m">${lock ? `FREI AB STUFE ${d.level}` : id === 'none' ? 'KEINE' : `${d.count} STÜCK${d.level > 1 ? ` · STUFE ${d.level}` : ''}`}</span>
      <span class="d">${esc(d.desc)}</span></button>`;
  };
  const S = SLOTS[cur];
  const ids = (S.empty ? [S.empty.id] : []).concat(S.ids);
  view.root.innerHTML = `
    <div class="g3${view.pause ? ' flat' : ''} gp3 still">
      <div class="g-left"><h2>Ausrüstung</h2>
        <div class="gear-tabs" role="tablist">
          <button role="tab" data-slot="primary" aria-selected="false">Hauptwaffe</button>
          <button role="tab" data-slot="secondary" aria-selected="false">Zweitwaffe</button>
          <button role="tab" data-slot="gear" aria-selected="true">Gegenstände</button>
        </div>
        <div class="gp-slots" style="grid-template-columns:1fr">${slotBtn('throw')}${slotBtn('tac')}</div>
        <p class="gp-note">Beides wählst du vor der Runde. Im Spiel steht die Leiste rechts über der Munition. ${view.pause ? 'Gilt ab deinem nächsten Leben.' : ''}</p></div>
      <div class="g-mid"></div>
      <div class="g-right gp-right">
        <div class="gp-head"><h4>${S.title}</h4><span>Taste ${S.key}${cur === 'tac' ? ' (bei QWERTZ: Y)' : ''}</span></div>
        <div class="gp-list" style="grid-template-columns:1fr 1fr">${ids.map((id) => item(id, cur)).join('')}</div>
      </div>
    </div>`;
  const r = view.root;
  r.querySelectorAll('[data-slot]').forEach((b) => { b.onclick = () => { view.slot = b.dataset.slot; view.sel = p.loadout[view.slot]; view.render(`[data-slot="${view.slot}"]`); }; });
  r.querySelectorAll('[data-gslot]').forEach((b) => { b.onclick = () => { view.gearSlot = b.dataset.gslot; mountGearPick(view); const el = r.querySelector(`[data-gslot="${view.gearSlot}"]`); if (el) el.focus(); }; });
  r.querySelectorAll('[data-git]').forEach((b) => {
    b.onclick = () => {
      if (b.classList.contains('lock')) return;
      if (p.setGear(cur, b.dataset.git)) { view._after(); mountGearPick(view); const el = r.querySelector(`[data-git="${b.dataset.git}"]`); if (el) el.focus(); }
    };
  });
}

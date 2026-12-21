// Waffen- und Rangbilder für die Oberfläche. Echte Bilder kommen aus public/assets/ui/...;
// fehlt eine Datei, springt eine saubere Umriss-Grafik (SVG) ein, damit nie ein kaputtes Bild zu sehen ist.
import WD from '../data/weapons.json' with { type: 'json' };

const BASE = (() => { try { return new URL('assets/ui/', document.baseURI).href; } catch (e) { return 'assets/ui/'; } })();
const missing = new Set();           // Bilder, die es nicht gibt (nur einmal anfragen)

// Umrisse, Lauf nach links, Zeichenfläche 120 x 44
const SIL = {
  pistol: '<rect x="14" y="10" width="70" height="11" rx="1.5"/><path d="M20 21H82V26H64L68 40H53L50 26H38L35 31H20Z"/><rect x="10" y="12" width="5" height="3"/>',
  deagle: '<rect x="8" y="9" width="78" height="14" rx="1.5"/><path d="M18 23H84V28H65L70 41H53L50 28H38L35 33H18Z"/><rect x="4" y="12" width="5" height="3"/>',
  ar: '<rect x="2" y="17" width="36" height="3"/><rect x="6" y="13" width="3" height="4"/><rect x="30" y="14" width="30" height="9"/><rect x="58" y="12" width="32" height="11"/><rect x="58" y="9.5" width="26" height="2.5"/><path d="M90 13L116 17V29H102L90 23Z"/><path d="M75 23H83L87 38H78Z"/><path d="M59 23H69L72 41H63Z"/>',
  smg: '<rect x="8" y="18" width="26" height="3"/><rect x="30" y="14" width="50" height="10"/><rect x="30" y="11.5" width="30" height="2.5"/><path d="M80 15L112 17V25H98L80 22Z"/><path d="M68 24H76L79 38H71Z"/><rect x="48" y="24" width="8" height="19"/>',
  shotgun: '<rect x="2" y="16" width="70" height="4"/><rect x="2" y="21" width="62" height="3.5"/><rect x="38" y="24" width="20" height="5" rx="1"/><rect x="64" y="12" width="30" height="12"/><path d="M94 13L118 18V31H104L94 25Z"/><path d="M80 24H88L91 38H82Z"/>',
  sniper: '<rect x="2" y="19" width="62" height="3"/><rect x="40" y="7" width="38" height="6" rx="2"/><rect x="46" y="13" width="3" height="6"/><rect x="68" y="13" width="3" height="6"/><rect x="62" y="15" width="30" height="10"/><path d="M92 16L118 20V32H104L92 27Z"/><path d="M78 25H85L88 38H80Z"/><rect x="76" y="11" width="7" height="3"/><path d="M60 25H69V32H60Z"/>',
  lmg: '<rect x="2" y="17" width="44" height="3"/><rect x="38" y="14" width="26" height="9"/><rect x="62" y="12" width="30" height="11"/><path d="M92 13L116 17V29H102L92 23Z"/><path d="M78 23H86L89 38H80Z"/><rect x="64" y="23" width="20" height="14" rx="2"/><path d="M20 20L12 38M24 20L30 38" stroke="currentColor" stroke-width="2" fill="none"/>',
  knife: '<path d="M3 24L62 13L64 27L8 28Z"/><rect x="64" y="14" width="6" height="14"/><rect x="70" y="16" width="38" height="10" rx="4"/>',
  grenade: '<ellipse cx="60" cy="26" rx="17" ry="14"/><rect x="55" y="8" width="10" height="6"/><path d="M62 9H82L86 14H66Z"/><circle cx="90" cy="17" r="4" fill="none" stroke="currentColor" stroke-width="2"/>',
  fall: '<path d="M60 4L88 38H32Z"/>',
};
export const silhouetteKey = (id) => {
  if (id === 'deagle') return 'deagle';
  if (id === 'knife') return 'knife';
  if (id === 'm67') return 'grenade';
  if (id === 'fall') return 'fall';
  const c = WD[id] && WD[id].cls;
  return SIL[c] ? c : 'ar';
};
export function weaponSvg(id, cls = '') {
  return `<svg class="${cls}" viewBox="0 0 120 44" fill="currentColor" aria-hidden="true">${SIL[silhouetteKey(id)]}</svg>`;
}
// Waffenbild: PNG, bei Fehler der Umriss
export function weaponImg(id, cls = '') {
  if (missing.has('weapons/' + id)) return weaponSvg(id, cls);
  return `<img class="${cls}" data-wid="${id}" src="${BASE}weapons/${id}.png" alt="" draggable="false">`;
}
// Rang-Abzeichen: eigene Zeichnung. Stufe 1-5 = 1 bis 5 Winkel, 6-9 = Stern + 1 bis 4 Winkel, 10 = ungeschwärzt (gelbe Platte).
export function rankSvg(tier) {
  const t = Math.max(1, Math.min(10, tier | 0));
  const col = t <= 2 ? '#98a095' : t <= 5 ? '#c2b996' : '#e0c552';
  const star = t >= 6;
  const n = t <= 5 ? t : t === 10 ? 4 : t - 5;
  let g = '';
  for (let i = 0; i < n; i++) { const y = 56 - i * 8.5; g += `<path d="M14 ${y}L32 ${y - 10}L50 ${y}" fill="none" stroke="${t === 10 ? '#14120a' : col}" stroke-width="4.6" stroke-linejoin="miter"/>`; }
  if (star) g += `<path d="M32 4.5l3.4 7 7.6 1.1-5.5 5.4 1.3 7.6L32 22l-6.8 3.6 1.3-7.6-5.5-5.4 7.6-1.1z" fill="${t === 10 ? '#14120a' : col}" transform="translate(0 1)"/>`;
  const plate = t === 10 ? '#e8cb4a' : '#141816';
  return `<svg viewBox="0 0 64 72" aria-hidden="true"><path d="M6 3H58V45L32 69L6 45Z" fill="${plate}" stroke="${t === 10 ? '#e8cb4a' : col}" stroke-width="2.6" stroke-linejoin="round"/>${g}</svg>`;
}
export function rankBadge(tier, { size = 56, off = false, label = false } = {}) {
  const t = Math.max(1, Math.min(10, tier | 0));
  return `<span class="badge${off ? ' off' : ''}" style="--s:${size}px" role="img" aria-label="Rang ${t}">${rankSvg(t)}${label ? `<span class="t">${t}</span>` : ''}</span>`;
}

// Serien-Symbole (Aufklärer, Versorgung, Luftschlag) als saubere Umrisse
export const STREAK_SVG = {
  uav: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="square" aria-hidden="true"><circle cx="16" cy="16" r="3"/><path d="M9.5 9.5a9 9 0 0 0 0 13M22.5 9.5a9 9 0 0 1 0 13M5.5 5.5a15 15 0 0 0 0 21M26.5 5.5a15 15 0 0 1 0 21"/></svg>',
  supply: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="miter" aria-hidden="true"><path d="M3 12C3 6 9 3 16 3s13 3 13 9z"/><path d="M3 12L13 22M29 12L19 22M16 12V22"/><rect x="11" y="22" width="10" height="8"/></svg>',
  strike: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="square" aria-hidden="true"><path d="M20 3L26 9L12 23L6 17Z"/><path d="M6 17L3 20M12 23L9 26"/><circle cx="23" cy="25" r="5"/><path d="M23 17v4M23 29v4M15 25h4M27 25h4" /></svg>',
};

// Fehlende Bilder abfangen (Fehler-Ereignisse blubbern nicht, darum Erfassungsphase)
if (typeof document !== 'undefined') {
  document.addEventListener('error', (e) => {
    const el = e.target;
    if (!el || el.tagName !== 'IMG') return;
    if (el.dataset.wid) {
      missing.add('weapons/' + el.dataset.wid);
      const tmp = document.createElement('span');
      tmp.innerHTML = weaponSvg(el.dataset.wid, el.className);
      el.replaceWith(tmp.firstChild);
    }
  }, true);
}

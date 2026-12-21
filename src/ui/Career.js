// Laufbahn: Rang, Level, Statistik, Tagesaufträge, was als Nächstes frei wird.
import { RANKS, rankOf, orderText, weaponName, MAX_LEVEL } from '../core/Progress.js';
import { rankBadge, weaponImg } from './icons.js';
import { fmt } from './Loadout.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export function fmtTime(sec) {
  const m = Math.floor(sec / 60), h = Math.floor(m / 60);
  return h ? `${h}:${String(m % 60).padStart(2, '0')} h` : `${m} min`;
}

export function renderCareer(root, game) {
  const p = game.progress;
  p.checkDay();
  const lv = p.level, rk = p.rank, S = p.stats;
  const max = lv >= MAX_LEVEL;
  const pct = max ? 100 : Math.round(p.xpInLevel / Math.max(1, p.xpForLevel) * 100);
  const next = rk.tier < 10 ? RANKS[rk.tier] : null;
  const name = (localStorage.getItem('unredacted.name') || 'Spieler');
  const stat = (v, l) => `<div class="sg"><b>${v}</b><span>${l}</span></div>`;
  const orders = p.orders.map((o) => `<div class="order${o.done ? ' done' : ''}">
      <div class="t"><span>${esc(orderText(o))}</span><span>${o.have} / ${o.goal}</span></div>
      <div class="xpbar"><i style="width:${Math.round(o.have / o.goal * 100)}%"></i></div>
      <div class="rw">${o.done ? 'Erledigt' : 'Belohnung'}: +${fmt(o.xp)} XP</div></div>`).join('');
  const nxt = p.nextUnlocks(4).map((u) => `<li>
      <span class="im">${u.kind === 'weapon' ? weaponImg(u.id) : rankBadge(rankOf(u.at).tier, { size: 34 })}</span>
      <span><b>${esc(u.label)}</b><br><span class="lockbar">Stufe ${u.at}</span></span></li>`).join('');
  const ladder = RANKS.map((n, i) => `<div class="rk1${rk.tier === i + 1 ? ' cur' : ''}${rk.tier < i + 1 ? ' lock' : ''}">${rankBadge(i + 1, { size: 46, off: rk.tier < i + 1 })}<span>${n}</span><span style="font:11px var(--mono);color:var(--mute)">ab ${i * 6 + 1}</span></div>`).join('');
  root.innerHTML = `
    <div class="c-top">
      ${rankBadge(rk.tier, { size: 112 })}
      <div><div class="nm">${esc(name)}</div><h2>${esc(rk.name)}</h2>
        <div class="xpbar"><i style="width:${pct}%"></i></div>
        <div class="lv"><span>Stufe ${lv}${max ? ' · höchste Stufe' : ''}</span><span>${max ? '' : `${fmt(p.xpInLevel)} / ${fmt(p.xpForLevel)} XP`}</span></div></div>
      <div class="c-nextrank">${next ? `Nächster Rang<br><b style="color:var(--ink);font-size:14px">${next}</b><br>ab Stufe ${rk.to + 1}` : 'Alles ungeschwärzt'}</div>
    </div>
    <div class="c-grid">
      <div><h3>Statistik</h3>
        <div class="sgrid">
          ${stat(fmt(S.kills), 'Abschüsse')}${stat(fmt(S.deaths), 'Tode')}${stat(p.kd.toFixed(2), 'Abschüsse je Tod')}${stat(fmt(S.head), 'Kopftreffer')}
          ${stat(fmt(S.bestStreak), 'Beste Serie')}${stat(fmtTime(S.time), 'Spielzeit')}${stat(fmt(S.wins), 'Siege')}${stat(fmt(S.matches), 'Spiele')}
        </div></div>
      <div><h3>Tagesaufträge</h3>${orders}<div class="note">Neue Aufträge gibt es jeden Tag um Mitternacht.</div></div>
    </div>
    <h3>Als Nächstes frei</h3>
    ${nxt ? `<ul class="nxl">${nxt}</ul>` : '<p class="note">Du hast alles freigeschaltet.</p>'}
    <h3>Ränge</h3><div class="ranks">${ladder}</div>`;
}

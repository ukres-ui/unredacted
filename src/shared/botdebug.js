// Entwickler-Ansicht fuer die Bots: nur offline im Browser, nur mit ?botdebug=1 in der Adresse (wird von bots.js nachgeladen).
// Zeichnet eine Draufsicht ueber das Spiel: Waende, Bots (Farbe = Team, Text = Zustand/Charakter/Rolle, Balken = Verdacht),
// Geraeuschpunkte (Ring = Hoerweite im Freien, faellt nach 2 s weg), was der Bot gehoert zu haben glaubt (Kreuz + Linie), Funkmeldungen (gestrichelt).
// Hoehe wird nur als Zahl gezeigt (y) und ueber die Helligkeit der Punkte.

const COL = { A: '#4aa3ff', B: '#ff6a5a', null: '#cfd8dc' };
const MODE_COL = { combat: '#ff3b30', startle: '#ffd60a', listen: '#ffd60a', check: '#ff9f0a', rush: '#ff453a', search: '#bf5af2', hold: '#64d2ff', peekhold: '#64d2ff', retreat: '#30d158', patrol: '#9aa0a6' };

export function attachBotDebug(bots) {
  if (typeof document === 'undefined' || bots._dbgAttached) return;
  bots._dbgAttached = true;
  bots.dbgOn = true;
  const R = bots.room, M = R.M;
  const W = M.MAP_SIZE.w, D = M.MAP_SIZE.d, PX = 560, S = PX / (W + 4), H = Math.round((D + 4) * S);
  const cv = document.createElement('canvas');
  cv.width = PX; cv.height = H;
  cv.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99999;pointer-events:none;background:rgba(0,0,0,.62);border:1px solid #555;border-radius:4px';
  const info = document.createElement('div');
  info.style.cssText = 'position:fixed;left:8px;top:8px;z-index:99999;pointer-events:none;color:#cfe;font:12px/1.35 monospace;background:rgba(0,0,0,.55);padding:6px 8px;border-radius:4px;white-space:pre';
  document.body.appendChild(cv); document.body.appendChild(info);
  const g = cv.getContext('2d');
  const X = (x) => (x + W / 2 + 2) * S, Y = (z) => (z + D / 2 + 2) * S;
  const walls = M.BOX_LIST.filter((b) => (b.kind === 'wall' || b.kind === 'prop' || b.kind === 'ghost') && b.max[1] - b.min[1] > 0.5 && b.min[1] < 1.5);
  const upper = M.BOX_LIST.filter((b) => b.kind === 'wall' && b.min[1] >= 1.5 && b.min[1] < 5);

  const draw = () => {
    const snap = bots.snapshot();
    g.clearRect(0, 0, PX, H);
    g.fillStyle = '#6b7075';
    for (const b of walls) g.fillRect(X(b.min[0]), Y(b.min[2]), Math.max(1, (b.max[0] - b.min[0]) * S), Math.max(1, (b.max[2] - b.min[2]) * S));
    g.fillStyle = 'rgba(120,140,160,.35)';
    for (const b of upper) g.fillRect(X(b.min[0]), Y(b.min[2]), Math.max(1, (b.max[0] - b.min[0]) * S), Math.max(1, (b.max[2] - b.min[2]) * S));
    // Geraeusche
    for (const n of snap.noises) {
      const age = snap.t - n.t;
      if (age > 2) continue;
      g.strokeStyle = `rgba(255,214,10,${0.8 * (1 - age / 2)})`;
      g.lineWidth = 1;
      g.beginPath(); g.arc(X(n.p[0]), Y(n.p[2]), Math.max(2, n.r * S * Math.min(1, age * 3 + 0.2)), 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#ffd60a'; g.fillRect(X(n.p[0]) - 2, Y(n.p[2]) - 2, 4, 4);
      g.fillStyle = '#ffd60a'; g.font = '9px monospace'; g.fillText(n.kind, X(n.p[0]) + 4, Y(n.p[2]) - 3);
    }
    for (const c of snap.calls) {
      if (snap.t - c.t > 2.5) continue;
      g.setLineDash([3, 3]); g.strokeStyle = '#30d158'; g.beginPath(); g.moveTo(X(c.from[0]), Y(c.from[2])); g.lineTo(X(c.p[0]), Y(c.p[2])); g.stroke(); g.setLineDash([]);
    }
    for (const e of R.ents.values()) if (!e.bot && e.alive) { g.fillStyle = '#fff'; g.beginPath(); g.arc(X(e.pos[0]), Y(e.pos[2]), 4, 0, Math.PI * 2); g.fill(); }
    // Bots
    const lines = [`Karte ${snap.map}  Modus ${snap.mode}  Phase ${snap.phase}  t ${snap.t.toFixed(0)} s`, `Geraeusche ${snap.stat.noises}  gehoert ${snap.stat.heard}  erschrocken ${snap.stat.startle}  Meldungen ${snap.stat.calls}  Suchen ${snap.stat.searches}  Umgehen ${snap.stat.flank}  Rueckzug ${snap.stat.retreat}  Entklemmt ${snap.stat.unstick}`];
    for (const b of snap.bots) {
      if (!b.alive) continue;
      const x = X(b.p[0]), y = Y(b.p[2]);
      if (b.path.length) { g.strokeStyle = 'rgba(255,255,255,.25)'; g.beginPath(); g.moveTo(x, y); for (const q of b.path) g.lineTo(X(q[0]), Y(q[2])); g.stroke(); }
      if (b.snd && b.snd.age < 6) {
        g.strokeStyle = MODE_COL[b.mode] || '#fff'; g.globalAlpha = Math.max(0.2, 1 - b.snd.age / 6);
        g.beginPath(); g.moveTo(x, y); g.lineTo(X(b.snd.p[0]), Y(b.snd.p[2])); g.stroke();
        g.beginPath(); g.moveTo(X(b.snd.p[0]) - 4, Y(b.snd.p[2]) - 4); g.lineTo(X(b.snd.p[0]) + 4, Y(b.snd.p[2]) + 4); g.moveTo(X(b.snd.p[0]) + 4, Y(b.snd.p[2]) - 4); g.lineTo(X(b.snd.p[0]) - 4, Y(b.snd.p[2]) + 4); g.stroke();
        g.globalAlpha = 1;
      }
      g.fillStyle = COL[b.team] || COL.null;
      g.beginPath(); g.arc(x, y, 4.5, 0, Math.PI * 2); g.fill();
      g.strokeStyle = MODE_COL[b.mode] || '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 6.5, 0, Math.PI * 2); g.stroke(); g.lineWidth = 1;
      g.strokeStyle = '#fff'; g.beginPath(); g.moveTo(x, y); g.lineTo(x - Math.sin(b.yaw) * 11, y - Math.cos(b.yaw) * 11); g.stroke();
      g.fillStyle = '#000'; g.fillRect(x - 8, y + 9, 16, 3); g.fillStyle = '#ff9f0a'; g.fillRect(x - 8, y + 9, 16 * b.sus, 3);
      g.fillStyle = '#e8eaed'; g.font = '9px monospace'; g.fillText(`${b.id} ${b.mode}${b.role ? ' ' + b.role : ''} y${b.p[1].toFixed(1)}${b.fall ? ' FALL' : ''}`, x + 9, y + 3);
      lines.push(`${String(b.id).padStart(2)} ${b.team || '-'} ${b.mode.padEnd(8)} ${b.ch.padEnd(10)} Verdacht ${b.sus.toFixed(2)} ${b.snd ? 'hoerte ' + b.snd.kind + ' vor ' + b.snd.age.toFixed(1) + ' s' : ''}`);
    }
    info.textContent = lines.join('\n');
  };
  setInterval(draw, 100);
}

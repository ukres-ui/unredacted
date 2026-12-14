import * as THREE from 'three';

// Spielleiter: zwei Modi (UE: GameMode-Unterklassen bzw. ein "Director" wie in Left 4 Dead).
// - Wellen-Einsatz: Gegner kommen in Wellen aus Hallentueren und vom Hofrand, jede Welle groesser und treffsicherer.
//   Punkte, Bestwert, Pausen zum Auffuellen an der Munitionskiste.
// - Freies Training: es sind immer einige Gegner unterwegs; Gefallene werden nach kurzer Zeit irgendwo ausser Sicht ersetzt.

const SPAWNS = [
  [-40, 10], [-40, -30], [-38, 38], [-18, -26.5], [0, -47], [17, -47], [-17, -47], [40, -20], [58, 6], [46, 40], [30, -50], [-30, -50],
];
const KEY = 'unredacted.best.v1';

export class Director {
  constructor(game) {
    this.game = game;
    this.mode = 'training';
    this.reset();
    try { this.best = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { this.best = {}; }
  }

  reset() {
    this.score = 0; this.wave = 0; this.kills = 0; this.state = 'idle'; this.t = 0;
    this.toSpawn = 0; this.spawnT = 0; this.respawnT = 6; this.streak = []; this.lastKillT = -10;
  }

  // Modus starten (Menue)
  begin(mode) {
    this.mode = mode;
    this.restart();
  }

  restart() {
    const g = this.game;
    this.reset();
    g.enemies.deactivateAll();
    g.loot?.clear();
    if (this.mode === 'waves') {
      this.state = 'break';
      this.t = 8;
      this.banner('WELLEN-EINSATZ', 'Erste Welle in 8 Sekunden · Munitionskiste am Start');
    } else {
      this.state = 'training';
      g.level.enemySpots.forEach((spot, i) => g.enemies.list[i].reset());
      this.banner('FREIES TRAINING', 'Gegner kommen nach, wenn welche fallen');
    }
  }

  get alive() { return this.game.enemies.alive.length; }

  // Spawnpunkt weit weg und ausserhalb der Sicht des Spielers
  _spawnPoint() {
    const g = this.game, p = g.player;
    const eye = p.eye.clone();
    const cands = SPAWNS.map(([x, z]) => new THREE.Vector3(x, 0, z))
      .filter((v) => v.distanceTo(p.feet) > 20)
      .map((v) => ({ v, seen: g.physics.lineOfSight(eye, v.clone().setY(1.5)), d: v.distanceTo(p.feet) }));
    const hidden = cands.filter((c) => !c.seen);
    const pool = hidden.length ? hidden : cands;
    if (!pool.length) return null;
    pool.sort((a, b) => a.d - b.d);
    const pick = pool[Math.floor(Math.random() * Math.min(4, pool.length))];
    return g.nav.closest(pick.v) || pick.v;
  }

  update(dt) {
    const g = this.game;
    if (g.player.dead) return;
    if (this.state === 'training') {
      if (this.alive < 6) {
        this.respawnT -= dt;
        if (this.respawnT <= 0) {
          const p = this._spawnPoint();
          if (p) g.enemies.spawn(p, { hunt: Math.random() < 0.35, skill: 1 });
          this.respawnT = 7 + Math.random() * 7;
        }
      }
    } else if (this.state === 'break') {
      const before = Math.ceil(this.t);
      this.t -= dt;
      if (Math.ceil(this.t) !== before && this.t > 0 && this.t <= 3) g.audio.play('cam_beep', { volume: 0.35, reverb: 0 });
      if (this.t <= 0) {
        this.wave++;
        this.toSpawn = 3 + this.wave * 2;
        this.cap = Math.min(4 + this.wave, 10);
        this.state = 'fight';
        this.spawnT = 0;
        g.audio.play('cam_beep', { volume: 0.6, reverb: 0 });
        this.banner(`WELLE ${this.wave}`, `${this.toSpawn} Gegner`);
      }
    } else if (this.state === 'fight') {
      this.spawnT -= dt;
      if (this.toSpawn > 0 && this.alive < this.cap && this.spawnT <= 0) {
        const p = this._spawnPoint();
        if (p && g.enemies.spawn(p, { hunt: true, skill: 0.85 + this.wave * 0.07 })) this.toSpawn--;
        this.spawnT = 1.1 + Math.random() * 1.2;
      }
      if (this.toSpawn === 0 && this.alive === 0) {
        const bonus = 250 * this.wave;
        this.score += bonus;
        this.state = 'break';
        this.t = 15;
        this.banner(`WELLE ${this.wave} GESCHAFFT`, `+${bonus} Punkte · nächste Welle in 15 s`);
        this._saveBest();
      }
    }
  }

  onKill(enemy, part, weapon) {
    const g = this.game;
    const now = performance.now() / 1000;
    this.kills++;
    let pts = 100, label = '';
    if (part === 'head') { pts += 50; label = 'KOPFTREFFER'; g.audio.play('knife_metal', { volume: 0.25, rate: 1.6, reverb: 0 }); }
    if (weapon === 'knife') { pts += 100; label = 'MESSER'; }
    if (weapon === 'grenade') { pts += 50; label = 'GRANATE'; }
    // mehrere Treffer kurz hintereinander
    if (now - this.lastKillT < 3.5) { this.chain = (this.chain || 1) + 1; pts += 50 * (this.chain - 1); label = this.chain === 2 ? 'DOPPELT' : this.chain === 3 ? 'DREIFACH' : `${this.chain}x SERIE`; }
    else this.chain = 1;
    this.lastKillT = now;
    if (this.mode === 'waves') this.score += pts;
    g.hud.feed(`+${pts}${label ? '  ' + label : ''}`);
    if (this.mode === 'training') this.score += pts;
  }

  onPlayerDeath() {
    this._saveBest();
    if (this.mode === 'waves') this.banner('EINSATZ BEENDET', `Welle ${this.wave} · ${this.score} Punkte · Bestwert ${this.best.waves || 0}`);
  }

  _saveBest() {
    const k = this.mode;
    if ((this.best[k] || 0) < this.score) {
      this.best[k] = this.score;
      try { localStorage.setItem(KEY, JSON.stringify(this.best)); } catch (e) { /* egal */ }
    }
  }

  banner(title, sub) { this.game.hud.banner(title, sub); }

  // Zeile fuer die Bodycam-Einblendung
  get status() {
    if (this.mode === 'waves') {
      if (this.state === 'break') return `WELLE ${this.wave + 1} IN ${Math.max(0, Math.ceil(this.t))} S · ${this.score} PKT`;
      return `WELLE ${this.wave} · NOCH ${this.toSpawn + this.alive} · ${this.score} PKT`;
    }
    return `TRAINING · ${this.kills} AUSGESCHALTET`;
  }
}

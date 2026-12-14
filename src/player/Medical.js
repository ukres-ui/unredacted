import * as THREE from 'three';

// Verletzungen und Medizin des Spielers (UE: eigene Komponente, z. B. UHealthComponent mit Gameplay Effects).
// - Treffer koennen bluten (Wunden). Jede Wunde kostet laufend Leben, bis ein Verband oder das Erste-Hilfe-Set sie stoppt.
// - Schmerz entsteht bei Treffern: zitternde Haende (Waffe wackelt), leichtes Schwanken. Schmerzmittel unterdruecken das.
// - Erste-Hilfe-Set: stoppt alle Blutungen und heilt langsam ueber einige Sekunden.
// - Adrenalin: sofort etwas Leben, unbegrenzte Ausdauer fuer 25 s, Herzschlag, Schmerz gedaempft.
// Leben erholt sich von selbst nur noch langsam und nur bis 40.

export const MEDS = {
  bandage:   { name: 'Verband', short: 'VERBAND', count: 3, time: 3.4 },
  painkiller:{ name: 'Schmerzmittel', short: 'TABLETTEN', count: 2, time: 2.6 },
  ifak:      { name: 'Erste-Hilfe-Set', short: 'IFAK', count: 1, time: 6.2 },
  adrenaline:{ name: 'Adrenalin', short: 'ADRENALIN', count: 1, time: 1.5 },
};

export class Medical {
  constructor(game) {
    this.game = game;
    this.reset();
  }

  reset() {
    this.wounds = 0;           // Anzahl Blutungen
    this.pain = 0;             // 0..1
    this.painkillerT = 0;      // Sekunden Wirkung
    this.adrenalineT = 0;
    this.healPool = 0;         // Leben, das noch langsam dazukommt
    this.beatT = 0;
    this.dripT = 0;
  }

  get bleeding() { return this.wounds > 0; }
  get painSuppressed() { return this.painkillerT > 0 || this.adrenalineT > 0; }
  // wie stark die Haende zittern (fuer Waffe und Kamera)
  get tremor() { return this.painSuppressed ? this.pain * 0.15 : this.pain; }

  onDamage(amount, kind = 'bullet') {
    if (kind === 'bullet' && Math.random() < 0.55) this.wounds = Math.min(3, this.wounds + 1);
    if (kind === 'blast' && amount > 20) this.wounds = Math.min(3, this.wounds + 1);
    this.pain = Math.min(1, this.pain + amount / 55);
  }

  // Wirkung am Ende der Anwendung
  apply(type) {
    const p = this.game.player;
    const a = this.game.audio;
    if (type === 'bandage') { this.wounds = Math.max(0, this.wounds - 2); if (this.wounds === 0) this.pain *= 0.85; }
    if (type === 'painkiller') { this.painkillerT = 75; }
    if (type === 'ifak') { this.wounds = 0; this.healPool += 55; this.pain *= 0.6; }
    if (type === 'adrenaline') {
      this.adrenalineT = 25;
      p.health = Math.min(100, p.health + 15);
      p.stamina = 100; p.exhausted = false;
      a.play('breath', { volume: 0.7, reverb: 0 });
    }
  }

  update(dt) {
    const g = this.game, p = g.player;
    if (p.dead) return;
    // Blutung
    if (this.wounds > 0) {
      p.health -= this.wounds * 0.75 * dt;
      this.dripT -= dt;
      if (this.dripT <= 0) { this.dripT = 1.8 / this.wounds; p.damageFlash = Math.min(1, p.damageFlash + 0.06); }
      if (p.health <= 0) { p.health = 0; p.die(); return; }
    }
    // langsame Heilung aus dem Erste-Hilfe-Set
    if (this.healPool > 0) {
      const h = Math.min(this.healPool, 7 * dt);
      this.healPool -= h;
      p.health = Math.min(100, p.health + h);
    }
    // Schmerz klingt ab
    this.pain = Math.max(0, this.pain - dt * (this.painSuppressed ? 0.05 : 0.02));
    this.painkillerT = Math.max(0, this.painkillerT - dt);
    // Adrenalin: Ausdauer bleibt voll
    if (this.adrenalineT > 0) {
      this.adrenalineT -= dt;
      p.stamina = Math.max(p.stamina, 100);
      p.exhausted = false;
    }
    // Herzschlag bei wenig Leben oder Adrenalin
    const low = p.health < 30;
    if (low || this.adrenalineT > 0) {
      this.beatT -= dt;
      if (this.beatT <= 0) {
        const bpm = this.adrenalineT > 0 ? 140 : 95 + (30 - p.health) * 1.5;
        this.beatT = 60 / bpm;
        g.audio.play('heartbeat', { volume: this.adrenalineT > 0 ? 0.55 : 0.45 + (30 - p.health) / 60, reverb: 0, delay: false });
      }
    }
    // Bild: Adrenalin = leicht pulsierender Rand
    const u = g.engine.bodycam.u;
    if (this.adrenalineT > 0) u.uDamage.value = Math.max(u.uDamage.value, 0.12 + 0.08 * Math.sin(performance.now() / 1000 * 14.6));
  }
}

// kleine Hilfsfunktion fuer die Heil-Animationen: Schluesselbilder mit weichen Uebergaengen
export function keyframes(t, keys) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const [t0, a] = keys[i - 1], [t1, b] = keys[i];
      const k = (t - t0) / Math.max(1e-6, t1 - t0);
      const e = k * k * (3 - 2 * k);
      return a.map((v, j) => v + (b[j] - v) * e);
    }
  }
  return keys[keys.length - 1][1];
}

export const _v = new THREE.Vector3();

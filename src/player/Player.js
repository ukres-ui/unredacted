import * as THREE from 'three';
import M from '../data/movement.json' with { type: 'json' };
import { G, groups } from '../core/Physics.js';
import { Mover } from './Mover.js';

// Spielerfigur: Bewegung, Haltungen, Rutschen, Ueberklettern, Lehnen, Kopfwippen, Ausdauer, Schritte, Gesundheit.
// (UE: ACharacter + CharacterMovementComponent; Werte in src/data/movement.json, in UE mal 100 fuer cm.)

const UP = new THREE.Vector3(0, 1, 0);
const DEG = Math.PI / 180;
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');

const STANCE = {
  stand: { height: M.standHeight, radius: M.radius, eye: M.standHeight - M.eyeOffset },
  crouch: { height: M.crouchHeight, radius: M.radius, eye: M.crouchHeight - 0.1 },
  slide: { height: M.slideHeight, radius: M.radius, eye: M.slideEye },
  prone: { height: M.proneHeight, radius: 0.26, eye: 0.36 },
};

// gedaempfte Feder (kritisch gedaempft bei zeta = 1)
class Spring {
  constructor(k = 120, zeta = 0.75) { this.x = 0; this.v = 0; this.k = k; this.c = 2 * zeta * Math.sqrt(k); }
  update(dt, target = 0) {
    if (dt > 0.02) { const n = Math.ceil(dt / 0.016); for (let i = 0; i < n; i++) this.update(dt / n, target); return this.x; }
    const a = -this.k * (this.x - target) - this.c * this.v;
    this.v += a * dt; this.x += this.v * dt;
    return this.x;
  }
}

export class Player {
  constructor(game) {
    this.game = game;
    this.camera = game.engine.camera;
    this.physics = game.physics;
    this.input = game.input;
    this.audio = game.audio;

    this.feet = new THREE.Vector3();
    this.prevFeet = new THREE.Vector3();
    this.renderFeet = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0;
    this.stance = 'stand';
    this.shape = 'stand';
    this.sprinting = false;
    this.sneaking = false;
    this.sliding = null;
    this.mantle = null;
    this.grounded = true;
    this.airTime = 0;
    this.fallStartY = 0;
    this.minVy = 0;
    this.stamina = M.stamina;
    this.staminaDelay = 0;
    this.exhausted = false;
    this.eyeH = STANCE.stand.eye;
    this.lean = 0;
    this.leanTarget = 0;
    this.leanLimit = 1;
    this.phase = 0;
    this.stepIndex = 0;
    this.bob = new THREE.Vector3();
    this.bobRoll = 0;
    this.dip = new Spring(140, 0.7);
    this.landDip = new Spring(120, 0.6);   // Kamera sackt bei schwerer Landung / Rutschstart kurz ab (Meter, siehe update)
    this.slideCd = 0;                      // Abklingzeit, bis wieder gerutscht werden darf
    this.slideRoll = 0;                    // weiches Kippen der Kamera im Rutschen
    this.speedFov = 0;                     // Sichtfeld wird mit dem Tempo etwas weiter
    this.slideOnLand = 0;                  // Zeit, bis zu der ein Strg-Druck in der Luft beim Landen noch zum Rutschen fuehrt
    this.slideDust = 0;
    this.fireHoldTime = M.fireAfterSprint; // so lange nach einem Schuss bleibt der Sprint aus (die Waffe schreibt fireHold)
    this.lastDy = 0;
    this.punchP = new Spring(220, 1.0);     // kritisch gedaempft: Stoss und zurueck, kein Nachschwingen (Blick darf nie wackeln)
    this.punchY = new Spring(220, 1.0);
    this.punchR = new Spring(160, 1.0);
    this.recoilPitch = 0;      // dauerhafter Hochschlag (wird langsam zurueckgeholt)
    this.recoilYaw = 0;
    this.shake = 0;
    this.shakeT = 0;
    this.health = 100;
    this.dead = false;
    this.deadT = 0;
    this.lastDamage = 0;
    this.damageFlash = 0;
    this.fovMult = 1;
    this.speedMult = 1;
    this.aiming = false;
    this.lookDelta = new THREE.Vector2();
    this.speedH = 0;
    this.moveInput = new THREE.Vector2();
    this.wantJump = false;
    this.wantCrouchToggle = false;
    this.wantProneToggle = false;
    this.crouchHeld = false;
    this.lastMuzzle = -10;
    this.indoor = 0;
    this.courseState = 'idle';
    this.courseT = 0;
    this.courseBest = null;
    this.frozen = false;
    this.peekUp = 0;          // ueber Deckung spaehen (geduckt, Q+E)
    this.peekUpTarget = 0;
    this.leanV = 0;           // Feder fuers Lehnen
    this.aimOff = new THREE.Vector2();   // freies Zielen: Waffe darf etwas gegen die Kamera wandern
    this.turnRoll = 0;
  }

  init() {
    const R = this.physics.R;
    const w = this.physics.world;
    this.body = w.createRigidBody(R.RigidBodyDesc.kinematicPositionBased());
    this.mover = new Mover(R, w, this.body, groups(G.PLAYER, G.WORLD | G.DYNAMIC | G.ENEMY | G.BLOCK), groups(G.PLAYER, G.WORLD | G.DYNAMIC | G.BLOCK));
    this._makeCollider('stand');
    this.respawn();
  }

  _makeCollider(kind) {
    const s = STANCE[kind];
    this.mover.setShape(s.height, s.radius, groups(G.PLAYER, G.WORLD | G.DYNAMIC | G.ENEMY | G.BLOCK));
    this.collider = this.mover.collider;
    this.shape = kind;
    this.half = s.height / 2;
  }

  center(out = _v) { return out.copy(this.feet).addScaledVector(UP, this.mover.mid); }

  respawn() {
    const sp = this.game.level.spawn;
    this.feet.copy(sp.pos);
    this.prevFeet.copy(this.feet);
    this.vel.set(0, 0, 0);
    this.yaw = sp.yaw; this.pitch = 0;
    this.stance = 'stand';
    this._makeCollider('stand');
    this.body.setTranslation(this.center(), true);
    this.sliding = null; this.mantle = null;
    this.health = 100; this.dead = false; this.deadT = 0;
    this.stamina = M.stamina; this.exhausted = false;
    this.eyeH = STANCE.stand.eye;
    this.recoilPitch = this.recoilYaw = 0;
    this.courseState = 'idle';
    this.courseT = 0;
    // Fall-Zustand zuruecksetzen (sonst gibt es nach dem Respawn Schaden fuer einen Sturz von frueher)
    this.grounded = true; this.airTime = 0; this.fallStartY = this.feet.y; this.minVy = 0;
    this.voidSent = false; this.sprinting = false;
    this.wantJump = false; this.wantCrouchToggle = false; this.wantProneToggle = false; this.crouchHoldChanged = false;
    this.tacOn = false; this.tac = M.tacSprintTime; this.slideOnLand = 0; this.stepOff = 0; this.jumpBuf = 0; this.fireHold = 0;
    this.slideCd = 0; this.slideRoll = 0; this.speedFov = 0; this.landDip.x = this.landDip.v = 0;
    this.leanTarget = 0; this.peekUpTarget = 0;
  }

  // vom Server: an Startpunkt setzen
  respawnAt(pos, yaw) {
    this.respawn();
    this.feet.copy(pos);
    this.prevFeet.copy(pos);
    this.renderFeet.copy(pos);
    this.yaw = yaw;
    this.aimOff.set(0, 0);
    this.lean = this.leanTarget = 0;
    this.fallStartY = pos.y;
    this.body.setTranslation(this.center(), true);
  }

  // vom Server bestaetigter Treffer: Wirkung zeigen, Lebenspunkte uebernehmen
  serverHit(amount, fromPos, hp) {
    if (this.dead) return;
    const before = this.health;
    this.damage(amount, fromPos, fromPos ? 'bullet' : 'fall', true);
    this.health = hp;
    if (hp <= 0 && !this.dead) this.die();
    else if (before > 0 && hp > 0) this.dead = false;
  }

  // ------------------------------------------------------------ Haltungen
  _headroom(kind) {
    // passt die neue Haltung hierhin? Strahlen nach oben pruefen
    const s = STANCE[kind];
    const top = this.feet.y + s.height + 0.02;
    const from = this.feet.y + Math.min(this.half * 2, s.height) - 0.05;
    if (top <= from) return true;
    const pts = [[0, 0], [0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2]];
    for (const [dx, dz] of pts) {
      _v2.set(this.feet.x + dx, from, this.feet.z + dz);
      if (this.physics.ray(_v2, UP, top - from, { filter: G.WORLD | G.DYNAMIC })) return false;
    }
    return true;
  }

  setStance(kind) {
    if (kind === this.stance && !this.sliding) return true;
    const shape = kind;
    if (STANCE[shape].height > this.half * 2 + 0.01 && !this._headroom(shape)) {
      return false;
    }
    this.stance = kind;
    this._makeCollider(shape);
    this.body.setNextKinematicTranslation(this.center());
    // Geraeusch von Kleidung/Ausruestung
    this.audio.play('cloth', { volume: kind === 'prone' ? 0.5 : 0.3, reverb: 0.05 });
    return true;
  }

  // ------------------------------------------------------------ Eingabe (jedes Bild)
  look(dx, dy) {
    if (this.dead) return;
    const s = this.game.settings;
    const sens = 0.0021 * s.get('sensitivity') * (this.aiming ? 0.62 * (s.get('adsSensitivity') ?? 1) * Math.max(0.3, Math.min(1, (this.fovMult || 1) * 1.25)) : 1);
    const ddx = -dx * sens, ddy = -dy * sens * (s.get('invertY') ? -1 : 1);
    // Freies Zielen (wie Unrecord): kleine Bewegungen schwenken erst nur die Waffe, darueber dreht die Kamera mit
    const dz = this.aiming ? 0 : s.get('freeAim') ? 0.04 : 0;
    const ox = this.aimOff.x + ddx, oy = this.aimOff.y + ddy;
    const cx = THREE.MathUtils.clamp(ox, -dz, dz), cy = THREE.MathUtils.clamp(oy, -dz * 0.7, dz * 0.7);
    this.yaw += ox - cx;
    this.pitch += oy - cy;
    this.aimOff.set(cx, cy);
    this.yawVel = (this.yawVel || 0) * 0.8 + ddx * 0.2;
    const lim = this.stance === 'prone' ? 62 * DEG : 86 * DEG;
    this.pitch = THREE.MathUtils.clamp(this.pitch, -lim, lim);
    this.lookDelta.set(dx, dy);
  }

  readInput() {
    const i = this.input;
    if (this.dead) { this.moveInput.set(0, 0); return; }
    const a = i.axis();
    if (this.frozen) { a.x = 0; a.y = 0; }
    this.moveInput.set(a.x, a.y);
    if (i.hit('jump') && !this.frozen) { this.wantJump = true; this.jumpBuf = M.jumpBuffer; }
    this.jumpHeld = i.is('jump');
    if (i.hit('crouch')) this.wantCrouchToggle = true;
    if (i.hit('prone')) this.wantProneToggle = true;
    const held = i.is('crouchHold');
    if (held !== this.crouchHeld) { this.crouchHeld = held; this.crouchHoldChanged = true; }
    this.sneaking = i.is('sneak');
    // Zielen oder Schiessen bricht den Sprint sofort ab
    const wantSprint = i.is('sprint') && a.y > 0 && !this.aiming && !(this.fireHold > 0) && this.stance !== 'prone';
    // Umschalt zweimal tippen (oder direkt beim Losrennen): kurzer Spurt mit gesenkter Waffe
    if (i.hit('sprint')) { const n = performance.now(); if (n - (this.lastSprintTap || 0) < 320 && this.tac > 0.4) this.tacOn = true; this.lastSprintTap = n; }
    this.sprintKey = wantSprint;
    const lq = i.is('leanLeft'), le = i.is('leanRight');
    // Q + E zusammen (geduckt): ueber die Deckung hochspaehen
    const both = lq && le && this.stance === 'crouch';
    this.peekUpTarget = both ? 1 : 0;
    this.leanTarget = this.sprinting || this.mantle || both ? 0 : (le ? 1 : 0) - (lq ? 1 : 0);
  }

  // ------------------------------------------------------------ feste Schritte (60 Hz)
  // Alles hier rechnet mit der festen Schrittweite h (1/60 s): bei 20, 60 oder 144 Bildern je Sekunde gleiche Wege und Zeiten.
  fixed(h) {
    this.prevFeet.copy(this.feet);
    if (this.dead) { this._deadFixed(h); return; }
    this.slideCd = Math.max(0, this.slideCd - h);
    this.slideOnLand = Math.max(0, this.slideOnLand - h);

    // Haltungswechsel
    if (this.wantCrouchToggle) {
      this.wantCrouchToggle = false;
      if (this.sliding) this._endSlide();
      else if (this._canSlide() && this.grounded && this.stance === 'stand') this._startSlide(false);
      else if (!this.grounded && this.speedH > M.slideStartSpeed && this.stance === 'stand') this.slideOnLand = 0.45;
      else if (this.stance === 'crouch') this.setStance('stand');
      else this.setStance('crouch');
    }
    if (this.crouchHoldChanged) {
      this.crouchHoldChanged = false;
      if (this.crouchHeld) {
        // Strg im Sprint: rutschen. Im Stand oder Gehen: ducken wie bisher.
        if (this.grounded && this._canSlide() && this.stance === 'stand') this._startSlide(true);
        else if (!this.grounded && this.speedH > M.slideStartSpeed && this.stance === 'stand') this.slideOnLand = 0.45;
        else if (this.stance === 'stand') this.setStance('crouch');
      } else {
        this.slideOnLand = 0;
        if (this.sliding && this.sliding.hold) this._endSlide();          // Strg losgelassen: Rutschen endet, Schwung bleibt
        else if (this.stance === 'crouch' && !this.sliding) this.setStance('stand');
      }
    }
    if (this.wantProneToggle) {
      this.wantProneToggle = false;
      if (this.sliding) this._endSlide();
      if (this.stance === 'prone') this.setStance('crouch');
      else if (this.grounded) {
        if (this.setStance('prone')) this.dip.v -= 1.2;
      }
    }

    if (this.mantle) { this._mantleFixed(h); return; }

    // Sprinten + Ausdauer
    // im Sprint aufstehen: aus der Hocke direkt losrennen
    if (this.sprintKey && this.stance === 'crouch' && !this.sliding && !this.crouchHeld && this.grounded) this.setStance('stand');
    const canSprint = this.sprintKey && this.stance === 'stand' && !this.exhausted;
    this.sprinting = canSprint && this.moveInput.y > 0;
    this.fireHold = Math.max(0, (this.fireHold || 0) - h);
    if (this.tac === undefined) this.tac = M.tacSprintTime;
    if (!this.sprinting) this.tacOn = false;
    if (this.tacOn) { this.tac -= h; if (this.tac <= 0) { this.tac = 0; this.tacOn = false; } }
    else this.tac = Math.min(M.tacSprintTime, this.tac + h * M.tacSprintTime / M.tacSprintRecover);
    if (this.sprinting) {
      this.stamina -= M.sprintDrain * h;
      this.staminaDelay = M.staminaDelay;
      if (this.stamina <= 0) { this.stamina = 0; this.exhausted = true; }
    } else {
      this.staminaDelay -= h;
      if (this.staminaDelay <= 0) this.stamina = Math.min(M.stamina, this.stamina + M.staminaRegen * h);
      if (this.exhausted && this.stamina > 28) this.exhausted = false;
    }

    // Sprung oder Klettern (Nachlauf an Kanten und vorgemerkter Sprung)
    this.jumpBuf = Math.max(0, (this.jumpBuf || 0) - h);
    this.coyote = this.grounded ? M.coyoteTime : Math.max(0, (this.coyote || 0) - h);
    if (this.wantJump) {
      let go = true;
      if (this.stance === 'prone') { this.setStance('crouch'); go = false; this.wantJump = false; this.jumpBuf = 0; }
      else if (this.stance === 'crouch' && !this.sliding) {
        // aus der Hocke: aufstehen und gleich abspringen (passt kein Platz zum Stehen, bleibt man unten)
        if (!this.setStance('stand')) { go = false; this.wantJump = false; this.jumpBuf = 0; }
      }
      if (go) {
        if (this.coyote > 0 && this.vel.y <= 0.01) {
          this.wantJump = false; this.jumpBuf = 0; this.coyote = 0;
          const slid = this.sliding;
          if (slid) this._endSlide(true);
          if (!this._tryMantle()) {
            this.vel.y = Math.sqrt(2 * M.gravity * M.jumpHeight) * (this.stamina > M.jumpCost ? 1 : 0.85);
            this.stamina = Math.max(0, this.stamina - M.jumpCost);
            this.staminaDelay = M.staminaDelay;
            this.grounded = false;
            // Sprung aus dem Rutschen: Schwung bleibt und bekommt einen kleinen Schub
            if (slid && this.speedH > 0.5) {
              const k = Math.min(M.slideJumpMax, this.speedH + M.slideJumpBoost) / this.speedH;
              this.vel.x *= k; this.vel.z *= k;
            }
            this.landDip.v += 1.6;
            this.audio.play('land_gear', { volume: 0.25, reverb: 0.05 });
          }
          if (this.mantle) return;
        } else if (this.jumpBuf <= 0) this.wantJump = false;   // kurz vor der Landung gedrueckt: springt beim Aufkommen
      }
    }
    // Leertaste gehalten und Kante vor der Nase: im Sprung hochziehen
    if (!this.grounded && this.jumpHeld && this.moveInput.y > 0 && this.vel.y < 1.5) {
      this.grabT = (this.grabT || 0) - h;
      if (this.grabT <= 0) { this.grabT = 0.07; if (this._tryMantle()) return; }
    }

    // gewuenschte Geschwindigkeit
    const fwd = _v.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = _v2.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const wish = new THREE.Vector3().addScaledVector(fwd, this.moveInput.y).addScaledVector(right, this.moveInput.x);
    if (wish.lengthSq() > 1) wish.normalize();
    let speed;
    if (this.stance === 'prone') speed = M.proneSpeed;
    else if (this.stance === 'crouch') speed = this.sneaking ? M.crouchSneakSpeed : M.crouchSpeed;
    else speed = this.sprinting ? (this.tacOn ? M.tacSprintSpeed : M.sprintSpeed) : this.sneaking ? M.sneakSpeed : M.walkSpeed;
    // rueckwaerts/seitwaerts langsamer
    const fwdAmt = this.moveInput.y;
    const dirMult = fwdAmt < -0.1 ? M.backwardMult : Math.abs(this.moveInput.x) > 0.1 && fwdAmt < 0.5 ? M.strafeMult : 1;
    speed *= dirMult * this.speedMult * (this.aiming ? M.adsMult : 1) * (this.exhausted ? 0.92 : 1);
    const target = wish.multiplyScalar(speed);

    if (this.sliding) this._slideFixed(h);
    else this._accelerate(target, h);

    // Schwerkraft: nach dem Gipfel faellt man schwerer (kurzer Aufstieg, harte Landung)
    if (this.grounded && this.vel.y <= 0) this.vel.y = 0;
    else this.vel.y -= M.gravity * (this.vel.y < 0 ? M.fallGravityMult : 1) * h;

    this._move(h);
  }

  // Beschleunigen und Bremsen: Zeiten statt fester Werte (0 bis Tempo in accelTime), Richtungswechsel schneller
  _accelerate(target, h) {
    const cx = this.vel.x, cz = this.vel.z;
    const tl = Math.hypot(target.x, target.z), cl = Math.hypot(cx, cz);
    let dx = target.x - cx, dz = target.z - cz;
    if (!this.grounded) {
      // Luftsteuerung in Maßen: lenken ja, aber der Schwung (Sprung aus Rutschen/Sprint) bleibt erhalten
      const rate = tl < 0.01 ? M.airDrag : (Math.max(tl, M.walkSpeed) / M.accelTime) * M.airControl;
      const dl = Math.hypot(dx, dz), step = rate * h;
      let nx = cx, nz = cz;
      if (dl > step) { nx += dx * step / dl; nz += dz * step / dl; } else { nx = target.x; nz = target.z; }
      if (tl >= 0.01 && cl > tl) {
        // schneller als der Wunsch: Betrag halten (nur leichter Luftwiderstand), Richtung darf sich drehen
        const keep = Math.max(cl - M.airKeep * h, tl);
        const nl = Math.hypot(nx, nz);
        if (nl > 1e-4 && nl < keep) { nx *= keep / nl; nz *= keep / nl; }
      }
      this.vel.x = nx; this.vel.z = nz;
      return;
    }
    let rate;
    if (tl < 0.01) rate = Math.max(cl, M.walkSpeed) / (cl > M.walkSpeed * 1.15 ? M.stopTimeSprint : M.stopTime);
    else if (cl > tl * 1.02) rate = M.overspeedDecel;
    else rate = Math.max(tl, M.walkSpeed) / (this.sprinting ? M.sprintAccelTime : M.accelTime);
    // Richtungswechsel: Geschwindigkeit gegen oder quer zum Wunsch wird schneller abgebaut
    if (cl > 0.5 && tl > 0.01 && cl <= tl * 1.02) {
      const dot = (cx * target.x + cz * target.z) / (cl * tl);
      if (dot < 0.5) rate *= 1 + (0.5 - dot) * (M.turnBoost - 1) / 1.5;
    }
    const dl = Math.hypot(dx, dz), step = rate * h;
    if (dl > step) { dx *= step / dl; dz *= step / dl; }
    this.vel.x += dx; this.vel.z += dz;
  }

  _move(h) {
    const wasGrounded = this.grounded;
    const vy = this.vel.y, y0 = this.feet.y;
    const mv = this.mover.move(this.feet, this.vel.x * h, vy * h, this.vel.z * h, wasGrounded && vy <= 0);
    this.grounded = mv.grounded;
    this.lastDy = this.feet.y - y0;
    // Stufen: der Koerper steht sofort oben, die Kamera zieht weich nach
    if (Math.abs(mv.stepped) > 0.015 && wasGrounded) this.stepOff = THREE.MathUtils.clamp((this.stepOff || 0) - mv.stepped, -0.45, 0.45);
    this.body.setNextKinematicTranslation(this.center());
    // tatsaechliche Geschwindigkeit (Waende bremsen)
    if (h > 0) {
      this.vel.x = mv.x / h; this.vel.z = mv.z / h;
      if (mv.headHit) this.vel.y = 0; // Kopf an der Decke
    }
    this.speedH = Math.hypot(this.vel.x, this.vel.z);
    // Landen
    if (!wasGrounded && this.grounded) this._landed();
    if (wasGrounded && !this.grounded) { this.fallStartY = this.feet.y; this.minVy = 0; }
    if (!this.grounded) { this.airTime += h; this.minVy = Math.min(this.minVy, this.vel.y); this.fallStartY = Math.max(this.fallStartY, this.feet.y); }
    else this.airTime = 0;
    // aus der Welt gefallen?
    if (this.feet.y < -30) {
      const net = this.game.net;
      if (net && net.connected) {
        // Server entscheidet: aus der Welt gefallen = tot (ein lokales Respawn waere fuer andere unsichtbar)
        if (!this.dead && !this.voidSent) { this.voidSent = true; net.send({ t: 'fall', d: 150 }); }
        this.feet.y = -30; this.vel.set(0, 0, 0);
      } else this.respawn();
    }
  }

  _landed() {
    const impact = -this.minVy;
    const drop = this.fallStartY - this.feet.y;
    const buffered = this.wantJump || this.slideOnLand > 0;      // sofort wieder abspringen oder rutschen: kein Tempoverlust
    if (impact > 1.2) {
      this.dip.v -= Math.min(4.5, impact * 0.55);
      this.landDip.v -= Math.min(9, impact * 1.05);              // schwere Landung: Kamera sackt kurz ab
      this.punchR.v += (Math.random() - 0.5) * impact * 0.6;
      this.audio.play(impact > 5 ? 'land' : 'land_gear', { volume: Math.min(1, 0.25 + impact * 0.12), reverb: 0.15 });
      this.game.ai?.noise(this.feet, Math.min(18, impact * 3));
    }
    // harte Landung bremst (Hocke, Abfedern), ausser der naechste Sprung oder das Rutschen ist schon vorgemerkt
    if (!buffered && impact > M.landSlowFrom) {
      const k = 1 - M.landSlow * THREE.MathUtils.clamp((impact - M.landSlowFrom) / 4, 0, 1);
      this.vel.x *= k; this.vel.z *= k; this.speedH *= k;
    }
    if (this.slideOnLand > 0) {
      this.slideOnLand = 0;
      if (this.stance === 'stand' && this.speedH > 4.0 && this.slideCd <= 0) this._startSlide(this.crouchHeld, true);
    }
    if (drop > M.fallDamageHeight) {
      const dmg = (drop - M.fallDamageHeight) * 28;
      if (this.game.net && this.game.net.connected) this.game.net.send({ t: 'fall', d: +dmg.toFixed(1) });
      else this.damage(dmg, null);
    }
    this.vel.y = 0;
  }

  // ------------------------------------------------------------ Rutschen (Strg im Sprint, auch C)
  // Sofortiger Schub, Tempo baut sich in etwa 0,8 s ab, leicht lenkbar, bergab laenger; Schiessen und Zielen bleiben moeglich.
  _canSlide() {
    return this.slideCd <= 0 && !this.mantle && (this.speedH > M.slideStartSpeed || (this.sprinting && this.speedH > 3.8));
  }
  _startSlide(hold = false, fromAir = false) {
    if (!this.setStance('crouch')) return;
    this._makeCollider('slide');
    const dir = new THREE.Vector3(this.vel.x, 0, this.vel.z);
    if (dir.lengthSq() < 1e-4) dir.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    dir.normalize();
    const v0 = Math.min(M.slideMaxSpeed, Math.max(this.speedH, M.sprintSpeed * 0.8) + M.slideBoost * (fromAir ? 0.55 : 1));
    this.sliding = { t: 0, dir, speed: v0, hold, slope: 0 };
    this.vel.x = dir.x * v0; this.vel.z = dir.z * v0; this.speedH = v0;
    this.audio.play('slide', { volume: 0.9, reverb: 0.1 });
    this.audio.play('cloth', { volume: 0.55 });
    this.dip.v -= 1.5;
    this.landDip.v -= 3.4;                 // Kamera sackt weich ab
    this.slideDust = 0;
    this.game.ai?.noise(this.feet, 10);
  }
  _slideFixed(h) {
    const s = this.sliding;
    s.t += h;
    // Gefaelle aus der Hoehenaenderung der letzten Schritte (bergab: kaum Reibung, leichte Beschleunigung)
    if (this.grounded) {
      const sl = THREE.MathUtils.clamp(-(this.lastDy || 0) / Math.max(0.01, s.speed * h), -0.6, 0.6);
      s.slope += (sl - s.slope) * Math.min(1, h * 8);
    }
    const down = Math.max(0, s.slope), up = Math.max(0, -s.slope);
    if (this.grounded) {
      s.speed -= M.slideFriction * Math.max(0.12, 1 - down * 4.5) * (1 + up * 3) * h;
      s.speed += down * 9 * h;
    }
    s.speed = Math.min(M.slideMaxSpeed, s.speed);
    // leichte Lenkung
    s.dir.applyAxisAngle(UP, -this.moveInput.x * M.slideSteer * h);
    this.vel.x = s.dir.x * s.speed;
    this.vel.z = s.dir.z * s.speed;
    // Ende: zu langsam, zu lang, in der Luft oder an der Wand haengen geblieben
    if (s.speed < M.slideEndSpeed || s.t > M.slideMaxTime || this.airTime > 0.25 || (s.t > 0.1 && this.speedH < s.speed * 0.45)) this._endSlide();
  }
  _endSlide(jumped = false) {
    if (!this.sliding) return;
    this.sliding = null;
    this.slideCd = M.slideCooldown;
    this.lastSlide = performance.now();
    // zurueck in die Hocke, wenn dafuer Platz ist (sonst flach bleiben)
    if (this._headroom('crouch')) this._makeCollider('crouch');
    this.stance = 'crouch';
    this.body.setNextKinematicTranslation(this.center());
    // Sprung oder Taste nicht mehr gehalten -> aufstehen, wenn Platz (Schwung bleibt)
    if (jumped || !this.crouchHeld) this.setStance('stand');
  }

  // ------------------------------------------------------------ Ueberklettern / Hochziehen
  _tryMantle() {
    if (this.stance !== 'stand') return false;
    const P = this.physics;
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    let hit = null;
    for (const hgt of [0.45, 0.85, 1.15]) {
      const o = this.feet.clone().addScaledVector(UP, hgt);
      const r = P.ray(o, fwd, 1.1, { filter: G.WORLD | G.DYNAMIC });
      if (r && Math.abs(r.normal.y) < 0.5) { hit = r; break; }
    }
    if (!hit) return false;
    // Oberkante suchen
    const probe = hit.point.clone().addScaledVector(fwd, 0.06);
    probe.y = this.feet.y + M.vaultMaxHeight + 0.3;
    const top = P.ray(probe, new THREE.Vector3(0, -1, 0), M.vaultMaxHeight + 0.3 - 0.15, { filter: G.WORLD | G.DYNAMIC });
    if (!top || top.normal.y < 0.7) return false;
    const h = top.point.y - this.feet.y;
    if (h < M.vaultMinHeight || h > M.vaultMaxHeight) return false;
    // Platz ueber der Kante?
    const above = top.point.clone().addScaledVector(UP, 0.05);
    const room = P.ray(above, UP, STANCE.crouch.height, { filter: G.WORLD | G.DYNAMIC });
    if (room) return false;
    // Dicke des Hindernisses
    const back = hit.point.clone().addScaledVector(fwd, 1.3);
    back.y = top.point.y - 0.12;
    const bh = P.ray(back, fwd.clone().negate(), 1.3, { filter: G.WORLD | G.DYNAMIC });
    const thickness = bh ? 1.3 - bh.distance : 1.3;
    let end, type;
    if (thickness < 0.7) {
      const land = hit.point.clone().addScaledVector(fwd, thickness + 0.6);
      land.y = top.point.y + 0.3;
      const fl = P.ray(land, new THREE.Vector3(0, -1, 0), h + 2.5, { filter: G.WORLD | G.DYNAMIC });
      if (fl && fl.point.y < top.point.y - 0.25) { end = fl.point.clone(); type = 'over'; }
    }
    if (!end) {
      end = hit.point.clone().addScaledVector(fwd, 0.45);
      end.y = top.point.y;
      type = 'onto';
      // genug Platz zum Stehen?
      const r2 = P.ray(end.clone().addScaledVector(UP, 0.05), UP, STANCE.stand.height, { filter: G.WORLD | G.DYNAMIC });
      if (r2) type = 'onto-crouch';
    }
    const dur = h > 0.85 ? M.climbTime : type === 'over' ? M.vaultTime : M.vaultTime + 0.1;
    this.mantle = { start: this.feet.clone(), edge: new THREE.Vector3(hit.point.x, top.point.y, hit.point.z), end, top: top.point.y, t: 0, dur, type, fwd };
    this.vel.set(0, 0, 0);
    this.audio.play('land_gear', { volume: 0.55, reverb: 0.1 });
    this.audio.play('cloth', { volume: 0.4 });
    this.game.ai?.noise(this.feet, 8);
    this.game.body?.trigger('vault');
    this.game.weapons?.lowerFor(dur);
    return true;
  }

  _mantleFixed(h) {
    const m = this.mantle;
    m.t += h;
    const s = Math.min(1, m.t / m.dur);
    // weicher Verlauf: erst hoch (bremst am Gipfel), waagerecht setzt etwas spaeter ein und laeuft ohne Knick bis zum Ziel
    const sm = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * x * (x * (x * 6 - 15) + 10); };
    const p = new THREE.Vector3();
    const peak = m.top + 0.12;
    const hk = sm((s - 0.16) / 0.84);
    p.lerpVectors(m.start, m.end, hk);
    if (s < 0.6) p.y = THREE.MathUtils.lerp(m.start.y, peak, 0.5 - 0.5 * Math.cos(Math.PI * s / 0.6));     // sanftes Anheben ohne Ruck am Anfang
    else { const d = sm((s - 0.6) / 0.4); p.y = THREE.MathUtils.lerp(peak, m.end.y, m.type === 'over' ? d * d : d); }
    this.feet.copy(p);
    this.body.setNextKinematicTranslation(this.center());
    if (s >= 1) {
      this.mantle = null;
      this.fallStartY = this.feet.y; this.minVy = 0; this.airTime = 0;
      if (m.type === 'onto-crouch') this.setStance('crouch');
      this.vel.copy(m.fwd).multiplyScalar(this.sprintKey ? 5.0 : m.type === 'over' ? 3.6 : 2.4);
      this.grounded = m.type !== 'over';
      this.dip.v -= 0.8;
      this.audio.play('step_concrete', { volume: 0.5 });
    }
  }

  _deadFixed(h) {
    this.vel.x *= 0.9; this.vel.z *= 0.9;
    this.vel.y -= M.gravity * h;
    this._move(h);
  }

  // ------------------------------------------------------------ jedes Bild: Kamera, Wippen, Schritte
  update(dt, alpha) {
    this.renderFeet.lerpVectors(this.prevFeet, this.feet, Math.min(1, alpha));
    const g = this.game;

    // Augenhoehe weich nachfuehren
    this.peekUp += (this.peekUpTarget - this.peekUp) * (1 - Math.exp(-7 * dt));
    const targetEye = (this.dead ? 0.25 : this.sliding ? STANCE.slide.eye : STANCE[this.stance].eye) + this.peekUp * 0.36;
    // Rutschstart: Kamera geht schnell nach unten, am Ende der Rutschfahrt etwas gemuetlicher wieder hoch
    this.eyeH += (targetEye - this.eyeH) * (1 - Math.exp(-(this.stance === 'prone' ? 5 : this.sliding ? 15 : targetEye < this.eyeH ? 12 : 9) * dt));

    this.stepOff = (this.stepOff || 0) * Math.exp(-16 * dt);

    // Lehnen (mit Wandpruefung)
    {
      const k = 190, c = 2 * 1.0 * Math.sqrt(k), n = Math.max(1, Math.ceil(dt / 0.016)), e = dt / n;
      for (let i = 0; i < n; i++) { this.leanV += (-k * (this.lean - this.leanTarget) - c * this.leanV) * e; this.lean += this.leanV * e; }
      this.lean = THREE.MathUtils.clamp(this.lean, -1.08, 1.08);
    }
    if (Math.abs(this.lean) > 0.01) {
      const side = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).multiplyScalar(Math.sign(this.lean));
      const eye = this.renderFeet.clone().addScaledVector(UP, this.eyeH);
      const r = this.physics.ray(eye, side, M.leanOffset + 0.25, { filter: G.WORLD | G.DYNAMIC });
      const lim = r ? Math.max(0, (r.distance - 0.25) / M.leanOffset) : 1;
      this.leanLimit += (lim - this.leanLimit) * Math.min(1, dt * 12);
    }

    // Kopfwippen + Schritte
    const moving = this.grounded && this.speedH > 0.3 && !this.mantle && !this.sliding;
    if (moving) {
      const stepLen = this.stance === 'prone' ? 0.45 : THREE.MathUtils.lerp(M.stepLengthWalk, M.stepLengthSprint, THREE.MathUtils.clamp((this.speedH - M.walkSpeed) / (M.sprintSpeed - M.walkSpeed), 0, 1));
      this.phase += (this.speedH / stepLen) * Math.PI * dt;
      const idx = Math.floor(this.phase / Math.PI);
      if (idx !== this.stepIndex) { this.stepIndex = idx; this._footstep(); }
    } else {
      // zur Ruhelage zurueck
      const target = Math.round(this.phase / Math.PI) * Math.PI;
      this.phase += (target - this.phase) * Math.min(1, dt * 6);
    }
    const amp = !moving ? 0 : this.stance === 'prone' ? 0.03 : this.sprinting ? 0.024 : this.stance === 'crouch' ? 0.01 : this.sneaking ? 0.007 : 0.011;
    const s = Math.sin(this.phase);
    // seitliches Wippen fast null, Rollen aus dem Gehen null (nur ein ganz kleines Auf und Ab bleibt)
    this.bob.set(Math.cos(this.phase * 0.5) * amp * 0.04, -Math.abs(s) * amp * 0.8 + amp * 0.4, 0);
    this.bobRoll = 0;
    // Atmen im Stand (sehr leicht)
    const t = performance.now() / 1000;
    const breathAmp = 0.0025 + (1 - this.stamina / M.stamina) * 0.006;
    this.bob.y += Math.sin(t * (1.3 + (1 - this.stamina / 100) * 1.5)) * breathAmp;

    // Federn
    const dipY = this.dip.update(dt) * 0.06 + this.landDip.update(dt) * 0.09;
    const pp = this.punchP.update(dt), py = this.punchY.update(dt), pr = this.punchR.update(dt);
    // Rueckstoss schnell zurueckholen (Erholung je Waffe, recoilRecover); der Teil, der im Ziel bleibt (this.pitch), muss gegengehalten werden
    const rec = Math.exp(-(this.recoilRate || 8) * dt);
    this.recoilPitch *= rec; this.recoilYaw *= rec;
    // Erschuetterung
    this.shake = Math.max(0, this.shake - dt * 1.6);
    this.shakeT += dt * 32;
    const sh = this.shake * this.shake;
    // Erschuetterung dreht den Blick nicht mehr (frueher bis 1,6 Grad Zittern): sie bleibt Sache von Bild und Ton
    const shx = 0, shy = 0;
    void sh;

    // Kamera setzen
    const cam = this.camera;
    const leanAmt = this.lean * this.leanLimit;
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    cam.position.copy(this.renderFeet).addScaledVector(UP, this.eyeH + this.bob.y + dipY + (this.stepOff || 0))
      .addScaledVector(right, this.bob.x + leanAmt * M.leanOffset)
      .addScaledVector(fwd, this.stance === 'prone' ? 0.3 : 0.06);
    // Lehnen senkt den Kopf etwas
    cam.position.y -= Math.abs(leanAmt) * 0.075;
    // beim Drehen kippt die Koerperkamera leicht in die Kurve (Bodycam-Gefuehl)
    // Drehrollen in der Kurve: hoechstens 0,3 Grad, aus der Drehgeschwindigkeit (rad/s), damit es bei 25 und 144 Bildern gleich ist
    {
      const dy = this.yaw - (this._lastYaw ?? this.yaw); this._lastYaw = this.yaw;
      const rate = dt > 0 ? dy / dt : 0;
      this.yawRate = (this.yawRate || 0) + (rate - (this.yawRate || 0)) * (1 - Math.exp(-14 * dt));
      this.turnRoll += (THREE.MathUtils.clamp(-this.yawRate * 0.0009, -0.3 * DEG, 0.3 * DEG) - this.turnRoll) * (1 - Math.exp(-8 * dt));
    }
    // Rutschen: Kamera kippt weich zur Seite (stärker in der Kurve); Rollen ist nur Optik, der Blick (yaw/pitch) bleibt bei der Maus
    this.slideRoll += ((this.sliding ? (0.2 - this.moveInput.x * 0.1) * DEG : 0) - this.slideRoll) * (1 - Math.exp(-(this.sliding ? 11 : 7) * dt));
    // alle Effekt-Rollungen zusammen hoechstens 0,3 Grad; nur das Lehnen (Q/E, vom Spieler gewollt) neigt mehr
    const fxRoll = THREE.MathUtils.clamp(this.bobRoll + pr * DEG * 0.3 + this.slideRoll + this.turnRoll, -0.3 * DEG, 0.3 * DEG);
    let roll = -leanAmt * M.leanAngleDeg * DEG + fxRoll;
    // Medizin: Blick senkt/hebt sich mit der Animation; Schmerz: leichtes Zittern
    this.medPitchS = (this.medPitchS || 0) + ((this.medPitch || 0) - (this.medPitchS || 0)) * Math.min(1, dt * 6);
    const tr = g.medical ? g.medical.tremor : 0;
    const trx = tr * (Math.sin(t * 9.1) * 0.6 + Math.sin(t * 17.3) * 0.4) * 0.35 * DEG;
    const trY = tr * (Math.sin(t * 7.7 + 2) * 0.6 + Math.sin(t * 13.9) * 0.4) * 0.3 * DEG;
    // Blick = Maus + Rueckstoss. Alles andere (Stoss, Zittern, Nachladeblick) ist auf Bruchteile eines Grades gedeckelt
    const cap = 0.35 * DEG;
    let pitch = this.pitch + this.recoilPitch + THREE.MathUtils.clamp(pp * DEG + shx + this.medPitchS + trx - (this.reloadLook || 0) * 0.5 * DEG, -cap, cap);
    let yaw = this.yaw + this.recoilYaw + THREE.MathUtils.clamp(py * DEG * 0.3 + shy + trY, -cap, cap);
    if (this.mantle) {
      const k = Math.sin(Math.min(1, this.mantle.t / this.mantle.dur) * Math.PI);
      pitch -= k * 0.3 * DEG;
    }
    if (this.dead) {
      this.deadT += dt;
      roll += Math.min(1, this.deadT * 1.5) * 70 * DEG;
      pitch += Math.min(1, this.deadT * 1.5) * 20 * DEG;
    }
    // Brustkamera folgt den Haenden verzoegert: Waffen-Schwenk (freies Zielen) zieht die Kamera leicht mit
    this.camFollow = this.camFollow || new THREE.Vector2();
    this.camFollow.x += (this.aimOff.x * 0.25 - this.camFollow.x) * Math.min(1, dt * 4);
    this.camFollow.y += (this.aimOff.y * 0.25 - this.camFollow.y) * Math.min(1, dt * 4);
    yaw += this.camFollow.x; pitch += this.camFollow.y;
    _e.set(pitch, yaw, roll, 'YXZ');
    cam.quaternion.setFromEuler(_e);
    // Bild wird mit dem Tempo etwas weiter (nur ohne Zielen), Rutschen am meisten
    {
      const spd = this.mantle ? 0 : this.speedH;
      const want = M.sprintFov * THREE.MathUtils.clamp((spd - M.walkSpeed) / (M.sprintSpeed - M.walkSpeed), 0, 1)
        + (M.slideFov - M.sprintFov) * THREE.MathUtils.clamp((spd - M.sprintSpeed) / (M.slideMaxSpeed - M.sprintSpeed), 0, 1);
      this.speedFov += (want - this.speedFov) * (1 - Math.exp(-(want > this.speedFov ? 9 : 4.5) * dt));
      const hip = THREE.MathUtils.clamp((this.fovMult - 0.8) / 0.2, 0, 1);
      g.engine.fovMult = this.fovMult * (1 + this.speedFov * hip);
    }
    // Rutschen: etwas Staub und Schleifgeraeusch, solange es laeuft
    if (this.sliding && this.grounded && g.fx && g.fx.dust) {
      this.slideDust -= dt;
      if (this.slideDust <= 0) {
        this.slideDust = 0.045;
        const sd = this.sliding.dir, k = Math.min(1, this.sliding.speed / 8);
        _v.copy(this.renderFeet).addScaledVector(sd, -0.15); _v.y += 0.05;
        _v2.set(-sd.x * 0.8 + (Math.random() - 0.5) * 0.9, 0.3 + Math.random() * 0.5, -sd.z * 0.8 + (Math.random() - 0.5) * 0.9);
        g.fx.dust.emit(_v, _v2, { life: 0.5 + Math.random() * 0.5, size0: 0.05, size1: 0.3 + 0.15 * k, color: [0.5, 0.45, 0.38], alpha: 0.2 * k + 0.05 });
      }
    }

    // Ausruestung und Atmen hoerbar
    const gearVol = Math.min(this.sliding ? 0.6 : 0.32, this.speedH * (this.sliding ? 0.09 : 0.06)) * (this.sneaking ? 0.4 : 1) * (this.grounded ? 1 : 0.3);
    this.audio.setLoopVolume('gear', gearVol);
    const breath = Math.max(0, (65 - this.stamina) / 65) * 0.55 + (this.health < 35 ? 0.25 : 0);
    this.audio.setLoopVolume('breath', breath);

    // Schaden/Erholung
    this.damageFlash = Math.max(0, this.damageFlash - dt * 1.8);
    // Selbstheilung nur langsam und nur bis 40 (fuer mehr braucht es Medizin)
    const bleeding = g.medical && g.medical.bleeding;
    if (!this.dead && !bleeding && !this.game.net?.connected && t - this.lastDamage > 8 && this.health < 40) this.health = Math.min(40, this.health + 1.2 * dt);
    const low = this.dead ? 1 : Math.max(0, (45 - this.health) / 45);
    g.engine.bodycam.u.uDamage.value = Math.min(1, low * 0.6 + this.damageFlash * 0.6);
    const bc = g.engine.bodycam;
    bc.u.uLow.value += ((this.dead ? 1 : Math.max(0, (40 - this.health) / 40)) - bc.u.uLow.value) * Math.min(1, dt * 3);
    bc.u.uPulse.value = Math.pow(Math.max(0, Math.sin(t * (this.health < 20 ? 8.5 : 6.6))), 6);
    bc.updateBlood(dt);

    // Halle oder Hof (fuer Hall und Licht)
    const inside = g.level.isIndoor(this.renderFeet) ? 1 : 0;
    this.indoor += (inside - this.indoor) * Math.min(1, dt * 2.5);
  }

  _footstep() {
    const st = this.stance;
    let vol, radius;
    if (st === 'prone') { vol = 0.35; radius = 1.5; this.audio.play('cloth', { volume: 0.35, reverb: 0.03 }); return this.game.ai?.noise(this.feet, radius); }
    if (this.sprinting) { vol = 0.75; radius = 16; }
    else if (st === 'crouch') { vol = 0.25; radius = 3; }
    else if (this.sneaking) { vol = 0.2; radius = 2; }
    else { vol = 0.42; radius = 7; }
    // Untergrund pruefen (Metall klingt anders)
    const r = this.physics.ray(this.feet.clone().addScaledVector(UP, 0.2), new THREE.Vector3(0, -1, 0), 0.6);
    const metal = r && r.info && r.info.surface === 'metal';
    this.audio.play('step_concrete', { volume: vol, rate: metal ? 0.82 : 1, pitch: 0.08, reverb: 0.12 + this.indoor * 0.12 });
    if (this.game.level.onGlass(this.feet)) this.audio.play('glass_step', { volume: vol * 1.2 + 0.12, reverb: 0.08 });
    if (metal) this.audio.play('casing', { volume: vol * 0.15, rate: 0.5, reverb: 0.1 });
    this.game.ai?.noise(this.feet, radius);
  }

  _course(dt) {
    const z = this.renderFeet.z;
    const L = this.game.level;
    if (this.courseState === 'idle' && z < L.courseStartZ && z > L.courseStartZ - 3 && Math.abs(this.renderFeet.x) < 6) {
      this.courseState = 'run'; this.courseT = 0;
      this.audio.play('cam_beep', { volume: 0.5, reverb: 0 });
    } else if (this.courseState === 'run') {
      this.courseT += dt;
      if (z < L.courseEndZ) {
        this.courseState = 'done';
        if (this.courseBest === null || this.courseT < this.courseBest) this.courseBest = this.courseT;
        this.audio.play('cam_beep', { volume: 0.6, reverb: 0 });
      }
      if (this.courseT > 600) this.courseState = 'idle';
    } else if (this.courseState === 'done' && z > L.courseStartZ + 0.5) {
      this.courseState = 'idle';
    }
  }

  // ------------------------------------------------------------ Kampf
  addRecoil(pitchDeg, yawDeg, recover = 0) {
    this.recoilPitch += pitchDeg * DEG * 0.55;
    this.recoilYaw += yawDeg * DEG * 0.55;
    if (recover > 0) this.recoilRate = recover * 1.1;
    // ein Teil bleibt im Ziel (der Spieler muss gegenhalten)
    this.pitch += pitchDeg * DEG * 0.45;
    this.yaw += yawDeg * DEG * 0.45;
    // kleiner Bildstoss: federt schnell zurueck
    this.punchP.v += pitchDeg * 11;
    this.punchR.v += (Math.random() - 0.5) * pitchDeg * 6;
  }
  addPunch(p, y, r) { this.punchP.v += p; this.punchY.v += y; this.punchR.v += r; }
  addShake(a) { this.shake = Math.min(1.4, Math.max(this.shake, a)); }

  damage(amount, fromPos, kind = null, fromServer = false) {
    if (this.dead) return;
    this.health -= amount;
    // Blut spritzt auf die Bodycam-Linse (Seite: woher der Schuss kam)
    if (fromPos && kind !== 'fall') {
      const cam = this.camera;
      const r = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      const to = fromPos.clone().sub(cam.position).setY(0).normalize();
      const side = Math.abs(to.dot(r)) > 0.3 ? Math.sign(to.dot(r)) : 0;
      { const e = this.game; if (e.turbo) e.fx.gore.screen(Math.min(1, amount / 30), side); else e.engine.bodycam.bloodSplat(Math.min(1, amount / 30), side); }
    }
    const m = this.game.medical;
    if (m) {
      const wasBleeding = m.bleeding;
      m.onDamage(amount, kind || (fromPos ? 'bullet' : 'fall'));
      if (!wasBleeding && m.bleeding) { this.game.hud.medHint('BLUTUNG  ·  TASTE 5: VERBAND', 4); this.game.hud.bleedHintUntil = performance.now() / 1000 + 4; }
    }
    this.lastDamage = performance.now() / 1000;
    this.damageFlash = Math.min(1, this.damageFlash + amount / 40);
    this.addPunch((Math.random() - 0.3) * amount * 0.5, (Math.random() - 0.5) * amount * 0.4, (Math.random() - 0.5) * amount * 0.5);
    this.audio.play('pain', { volume: 0.7, reverb: 0.05 });
    if (this.health <= 0 && !fromServer) this.die();
  }

  die() {
    this.health = 0;
    this.dead = true;
    this.deadT = 0;
    if (this.sliding) this._endSlide();
    this.mantle = null;
    this.audio.play('bodyfall', { volume: 0.7 });
    this.game.onPlayerDeath();
  }

  get eye() { return this.camera.position; }
  get chest() { return this.renderFeet.clone().addScaledVector(UP, Math.max(0.25, this.eyeH - 0.35)); }
}

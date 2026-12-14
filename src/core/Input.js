// Eingabe mit Aktionen statt fester Tasten (UE: Enhanced Input, Input Actions + Mapping Context).
// Es zaehlt die physische Taste (event.code), damit QWERTZ und QWERTY gleich funktionieren.

export const BINDINGS = {
  forward: ['KeyW'], back: ['KeyS'], left: ['KeyA'], right: ['KeyD'],
  sprint: ['ShiftLeft'], sneak: ['AltLeft'], jump: ['Space'],
  crouch: ['KeyC'], crouchHold: ['ControlLeft'], prone: ['KeyX'],
  leanLeft: ['KeyQ'], leanRight: ['KeyE'],
  reload: ['KeyR'], flashlight: ['KeyF'], fireMode: ['KeyB'], grenade: ['KeyG'], melee: ['KeyV'],
  w1: ['Digit1'], w2: ['Digit2'], w3: ['Digit3'], w4: ['Digit4'],
  w5: ['Digit5'], w6: ['Digit6'], w7: ['Digit7'], w8: ['Digit8'], inventory: ['Tab'],
  help: ['KeyH'], resetEnemies: ['KeyN'], use: ['KeyT'], map: ['KeyM'],
};

export class Input {
  constructor(dom) {
    this.dom = dom;
    this.down = new Set();
    this.pressed = new Set();
    this.released = new Set();
    this.mouse = { dx: 0, dy: 0, left: false, right: false, leftPressed: false, rightPressed: false, leftReleased: false, rightReleased: false, wheel: 0 };
    this.locked = false;
    this.enabled = false;
    this.onLockChange = null;

    addEventListener('keydown', (e) => {
      if (e.code === 'AltLeft' || e.code === 'Tab' || (e.code === 'Space' && this.locked)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
    });
    addEventListener('keyup', (e) => {
      this.down.delete(e.code);
      this.released.add(e.code);
      if (e.code === 'AltLeft') e.preventDefault();
    });
    addEventListener('blur', () => { this.down.clear(); this.mouse.left = this.mouse.right = false; });
    dom.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) { this.mouse.left = true; this.mouse.leftPressed = true; }
      if (e.button === 2) { this.mouse.right = true; this.mouse.rightPressed = true; }
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) { if (this.mouse.left) this.mouse.leftReleased = true; this.mouse.left = false; }
      if (e.button === 2) { if (this.mouse.right) this.mouse.rightReleased = true; this.mouse.right = false; }
    });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      // sehr grosse Spruenge (Browser-Fehler beim Sperren) verwerfen
      if (Math.abs(e.movementX) > 600 || Math.abs(e.movementY) > 600) return;
      this.mouse.dx += e.movementX;
      this.mouse.dy += e.movementY;
    });
    addEventListener('wheel', (e) => { if (this.locked) this.mouse.wheel += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.dom;
      if (!this.locked) { this.down.clear(); this.mouse.left = this.mouse.right = false; }
      if (this.onLockChange) this.onLockChange(this.locked);
    });
  }

  lock() {
    try {
      const p = this.dom.requestPointerLock({ unadjustedMovement: true });
      if (p && p.catch) p.catch(() => { try { const q = this.dom.requestPointerLock(); if (q && q.catch) q.catch(() => {}); } catch (e) { /* egal */ } });
    } catch (e) { /* egal */ }
  }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }

  is(action) { return BINDINGS[action].some((c) => this.down.has(c)); }
  hit(action) { return BINDINGS[action].some((c) => this.pressed.has(c)); }
  up(action) { return BINDINGS[action].some((c) => this.released.has(c)); }

  axis() {
    return {
      x: (this.is('right') ? 1 : 0) - (this.is('left') ? 1 : 0),
      y: (this.is('forward') ? 1 : 0) - (this.is('back') ? 1 : 0),
    };
  }

  endFrame() {
    this.pressed.clear();
    this.released.clear();
    this.mouse.dx = this.mouse.dy = 0;
    this.mouse.wheel = 0;
    this.mouse.leftPressed = this.mouse.rightPressed = false;
    this.mouse.leftReleased = this.mouse.rightReleased = false;
  }
}

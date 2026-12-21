// Eingabe mit Aktionen statt fester Tasten (UE: Enhanced Input, Input Actions + Mapping Context).
// Es zaehlt die physische Taste (event.code), damit QWERTZ und QWERTY gleich funktionieren.

export const BINDINGS = {
  forward: ['KeyW'], back: ['KeyS'], left: ['KeyA'], right: ['KeyD'],
  sprint: ['ShiftLeft'], sneak: ['AltLeft'], jump: ['Space'],
  crouch: ['KeyC'], crouchHold: ['ControlLeft'], prone: ['KeyX'],
  leanLeft: ['KeyQ'], leanRight: ['KeyE'],
  reload: ['KeyR'], flashlight: ['KeyF'], fireMode: ['KeyB'], grenade: ['KeyG'], melee: ['KeyV'], tactical: ['KeyZ'],
  w1: ['Digit1'], w2: ['Digit2'], w3: ['Digit3'], w4: ['Digit4'],
  w5: ['Digit5'], w6: ['Digit6'], w7: ['Digit7'], w8: ['Digit8'], inventory: ['Tab'],
  help: ['KeyH'], resetEnemies: ['KeyN'], use: ['KeyT'], map: ['KeyM'], drone: ['KeyJ'],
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
    this.ignoreUntil = 0;

    addEventListener('keydown', (e) => {
      // in Textfeldern normal tippen lassen (Namensfeld), nichts abfangen
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target && e.target.tagName)) return;
      if (e.code === 'AltLeft' || (e.code === 'Tab' && this.locked) || (e.code === 'Space' && this.locked)) e.preventDefault();
      // Strg wird zum Ducken gehalten: Strg+R/F/G/B/Zahl duerfen den Browser nicht neu laden bzw. Suche oeffnen
      if (this.locked && (e.ctrlKey || e.metaKey) && e.code !== 'F5' && e.code !== 'F12') e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
    });
    addEventListener('keyup', (e) => {
      this.down.delete(e.code);
      this.released.add(e.code);
      if (e.code === 'AltLeft') e.preventDefault();
    });
    addEventListener('blur', () => this._releaseAll());
    dom.addEventListener('mousedown', (e) => {
      if (!this.locked) { if (this.onClickFree) this.onClickFree(); return; }
      if (e.button === 0) { this.mouse.left = true; this.mouse.leftPressed = true; }
      if (e.button === 2) { this.mouse.right = true; this.mouse.rightPressed = true; }
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) { if (this.mouse.left) this.mouse.leftReleased = true; this.mouse.left = false; }
      if (e.button === 2) { if (this.mouse.right) this.mouse.rightReleased = true; this.mouse.right = false; }
    });
    addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      const now = performance.now(), x = e.movementX, y = e.movementY;
      // Direkt nach dem Sperren meldet der Browser manchmal einen Riesensprung: kurz nichts annehmen
      if (now < this.ignoreUntil) return;
      // Ein Ereignis fasst alles seit dem letzten zusammen. Erlaubt ist deshalb Tempo (Einheiten je ms), nicht eine feste Grenze:
      // sonst gehen bei wenig Bildern schnelle Drehungen verloren und der Blick bleibt haengen.
      const ms = Math.min(120, Math.max(8, now - (this.lastMove || 0)));
      this.lastMove = now;
      if (Math.hypot(x, y) > 250 + ms * 45) return;
      this.mouse.dx += x;
      this.mouse.dy += y;
    });
    addEventListener('wheel', (e) => { if (this.locked) { e.preventDefault(); this.mouse.wheel += Math.sign(e.deltaY); } }, { passive: false });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.dom;
      this.mouse.dx = this.mouse.dy = 0;
      this.ignoreUntil = performance.now() + 60;
      if (!this.locked) this._releaseAll();
      if (this.onLockChange) this.onLockChange(this.locked);
    });
  }

  // Fokus/Maussperre weg: alles als losgelassen melden (sonst bleibt eine Waffe im 'Abzug gedrueckt'-Zustand haengen)
  _releaseAll() {
    for (const c of this.down) this.released.add(c);
    this.down.clear();
    if (this.mouse.left) this.mouse.leftReleased = true;
    if (this.mouse.right) this.mouse.rightReleased = true;
    this.mouse.left = this.mouse.right = false;
  }

  // Rohe Mausbewegung ohne Windows-Beschleunigung; kann der Browser das nicht, normale Sperre. Laeuft schon eine, nichts tun.
  // Nach Esc verweigert Chrome die Sperre gut eine Sekunde lang: dann mehrmals nachfassen, sonst liefe das Spiel ohne Maus.
  lock() {
    this.wantLock = performance.now() + 2600;
    this._tryLock(true);
  }
  _tryLock(raw) {
    clearTimeout(this.lockT);
    if (document.pointerLockElement === this.dom || performance.now() > this.wantLock) return;
    const again = (e) => {
      if (raw && e && e.name === 'NotSupportedError') return this._tryLock(false);
      this.lockT = setTimeout(() => this._tryLock(raw), 220);
    };
    try {
      const p = raw ? this.dom.requestPointerLock({ unadjustedMovement: true }) : this.dom.requestPointerLock();
      if (p && p.catch) p.catch(again); else this.lockT = setTimeout(() => this._tryLock(raw), 400);
    } catch (e) { again(e); }
  }
  unlock() { this.wantLock = 0; clearTimeout(this.lockT); if (document.pointerLockElement) document.exitPointerLock(); }

  is(action) { return BINDINGS[action].some((c) => this.down.has(c)); }
  hit(action) { return BINDINGS[action].some((c) => this.pressed.has(c)); }
  up(action) { return BINDINGS[action].some((c) => this.released.has(c)); }

  axis() {
    return {
      x: (this.is('right') ? 1 : 0) - (this.is('left') ? 1 : 0),
      y: (this.is('forward') ? 1 : 0) - (this.is('back') ? 1 : 0),
    };
  }

  // Mausweg abholen: genau einmal, damit er nie doppelt zaehlt
  takeLook() { const m = this.mouse, r = [m.dx, m.dy]; m.dx = m.dy = 0; return r; }

  endFrame() {
    this.pressed.clear();
    this.released.clear();
    this.mouse.dx = this.mouse.dy = 0;
    this.mouse.wheel = 0;
    this.mouse.leftPressed = this.mouse.rightPressed = false;
    this.mouse.leftReleased = this.mouse.rightReleased = false;
  }
}

// Schutz vor Strg+W (und Strg+T/N/Tab), solange eine Runde laeuft.
// Das Rutschen liegt auf Strg links; wer dabei W haelt, loest im Browser Strg+W aus (Tab schliessen). Das laesst sich per
// preventDefault NICHT verhindern. Es gibt zwei echte Hilfen, beide sind hier eingebaut:
//  1) Tastensperre (navigator.keyboard.lock): die Tasten W, Strg usw. gehen dann an die Seite statt an den Browser. Chrome und Edge
//     erlauben das aber nur im Vollbild (document.fullscreenElement). Darum geht beim Rundenstart (Klick) das Vollbild an,
//     wenn die Einstellung "fullscreenLock" an ist. Esc bleibt frei (Esc lange halten beendet das Vollbild).
//  2) Rueckfrage "Seite verlassen?" (beforeunload) waehrend einer Runde: faengt Strg+W ab, falls kein Vollbild/keine Sperre da ist.
// C bleibt als zweite Taste fuers Ducken/Rutschen (siehe Input.js BINDINGS.crouch).
const KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyR', 'KeyF', 'KeyG', 'KeyB', 'KeyC', 'KeyX', 'KeyV', 'KeyT', 'KeyN', 'KeyM', 'KeyH', 'KeyJ',
  'ControlLeft', 'ShiftLeft', 'AltLeft', 'Tab', 'Space', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8'];

export const KeyGuard = {
  active: false,
  allow: false,          // true kurz vor einem gewollten Neuladen
  locked: false,
  game: null,
  _bu: null,
  _fs: null,

  // beim Betreten einer Runde aufrufen (direkt aus dem Klick heraus, sonst verweigert der Browser das Vollbild)
  start(game) {
    this.game = game;
    this.allow = false;
    if (!this.active) {
      this.active = true;
      this._bu = (e) => {
        const g = this.game;
        if (this.allow || !g || g.paused || (g.state !== 'play' && g.state !== 'dead')) return;
        e.preventDefault();
        e.returnValue = '';
        return '';
      };
      this._fs = () => { if (document.fullscreenElement) this._lockKeys(); else this._unlockKeys(); };
      addEventListener('beforeunload', this._bu);
      document.addEventListener('fullscreenchange', this._fs);
    }
    const on = game && game.settings ? game.settings.get('fullscreenLock') : true;
    if (on !== false && !document.fullscreenElement && document.documentElement.requestFullscreen) {
      try {
        const p = document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        if (p && p.then) p.then(() => this._lockKeys(), () => { /* Browser verweigert: bleibt bei der Rueckfrage */ });
      } catch (e) { /* egal */ }
    } else if (document.fullscreenElement) this._lockKeys();
  },

  stop() {
    if (this.active) {
      this.active = false;
      removeEventListener('beforeunload', this._bu);
      document.removeEventListener('fullscreenchange', this._fs);
    }
    this._unlockKeys();
    // das von uns gestartete Vollbild wieder verlassen (zurueck im Menue)
    if (document.fullscreenElement && document.exitFullscreen) { try { document.exitFullscreen().catch(() => {}); } catch (e) { /* egal */ } }
  },

  // vor location.reload() aufrufen, sonst erscheint die Rueckfrage
  allowUnload() { this.allow = true; },

  _lockKeys() {
    const k = navigator.keyboard;
    if (!k || !k.lock || this.locked) return;
    k.lock(KEYS).then(() => { this.locked = true; }, () => { /* nicht moeglich: Rueckfrage bleibt der Schutz */ });
  },
  _unlockKeys() {
    const k = navigator.keyboard;
    if (k && k.unlock && this.locked) { try { k.unlock(); } catch (e) { /* egal */ } }
    this.locked = false;
  },

  // fuer die Anzeige/den Bericht: welcher Schutz greift gerade?
  status() {
    return { vollbild: !!document.fullscreenElement, tastensperre: this.locked, rueckfrage: this.active };
  },
};

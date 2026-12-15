import './style.css';
import { Game } from './core/Game.js';

// UNREDACTED - Browser-Prototyp eines realistischen Bodycam-Shooters.
const game = new Game();
window.__game = game; // zum Nachsehen in der Browser-Konsole
game.load();

// Nur beim Entwickeln: Testbild speichern (landet in SourceArt/_tmp/shots/<name>.jpg)
if (import.meta.env.DEV) {
  window.__shot = async (name, frames = 3) => {
    for (let i = 0; i < frames; i++) game.frame();
    const url = game.engine.renderer.domElement.toDataURL('image/jpeg', 0.85);
    return (await fetch('/__shot?name=' + encodeURIComponent(name), { method: 'POST', body: url })).status;
  };
}

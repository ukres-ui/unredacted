import './style.css';
import { Game } from './core/Game.js';

// UNREDACTED - Browser-Prototyp eines realistischen Bodycam-Shooters.
const game = new Game();
window.__game = game; // zum Nachsehen in der Browser-Konsole
game.load();

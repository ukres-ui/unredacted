// Alle Karten. Server und Spiel waehlen per ID.
import * as ruine from './ruine.js';
import * as hof from './hof.js';

export const MAPS = { ruine, hof };
export const MAP_IDS = Object.keys(MAPS);
export const DEFAULT_MAP = 'ruine';
export const getMap = (id) => MAPS[id] || MAPS[DEFAULT_MAP];

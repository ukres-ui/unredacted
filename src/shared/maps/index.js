// Alle Karten. Server und Spiel waehlen per ID.
import * as ruine from './ruine.js';
import * as hof from './hof.js';
import * as bahnhof from './bahnhof.js';

export const MAPS = { ruine, hof, bahnhof };
export const MAP_IDS = Object.keys(MAPS);
export const DEFAULT_MAP = 'ruine';
export const getMap = (id) => MAPS[id] || MAPS[DEFAULT_MAP];

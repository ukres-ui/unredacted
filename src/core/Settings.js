// Einstellungen (UE: UGameUserSettings). Werden im Browser gespeichert.
import { PRESETS, detectPreset } from './Quality.js';
const KEY = 'unredacted.settings.v1';

export const DEFAULTS = {
  textureMax: 2048,      // 4096 = 4K (nur Boden), 2048 = 2K, 1024 = 1K
  renderScale: 1.0,      // Anteil der Fensteraufloesung
  autoRes: true,         // dynamische Aufloesung bei wenig Bildern pro Sekunde
  shadows: 2,            // 0 aus, 1 mittel, 2 hoch
  cameraLook: true,      // dezenter Bodycam-Look
  fov: 68,               // vertikales Sichtfeld in Grad (68 = ca. 100 Grad horizontal bei 16:9)
  sensitivity: 1.0,
  invertY: false,
  volume: 0.85,
  dot: false,            // kleiner Mittelpunkt (aus: realistischer)
  freeAim: false,        // Waffe schwenkt vor der Kamera (Bodycam-Gefuehl)
  adsSensitivity: 1.0,
  adsToggle: false,
  fullscreenLock: true,  // Runde im Vollbild mit Tastensperre: Strg+W schliesst beim Rutschen nicht den Tab
  crosshair: true,
  minimap: true,
  nameTags: true,
  hudFade: true,         // Munition und Serienbelohnungen blenden sich aus, wenn nichts passiert
  killcam: true,         // nach dem Tod die letzten Sekunden mit den Augen des Gegners
  showFps: false,
  lightVolume: false,    // Lampenlicht vorberechnet statt je Bildpunkt (Turbo, Niedrig, Mittel)
  turbo: false,          // vereinfachte Grafik (Stufen Turbo und Niedrig)
  ao: true,              // Umgebungsverdeckung (GTAO)
  hints: true,
  botLevel: 1,           // Schwierigkeit der Bots im Training: 0 leicht, 1 normal, 2 schwer, 3 Profi
  bloom: true,
  lampShadows: true,     // Lampen der Karte werfen Schatten (aus = nur Mond und Taschenlampe) 
  detail: 2,             // Einrichtung/Kleinkram: 0 nur Moebel, 1 halb, 2 alles
  preset: 'high',        // Grafikstufe low/medium/high (beim ersten Start automatisch erkannt)
};

export class Settings {
  constructor() {
    this.values = { ...DEFAULTS };
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || '{}');
      // Umstellung Runde 3: 4K-Texturen haben 4-GB-Grafikkarten ueberfordert -> einmalig auf 2K
      if (!s._v3) { if (s.textureMax === 4096) s.textureMax = 2048; s._v3 = true; }
      Object.assign(this.values, s);
      // Runde 4: Rechner einmal erkennen und passende Grafikstufe setzen (schwacher PC -> niedrig, laedt viel weniger)
      if (!s._v4) {
        const d = detectPreset();
        Object.assign(this.values, PRESETS[d.preset], { preset: d.preset, _v4: true, _gpu: d.gpu });
        try { localStorage.setItem(KEY, JSON.stringify(this.values)); } catch (e) { /* egal */ }
      }
      // Runde 6: neue Grafikstufen (Turbo) und schnellere Steuerung -> einmal neu erkennen
      if (!this.values._v6) {
        const d = detectPreset();
        Object.assign(this.values, PRESETS[d.preset], { preset: d.preset, freeAim: false, _v6: true, _gpu: d.gpu });
        try { localStorage.setItem(KEY, JSON.stringify(this.values)); } catch (e) { /* egal */ }
      }
      // Potato wurde frueher zu schnell gewaehlt (Figuren sahen aus wie Knaeuel): wer eine echte Grafik hat, startet einmal wieder auf Niedrig
      // und kleine Grafikkarten wechseln einmal von Mittel/Hoch auf Niedrig (fluessig vor schoen, in den Einstellungen aenderbar)
      if (this.values._v7 !== 2) {
        this.values._v7 = 2;
        const d = detectPreset();
        if (d.preset === 'low' && (this.values.preset === 'medium' || this.values.preset === 'high')) Object.assign(this.values, PRESETS.low, { preset: 'low' });
        if (this.values.preset === 'turbo') { const p = d.preset === 'turbo' ? 'turbo' : 'low'; Object.assign(this.values, PRESETS[p], { preset: p }); }
        try { localStorage.setItem(KEY, JSON.stringify(this.values)); } catch (e) { /* egal */ }
      }
      // kaputte/manipulierte Werte abfangen (renderScale 0 oder fov 0 wuerden das Bild zerstoeren)
      const clamp = (k, lo, hi) => { const v = this.values[k]; if (typeof v !== 'number' || !Number.isFinite(v)) this.values[k] = DEFAULTS[k]; else this.values[k] = Math.min(hi, Math.max(lo, v)); };
      if ('renderScale' in DEFAULTS) clamp('renderScale', 0.3, 1.5);
      if ('fov' in DEFAULTS) clamp('fov', 50, 110);
      if ('volume' in DEFAULTS) clamp('volume', 0, 1);
    } catch (e) { /* egal */ }
    // Testwerkzeug (tools/bench_weak_pc.mjs) kann eine Stufe erzwingen
    const f = typeof window !== 'undefined' && window.__forcePreset;
    if (f && PRESETS[f]) Object.assign(this.values, PRESETS[f], { preset: f });
    this.listeners = [];
  }
  get(k) { return this.values[k]; }
  set(k, v) {
    this.values[k] = v;
    try { localStorage.setItem(KEY, JSON.stringify(this.values)); } catch (e) { /* egal */ }
    for (const f of this.listeners) f(k, v);
  }
  onChange(f) { this.listeners.push(f); }
  // ganze Grafikstufe setzen (wirkt nach Neuladen)
  applyPreset(p) {
    if (!PRESETS[p]) return;
    for (const [k, v] of Object.entries(PRESETS[p])) this.values[k] = v;
    this.set('preset', p);
  }
}

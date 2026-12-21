// Grafikstufen und automatische Erkennung des Rechners.
// Beim ersten Start wird geschaut, welche Grafik der Browser meldet (Name der Grafikkarte, Kerne, Speicher).
// Unbekannt oder schwach -> lieber "niedrig": das Spiel soll auf jedem PC laufen, Waffen bleiben trotzdem scharf.

export const PRESETS = {
  // "Potato-Modus": gar keine Grafikkarte (der Prozessor malt das Bild), siehe src/render/Turbo.js. Nur Notloesung.
  turbo: { turbo: true, lightVolume: true, textureMax: 1024, renderScale: 0.72, shadows: 0, lampShadows: false, ao: false, bloom: false, detail: 0, autoRes: true },
  // Laptop mit einfacher eingebauter Grafik, alter PC, Handy: gleiche Technik, aber mit Relief, Glanz und Pfuetzen,
  // voller Schaerfe und Kantenglaettung: soll gut aussehen
  low: { turbo: true, lightVolume: true, textureMax: 1024, renderScale: 0.9, shadows: 0, lampShadows: false, ao: false, bloom: false, detail: 0, autoRes: true },
  // eingebaute Grafik der neueren Art (Intel Iris Xe, AMD Radeon Graphics, Apple M)
  medium: { turbo: false, lightVolume: true, textureMax: 1024, renderScale: 0.85, shadows: 1, lampShadows: false, ao: false, bloom: true, detail: 1, autoRes: true },
  // eigene Grafikkarte (NVIDIA RTX/GTX, AMD RX, Arc)
  high: { turbo: false, lightVolume: true, textureMax: 2048, renderScale: 1.0, shadows: 2, lampShadows: false, ao: true, bloom: true, detail: 2, autoRes: true },
};
export const PRESET_ORDER = ['turbo', 'low', 'medium', 'high'];
export const PRESET_NAME = { turbo: 'Potato-Modus (Notlösung für PCs ohne Grafikkarte)', low: 'Niedrig (schnell und trotzdem schön)', medium: 'Mittel', high: 'Hoch (eigene Grafikkarte)' };

// Name der Grafik, wie der Browser sie meldet (z. B. "ANGLE (NVIDIA, NVIDIA GeForce RTX 3050 ...)")
export function gpuName() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return String(name || '');
  } catch (e) { return ''; }
}

// PC ohne eigene Grafikkarte (Intel, AMD-Prozessorgrafik, Handy): "Niedrig" rechnet dort einen sparsameren Shader und weniger Bildpunkte.
// Zum Ausprobieren auf jedem PC: Adresse mit ?schwach
let weak = null;
export function weakGpu() {
  if (weak !== null) return weak;
  if (typeof location !== 'undefined' && /[?&]schwach\b/.test(location.search)) return (weak = true);
  const g = gpuName().toLowerCase();
  return (weak = !g || (/intel|uhd|hd graphics|iris|vega|radeon\(tm\)( \w+)? graphics|radeon graphics|mali|adreno|powervr|basic|swiftshader|llvmpipe/.test(g) && !/arc/.test(g)));
}

// Laptops mit zwei Grafikkarten: Firefox nimmt unter Windows die sparsame, Chrome und Edge die starke. Dann lohnt sich ein Hinweis.
export function weakBrowserHint() {
  const ua = navigator.userAgent;
  return /firefox/i.test(ua) && /windows/i.test(ua) && /intel|radeon\(tm\) graphics|vega|microsoft basic/i.test(gpuName());
}

export function detectPreset() {
  const g = gpuName().toLowerCase();
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 8;            // nur Chrome/Edge, gerundet, max. 8
  const mobile = /android|iphone|ipad|mobile/i.test(navigator.userAgent);
  let p = 'low';                                        // unbekannt -> sicher ist sicher
  if (!g || /swiftshader|llvmpipe|software|basic render|microsoft basic|mesa offscreen/.test(g)) p = 'turbo';
  else if (mobile || /mali|adreno|powervr|apple gpu/.test(g)) p = 'low';
  else if (/rtx [23]050|gtx (9|10|16)[05]0|\bmx ?\d{3}/.test(g)) p = 'low';             // kleine Grafikkarten (oft Laptop, 4 GB): gemessen auf RTX 3050 Laptop: Mittel etwa 29, Niedrig 74 bis 80 Bilder je Sekunde
  else if (/rtx|gtx [1-9]\d{2,3}|quadro|radeon rx|rx [5-9]\d{3}|radeon pro|arc a|arc\(tm\)|titan/.test(g)) p = 'high';
  else if (/apple m\d/.test(g)) p = 'medium';
  else if (/iris xe|iris\(r\) xe|radeon\(tm\) (graphics|7\d0m|8\d0m)|radeon graphics|vega/.test(g)) p = 'low';
  else if (/intel|uhd|hd graphics/.test(g)) p = 'low';
  else if (/nvidia|geforce/.test(g)) p = 'medium';      // ältere oder unbekannte NVIDIA
  if (p !== 'low' && p !== 'turbo' && (cores <= 2 || mem <= 2)) p = 'low';
  if (p === 'high' && (cores <= 4 || mem <= 4)) p = 'medium';
  return { preset: p, gpu: gpuName() };
}

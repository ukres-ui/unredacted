import W from '../data/weapons.json';

// Schussklang je Waffe aus den vorhandenen Aufnahmen: Hauptton mit eigener Tonhöhe + Zusatzschichten (Wumms, Knall).
// Profil steht in weapons.json unter sounds: { shot, rate, layer:[{name,rate,volume,lowpass}], supp:{shot?,rate,volume,lowpass} }.
// Mit Schalldämpfer wird nur der gedämpfte Hauptton gespielt. pos = Weltposition (andere Spieler) oder leer (eigener Schuss).
export function playShot(audio, id, { pos = null, supp = false, indoor = 0, volume = 1, maxDist } = {}) {
  const d = W[id];
  if (!d || !d.sounds) return;
  const S = d.sounds;
  const sp = supp && S.supp ? S.supp : null;
  const reverb = 0.55 + indoor * 0.35;
  const base = { pitch: 0.04, reverb };
  if (pos) { base.pos = pos; base.maxDist = maxDist ?? (sp ? 55 : 150); }
  audio.play(sp && sp.shot ? sp.shot : S.shot, { ...base, volume: volume * (sp ? sp.volume : 1), rate: sp ? sp.rate : (S.rate ?? 1), ...(sp && sp.lowpass ? { lowpass: sp.lowpass } : {}) });
  if (sp) return;
  for (const L of S.layer || []) audio.play(L.name, { ...base, pitch: 0.05, volume: volume * L.volume, rate: L.rate, ...(L.lowpass ? { lowpass: L.lowpass } : {}) });
}

// Klang beim Nachladen: 'ak' oder 'g17' (Aufnahmen vorhanden)
export const reloadSet = (id) => (W[id] && W[id].sounds && W[id].sounds.reload) || 'ak';

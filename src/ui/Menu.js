import { CONTROLS } from './Hud.js';
import { fetchRooms } from '../net/Net.js';
import { getMap } from '../shared/maps/index.js';

// Titel, Pause, Tod und Unterseiten (Steuerung, Einstellungen, Quellen).
const $ = (id) => document.getElementById(id);

const CREDITS = `
<h3>WAFFEN UND ANIMATIONEN (Sketchfab, CC-BY 4.0)</h3>
<table>
<tr><td>Glock 17 Gen 5 + Olight PL-2</td><td>haoliu95</td></tr>
<tr><td>FPS-Animationen Pistole + AK-74M (Rig, Animation)</td><td>ccransh</td></tr>
<tr><td>Ego-Arme</td><td>bumstrum (DJMaesen)</td></tr>
<tr><td>AK-74M Modell</td><td>creationwasteland</td></tr>
<tr><td>Springfield XD (ersetzt durch Glock)</td><td>raimeiyonke</td></tr>
<tr><td>Messer mit Animation</td><td>bumstrum</td></tr>
<tr><td>M67 Granate</td><td>Firewarden</td></tr>
</table>
<h3>FIGUREN (Sketchfab, CC-BY 4.0) + BEWEGUNGEN (CC0)</h3>
<table>
<tr><td>S.W.A.T. Operator, FSB Operator</td><td>jeandiz</td></tr>
<tr><td>Universal Animation Library 1 + 2</td><td>Quaternius (CC0)</td></tr>
</table>
<h3>WELT</h3>
<table>
<tr><td>Container (rostig)</td><td>sousinho (CC-BY)</td></tr>
<tr><td>Betonsperre (Scan)</td><td>widthRider (CC-BY)</td></tr>
<tr><td>Betonrohr</td><td>ahmagh2e (CC-BY)</td></tr>
<tr><td>Sandsack-Barriere</td><td>G4AGamingLabs (CC-BY)</td></tr>
<tr><td>Holzkiste auf Palette</td><td>sergei_8888 (CC-BY)</td></tr>
<tr><td>Texturen, Himmel, Requisiten, Buesche, Baeume, Auto, Bett, Schreibtisch, Spruehdosen, Rolltor, Lampen</td><td>Poly Haven (CC0)</td></tr>
<tr><td>Graffiti-Bilder</td><td>selbst erzeugt (Dunkelkammer, lokal)</td></tr>
</table>
<h3>TON</h3>
<p>Alle Geraeusche: freesound.org, Lizenz CC0 (u. a. serøutōnin--deprivəd, qubodup, unfa, florianreichelt, morganpurkis, GrayJoy, Kinoton, Nox_Sound, leonelmail). Raumhall: Tim_Verberne, newlocknew (CC0). Vollstaendige Liste: CREDITS.md</p>
<h3>TECHNIK</h3>
<p>three.js (MIT), Rapier (Apache 2.0), Vite (MIT), Cloudflare Workers + Durable Objects (Server)</p>`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class Menu {
  constructor(game) {
    this.game = game;
    this.panelBack = null;
    $('btn-refresh').onclick = () => this.refresh();
    $('btn-offline').onclick = () => this.join(`offline:rounds:${this.game.level ? this.game.level.mapId : 'ruine'}`);
    $('btn-controls').onclick = () => this.panel('STEUERUNG', this.controlsHtml(), 'menu');
    $('btn-settings').onclick = () => this.settings('menu');
    $('btn-credits').onclick = () => this.panel('QUELLEN UND LIZENZEN', CREDITS, 'menu');
    $('btn-resume').onclick = () => game.resume();
    $('btn-team').onclick = () => {
      if (!game.mode || !game.mode.teams) return;
      game.net.send({ t: 'team', team: game.myTeam === 'A' ? 'B' : 'A' });
      game.resume();
    };
    $('btn-leave').onclick = () => { game.paused = false; game.leave(); };
    $('btn-pcontrols').onclick = () => this.panel('STEUERUNG', this.controlsHtml(), 'pause');
    $('btn-psettings').onclick = () => this.settings('pause');
    $('btn-back').onclick = () => { $('panel').classList.add('hidden'); $(this.panelBack).classList.remove('hidden'); };
    const nm = $('name');
    nm.value = localStorage.getItem('unredacted.name') || 'Spieler' + Math.floor(100 + Math.random() * 900);
    nm.onchange = () => localStorage.setItem('unredacted.name', nm.value.trim().slice(0, 16));
    this.list = [];
  }

  async refresh() {
    $('lobby-status').textContent = 'Suche Server …';
    const r = await fetchRooms();
    this.online = r.online;
    this.list = r.list;
    const box = $('servers');
    box.innerHTML = r.list.map((s) => {
      const full = s.players >= s.max;
      return `<button class="srv" data-id="${esc(s.id)}" data-mode="${esc(s.mode)}" data-map="${esc(s.map || 'ruine')}" ${full ? 'disabled' : ''}>
        <span class="sn">${esc(s.name.toUpperCase())}</span><span class="sm">${esc((s.modeName || s.mode).toUpperCase())}<br><i>${esc(getMap(s.map).NAME.toUpperCase())}</i></span>
        <span class="sp">${r.online ? `${s.players} SPIELER · ${s.bots || 0} BOTS` : 'OFFLINE MIT BOTS'}</span></button>`;
    }).join('');
    box.querySelectorAll('.srv').forEach((b) => { b.onclick = () => this.join(r.online ? b.dataset.id : `offline:${b.dataset.mode}:${b.dataset.map}`); });
    $('lobby-status').textContent = r.online ? 'Server auswaehlen. Leere Plaetze fuellen Bots auf.'
      : 'Kein Online-Server erreichbar - du spielst im Browser gegen Bots (gleiche Regeln, gleiche Karte).';
  }

  join(server) {
    const nm = $('name').value.trim().slice(0, 16) || 'Spieler';
    localStorage.setItem('unredacted.name', nm);
    this.game.join(server, nm);
  }

  status(t) { $('lobby-status').textContent = t; }

  progress(f, label) {
    $('load-fill').style.width = `${Math.round(f * 100)}%`;
    if (label) $('load-label').textContent = label;
  }
  ready() {
    $('load-wrap').classList.add('hidden');
    $('lobby').classList.remove('hidden');
    this.refresh();
  }
  error(msg) { $('load-label').textContent = 'Fehler beim Laden: ' + msg; }

  show(id) { for (const s of ['menu', 'pause', 'dead', 'panel']) $(s).classList.toggle('hidden', s !== id); }
  hideAll() { this.show('__none__'); }

  controlsHtml() {
    return '<table>' + CONTROLS.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('') + '</table>'
      + '<p class="note">Tipp: Ueberklettern klappt, wenn du auf ein Hindernis bis ca. 1,35 m Hoehe zulaeufst und Leertaste drueckst. Rutschen: sprinten und dann C.</p>';
  }

  panel(title, html, back) {
    this.panelBack = back;
    $('panel-title').textContent = title;
    $('panel-body').innerHTML = html;
    this.show('panel');
  }

  settings(back) {
    const s = this.game.settings;
    const rows = [
      ['textureMax', 'Texturqualitaet', 'select', [[4096, '4K Boden (viel Grafikspeicher)'], [2048, '2K (empfohlen)'], [1024, '1K (schwache Grafik)']], 'wirkt nach Neustart'],
      ['renderScale', 'Render-Aufloesung', 'range', [0.5, 1, 0.05], (v) => `${Math.round(v * 100)} %`],
      ['autoRes', 'Aufloesung automatisch senken, wenn es ruckelt', 'check'],
      ['shadows', 'Schatten', 'select', [[0, 'aus'], [1, 'mittel'], [2, 'hoch']], 'wirkt nach Neustart'],
      ['ao', 'Umgebungsverdeckung (realistische Schatten in Ecken, wirkt nach Neustart)', 'check'],
      ['cameraLook', 'Bodycam-Look (dezent)', 'check'],
      ['fov', 'Sichtfeld (vertikal)', 'range', [55, 80, 1], (v) => `${v}°`],
      ['sensitivity', 'Mausempfindlichkeit', 'range', [0.3, 2.5, 0.05], (v) => v.toFixed(2)],
      ['invertY', 'Maus Y umkehren', 'check'],
      ['volume', 'Lautstaerke', 'range', [0, 1, 0.01], (v) => `${Math.round(v * 100)} %`],
      ['dot', 'Mittelpunkt anzeigen (Hilfe, nicht realistisch)', 'check'],
      ['freeAim', 'Freies Zielen (Waffe schwenkt etwas vor der Kamera)', 'check'],
      ['hints', 'Hilfe beim Start anzeigen', 'check'],
    ];
    let html = '';
    for (const [k, label, type, opt, fmt] of rows) {
      const v = s.get(k);
      if (type === 'select') html += `<div class="row"><label>${label}</label><select data-k="${k}">${opt.map(([val, t]) => `<option value="${val}" ${val == v ? 'selected' : ''}>${t}</option>`).join('')}</select>${fmt ? `<span class="val">${fmt}</span>` : ''}</div>`;
      if (type === 'range') html += `<div class="row"><label>${label}</label><input type="range" data-k="${k}" min="${opt[0]}" max="${opt[1]}" step="${opt[2]}" value="${v}"><span class="val" data-v="${k}">${fmt(v)}</span></div>`;
      if (type === 'check') html += `<div class="row"><label>${label}</label><input type="checkbox" data-k="${k}" ${v ? 'checked' : ''}></div>`;
    }
    this.panel('EINSTELLUNGEN', html, back);
    const body = $('panel-body');
    body.querySelectorAll('[data-k]').forEach((el) => {
      const k = el.dataset.k;
      const row = rows.find((r) => r[0] === k);
      el.oninput = el.onchange = () => {
        let v = el.type === 'checkbox' ? el.checked : Number(el.value);
        s.set(k, v);
        const vs = body.querySelector(`[data-v="${k}"]`);
        if (vs && typeof row[4] === 'function') vs.textContent = row[4](v);
      };
    });
  }
}

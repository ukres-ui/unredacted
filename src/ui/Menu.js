import { CONTROLS } from './Hud.js';
import { fetchRooms, privateRoomId, newRoomCode, inviteLink, roomStatus } from '../net/Net.js';
import { getMap } from '../shared/maps/index.js';
import { SERVERS } from '../shared/Room.js';
import { PRESET_NAME, detectPreset } from '../core/Quality.js';
import { DEFAULTS } from '../core/Settings.js';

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
    $('btn-friends').onclick = () => this.friends();
    $('btn-guide').onclick = () => window.open('anleitung.html', '_blank');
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
    this.note = '';          // dauerhafte Meldung (z. B. Verbindung verloren), bleibt nach dem Aktualisieren stehen
    this.base = '';
    this.refreshing = 0;
    this.joining = false;
    // solange noch geladen wird, gibt es nichts zu starten
    $('btn-refresh').disabled = true;
    $('btn-offline').disabled = true;
  }

  async refresh() {
    const my = ++this.refreshing;
    $('btn-refresh').disabled = true;
    this._show('Suche Server …');
    const r = await fetchRooms();
    if (my !== this.refreshing) return;     // eine neuere Suche läuft schon
    $('btn-refresh').disabled = false;
    this.online = r.online;
    this.list = r.list;
    const box = $('servers');
    box.innerHTML = r.list.map((s) => {
      const full = s.players >= s.max;
      return `<button class="srv" data-id="${esc(s.id)}" data-mode="${esc(s.mode)}" data-map="${esc(s.map || 'ruine')}" ${full ? 'disabled' : ''}>
        <span class="sn">${esc(s.name.toUpperCase())}</span><span class="sm">${esc((s.modeName || s.mode).toUpperCase())}<br><i>${esc(getMap(s.map).NAME.toUpperCase())}</i></span>
        <span class="sp">${full ? 'VOLL' : SERVERS.find((x) => x.id === s.id)?.bots === false ? (r.online ? `${s.players} SPIELER · OHNE BOTS` : 'NUR ONLINE · OHNE BOTS') : r.online ? `${s.players} SPIELER · ${s.bots || 0} BOTS` : 'OFFLINE MIT BOTS'}</span></button>`;
    }).join('');
    box.querySelectorAll('.srv').forEach((b) => {
      const nb = SERVERS.find((x) => x.id === b.dataset.id)?.bots === false;
      if (nb) b.classList.add('nobots');
      b.onclick = () => {
        if (nb && !r.online) { this._show('Server ohne Bots gehen nur online. Der Online-Server ist gerade nicht erreichbar.', true); return; }
        this.join(r.online ? b.dataset.id : `offline:${b.dataset.mode}:${b.dataset.map}`);
      };
    });
    this.base = r.online ? 'Server wählen. Server 1–4 füllen leere Plätze mit Bots auf, Server 5–8 sind nur für echte Spieler (ohne Bots).'
      : 'Online-Server gerade nicht erreichbar. Du kannst trotzdem gegen Bots spielen (gleiche Regeln, gleiche Karte), oder oben „SERVER AKTUALISIEREN“ probieren.';
    this._show(this.base, !r.online);
    $('btn-friends').disabled = false;
    this._invite();
  }

  // zeigt Meldung (mit dauerhafter Notiz davor, falls vorhanden)
  _show(t, warn) {
    const el = $('lobby-status');
    el.textContent = this.note && t !== this.note ? `${this.note} ${t}` : t;
    el.classList.toggle('err', !!warn || !!this.note);
  }

  // Einladung aus dem Link (?room=abcde&mode=rounds&map=hof): grosser Beitreten-Knopf ueber der Serverliste
  _invite() {
    const q = new URLSearchParams(location.search);
    const code = (q.get('room') || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const box = $('invite');
    if (!code) { box.classList.add('hidden'); return; }
    const mode = q.get('mode') || 'rounds', map = q.get('map') || 'ruine', bots = q.get('bots') === '1';
    const modeName = { rounds: 'Team-Runden', tdm: 'Team-Deathmatch', ffa: 'Jeder gegen jeden' }[mode] || mode;
    box.innerHTML = `<div class="iv-t">EINLADUNG IN RAUM <b>${esc(code.toUpperCase())}</b></div>
      <div class="iv-s">${esc(modeName)} · ${esc(getMap(map).NAME)} · ${bots ? 'mit Bots' : 'ohne Bots'} · <span id="iv-n">…</span></div>
      <button id="btn-invite">RAUM ${esc(code.toUpperCase())} BEITRETEN</button>`;
    box.classList.remove('hidden');
    $('btn-invite').onclick = () => {
      if (!this.online) { this._show('Der Online-Server ist gerade nicht erreichbar. Später nochmal versuchen.', true); return; }
      this.join(privateRoomId(code, mode, map, bots));
    };
    roomStatus(code, mode, map, bots).then((st) => { const n = $('iv-n'); if (n) n.textContent = st ? `${st.players} von ${st.max} Spielern drin` : 'Server nicht erreichbar'; });
  }

  // Privaten Raum anlegen: Modus, Karte, Bots waehlen -> Link zum Teilen
  friends() {
    const html = `<p>Du machst einen eigenen Raum auf. Nur wer den Link hat, kommt rein. Ohne Bots spielt ihr nur unter euch (bis 10 bzw. 12 Leute).</p>
      <div class="row"><label>Spielmodus</label><select id="fr-mode"><option value="tdm">Team-Deathmatch (Wiederbeleben)</option><option value="rounds">Team-Runden (ein Leben, Ziele A/B)</option><option value="ffa">Jeder gegen jeden</option></select></div>
      <div class="row"><label>Karte</label><select id="fr-map"><option value="hof">Der Hinterhof</option><option value="ruine">Die Ruine</option></select></div>
      <div class="row"><label>Leere Plätze mit Bots auffüllen</label><input type="checkbox" id="fr-bots"></div>
      <div class="buttons"><button id="fr-make">RAUM ERSTELLEN</button></div>
      <div id="fr-out"></div>`;
    this.panel('MIT FREUNDEN SPIELEN', html, 'menu');
    $('fr-make').onclick = () => {
      if (!this.online) { $('fr-out').innerHTML = '<p class="note">Kein Online-Server erreichbar. Private Räume gehen nur, wenn der Cloudflare-Server läuft (siehe Anleitung).</p>'; return; }
      const code = newRoomCode(), mode = $('fr-mode').value, map = $('fr-map').value, bots = $('fr-bots').checked;
      const link = inviteLink(code, mode, map, bots);
      $('fr-out').innerHTML = `<p>Raum <b>${code.toUpperCase()}</b> ist bereit. Schick diesen Link an deine Freunde (WhatsApp, Discord …):</p>
        <div class="row"><input id="fr-link" readonly value="${esc(link)}"></div>
        <div class="buttons"><button id="fr-copy">LINK KOPIEREN</button><button id="fr-join">JETZT BEITRETEN</button></div>`;
      $('fr-copy').onclick = async () => {
        try { await navigator.clipboard.writeText(link); } catch (e) { $('fr-link').select(); document.execCommand('copy'); }
        $('fr-copy').textContent = 'KOPIERT ✓';
      };
      $('fr-join').onclick = () => { history.replaceState(null, '', link); this.join(privateRoomId(code, mode, map, bots)); };
    };
  }

  async join(server) {
    if (this.joining) return;
    this.joining = true;
    this.note = '';
    const nm = $('name').value.trim().slice(0, 16) || 'Spieler';
    localStorage.setItem('unredacted.name', nm);
    document.querySelectorAll('#servers .srv, #btn-offline').forEach((b) => { b.disabled = true; });
    try { await this.game.join(server, nm); } finally {
      this.joining = false;
      $('btn-offline').disabled = false;
      document.querySelectorAll('#servers .srv').forEach((b) => { b.disabled = false; });
    }
  }

  // Meldungen aus Game.js; Fehler werden auf Deutsch erklärt und bleiben nach dem Aktualisieren stehen
  status(t) {
    if (/^Fehler: /.test(t)) {
      const why = t.slice(8);
      let msg;
      if (/Verbindung fehlgeschlagen|Failed|NetworkError/i.test(why)) msg = 'Server nicht erreichbar. Er ist vielleicht gerade aus oder überlastet. Probier es später noch einmal oder übe offline gegen Bots.';
      else if (/antwortet nicht|timeout/i.test(why)) msg = 'Der Server antwortet nicht (Zeitüberschreitung). Probier einen anderen Server oder übe offline gegen Bots.';
      else msg = `Beitritt nicht möglich: ${why}`;
      this.note = msg;
      this._show(msg, true);
    } else if (/verloren/.test(t)) {
      this.note = 'Verbindung zum Server verloren, du bist zurück im Menü.';
      this._show(this.note, true);
    } else {
      if (/^(Verbinde|Lade Karte)/.test(t)) this.note = '';
      this._show(t, false);
    }
  }

  progress(f, label) {
    $('load-fill').style.width = `${Math.round(f * 100)}%`;
    if (label) $('load-label').textContent = label;
  }
  ready() {
    $('btn-offline').disabled = false;
    $('load-wrap').classList.add('hidden');
    $('lobby').classList.remove('hidden');
    this.refresh();
  }
  error(msg) {
    $('load-label').textContent = `Fehler beim Laden: ${msg}. Seite neu laden (F5). Hilft das nicht, Grafik-Einstellungen senken oder anderen Browser probieren.`;
    $('load-label').classList.add('err');
  }

  show(id) {
    for (const s of ['menu', 'pause', 'panel']) $(s).classList.toggle('hidden', s !== id);
    // Team wechseln gibt es nur in Team-Modi
    if (id === 'pause') $('btn-team').classList.toggle('hidden', !(this.game.mode && this.game.mode.teams));
  }
  hideAll() { this.show('__none__'); }

  controlsHtml() {
    return '<table>' + CONTROLS.map(([k, v]) => `<tr><td><kbd>${esc(k)}</kbd></td><td>${esc(v)}</td></tr>`).join('') + '</table>'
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
    const RESTART = 'Wirkt nach Neuladen der Seite';
    // [Schlüssel, Beschriftung, Typ, Optionen, Anzeige-Funktion, Erklärung]
    const groups = [
      ['BILD', [
        ['preset', 'Grafikstufe', 'select', [['low', PRESET_NAME.low], ['medium', PRESET_NAME.medium], ['high', PRESET_NAME.high]], null, 'Stellt alles darunter passend ein. ' + RESTART],
        ['detail', 'Einrichtung in Räumen', 'select', [[0, 'wenig (lädt schneller)'], [1, 'mittel'], [2, 'voll']], null, RESTART],
        ['bloom', 'Leuchten um Lampen', 'check', null, null, RESTART],
        ['textureMax', 'Texturqualität', 'select', [[4096, '4K Boden (viel Grafikspeicher)'], [2048, '2K (empfohlen)'], [1024, '1K (schwache Grafik)']], null, RESTART],
        ['shadows', 'Schatten', 'select', [[0, 'aus'], [1, 'mittel'], [2, 'hoch']], null, RESTART],
        ['ao', 'Weiche Schatten in Ecken (Umgebungsverdeckung)', 'check', null, null, RESTART + ', kostet Leistung'],
        ['renderScale', 'Render-Auflösung', 'range', [0.5, 1, 0.05], (v) => `${Math.round(v * 100)} %`, 'Niedriger = schneller, aber unschärfer'],
        ['autoRes', 'Auflösung automatisch senken, wenn es ruckelt', 'check'],
        ['cameraLook', 'Bodycam-Look (Zeitstempel, Rauschen, Randunschärfe)', 'check'],
        ['fov', 'Sichtfeld (vertikal)', 'range', [55, 80, 1], (v) => `${v}°`, '68° entspricht etwa 100° horizontal bei 16:9'],
      ]],
      ['STEUERUNG', [
        ['sensitivity', 'Mausempfindlichkeit', 'range', [0.3, 2.5, 0.05], (v) => v.toFixed(2)],
        ['invertY', 'Maus Y umkehren', 'check'],
        ['freeAim', 'Freies Zielen (Waffe schwenkt etwas vor der Kamera)', 'check'],
      ]],
      ['TON', [
        ['volume', 'Lautstärke', 'range', [0, 1, 0.01], (v) => `${Math.round(v * 100)} %`],
      ]],
      ['ANZEIGE', [
        ['dot', 'Mittelpunkt anzeigen (Zielhilfe, weniger realistisch)', 'check'],
        ['hints', 'Tastenhilfe nach dem Start kurz einblenden', 'check', null, null, 'Mit H jederzeit ein- und ausschaltbar'],
      ]],
    ];
    const rows = groups.flatMap((g) => g[1]);
    const ctl = (r) => {
      const [k, , type, opt, fmt] = r;
      const v = s.get(k);
      if (type === 'select') return `<select data-k="${k}">${opt.map(([val, t]) => `<option value="${val}" ${val == v ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
      if (type === 'range') return `<input type="range" data-k="${k}" min="${opt[0]}" max="${opt[1]}" step="${opt[2]}" value="${v}"><span class="val" data-v="${k}">${fmt(v)}</span>`;
      return `<input type="checkbox" data-k="${k}" ${v ? 'checked' : ''}>`;
    };
    let html = '';
    for (const [title, list] of groups) {
      html += `<h3>${title}</h3>`;
      for (const r of list) html += `<div class="row"><label>${r[1]}${r[5] ? `<small>${r[5]}</small>` : ''}</label>${ctl(r)}</div>`;
    }
    html += '<div class="buttons"><button id="btn-defaults">AUF STANDARD ZURÜCKSETZEN</button></div>';
    this.panel('EINSTELLUNGEN', html, back);
    const body = $('panel-body');
    body.querySelectorAll('[data-k]').forEach((el) => {
      const k = el.dataset.k;
      const row = rows.find((r) => r[0] === k);
      el.oninput = el.onchange = () => {
        if (k === 'preset') { s.applyPreset(el.value); this.settings(back); return; }
        const v = el.type === 'checkbox' ? el.checked : Number(el.value);
        s.set(k, v);
        const vs = body.querySelector(`[data-v="${k}"]`);
        if (vs && typeof row[4] === 'function') vs.textContent = row[4](v);
      };
    });
    $('btn-defaults').onclick = () => {
      for (const r of rows) s.set(r[0], DEFAULTS[r[0]]);
      s.applyPreset(detectPreset().preset);      // Grafik passend zu diesem Rechner
      this.settings(back);
    };
  }
}

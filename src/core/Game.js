import * as THREE from 'three';
import { PRESET_ORDER, PRESET_NAME } from './Quality.js';
import { Settings } from './Settings.js';
import { Engine } from './Engine.js';
import { Input } from './Input.js';
import { KeyGuard } from './KeyGuard.js';
import { Assets } from './Assets.js';
import { Physics } from './Physics.js';
import { AudioSystem } from '../audio/AudioSystem.js';
import { Level } from '../world/Level.js';
import { Player } from '../player/Player.js';
import { PlayerBody } from '../player/PlayerBody.js';
import { Effects } from '../fx/Effects.js';
import { WeaponManager } from '../weapons/WeaponManager.js';
import { GrenadeSystem } from '../weapons/Grenade.js';
import { Flashlight } from '../weapons/Flashlight.js';
import { Hud } from '../ui/Hud.js';
import { Menu } from '../ui/Menu.js';
import WD from '../data/weapons.json' with { type: 'json' };
import { MenuScene } from '../ui/MenuScene.js';
import { KillCam } from '../net/KillCam.js';
import { MapView } from '../ui/MapView.js';
import { AirDust } from '../fx/AirDust.js';
import { Occlusion } from '../render/Occlusion.js';
import { Turbo } from '../render/Turbo.js';
import { Progress } from './Progress.js';
import { NameTags } from '../ui/NameTags.js';
import { DroneSystem } from '../weapons/Drone.js';
import { GearSystem } from '../weapons/GearSystem.js';
import { DRONE_FLAG } from '../shared/drones.js';
import { Net } from '../net/Net.js';
import { Avatars } from '../net/Avatars.js';
import { FINISHES } from '../shared/cosmetics.js';
import { MODES, WEAPON_IDS, TEAM_NAME, PLAYER_COLORS } from '../shared/Room.js';
import { getMap } from '../shared/maps/index.js';

// Spielablauf fuer den Mehrspieler: Laden, Serverwahl, Spawnen, Sterben, Zuschauen, Runden.
// Der Server (Cloudflare oder Offline im Browser) entscheidet ueber Leben, Tod und Punkte.

const _e = new THREE.Euler(0, 0, 0, 'YXZ');

export class Game {
  constructor() {
    this.settings = new Settings();
    this.engine = new Engine(document.getElementById('app'), this.settings);
    this.engine.onContextLost = () => this.onContextLost();
    this.input = new Input(this.engine.renderer.domElement);
    this.assets = new Assets(this.engine.renderer, this.settings.get('textureMax'), this.settings.get('turbo'));
    this.physics = new Physics();
    this.audio = new AudioSystem();
    this.audio.volume = this.settings.get('volume');
    this.progress = new Progress();
    this.net = new Net(this);
    this.menu = new Menu(this);
    this.hud = new Hud(this);
    this.state = 'loading';
    this.hitStopUntil = 0;
    this.time = 0;
    this.last = performance.now();
    this.menuT = 0;
    this.myTeam = null;
    this.mode = null;
    this.spec = null;
    this.settings.onChange((k, v) => { if (k === 'volume') this.audio.setVolume(v); });
    // Klick ins Bild holt die Maus immer zurueck, falls die Sperre einmal fehlt
    this.input.onClickFree = () => { if ((this.state === 'play' || this.state === 'dead') && !this.paused) this.input.lock(); };
    this.input.onLockChange = (locked) => { if (!locked && (this.state === 'play' || this.state === 'dead') && !this.paused) this.pause(); };
    // XP: Levelaufstieg und Freischaltungen einblenden, Ausruestung nach dem Aendern beim naechsten Leben uebernehmen
    this.streak = 0;
    let ups = [];
    this.progress.on((ev, d) => {
      if (ev === 'unlock') ups.push(d);
      if (ev === 'level') { const l = d && d.level ? d.level : this.progress.level; const u = ups; ups = []; this.hud.levelUp?.(l, u); }
      if (ev === 'loadout') this._loadoutDirty = true;
      if (ev === 'outfit') this.net?.send({ t: 'of', o: this.progress.outfitCode });     // Cosmetics: Outfit geaendert -> andere sehen es
    });
    this._netHandlers();
    // Menue-Klaenge: der Browser erlaubt Ton erst nach der ersten Eingabe
    addEventListener('pointerdown', () => this.audio.resume(), { once: true });
  }

  async load() {
    const report = () => {
      const a = this.assets.total ? this.assets.done / this.assets.total : 0;
      const s = this.audioTotal ? this.audioDone / this.audioTotal : 0;
      this.menu.progress(a * 0.75 + s * 0.25);
    };
    this.assets.onProgress = () => report();
    try {
      await this.physics.init();
      this.audioDone = 0;
      this.audioTotal = 152;
      const audioP = this.audio.load(new URL('assets/audio/', document.baseURI).href, () => { this.audioDone++; report(); });
      // Karte: aus dem Link (?map=hof) oder vom letzten Serverwechsel
      const q = new URLSearchParams(location.search).get('map');
      this.pending = JSON.parse(sessionStorage.getItem('unredacted.join') || 'null');
      sessionStorage.removeItem('unredacted.join');
      const mapId = getMap(this.pending?.map || q || sessionStorage.getItem('unredacted.map') || 'ruine').ID;
      this.level = new Level(this, mapId);
      this.menu.progress(0.02, `${this.level.M.NAME} wird aufgebaut …`);
      await this.level.build();
      this.player = new Player(this);
      this.player.init();
      this.medical = null;
      this.fx = new Effects(this);
      this.fx.setQuality(!!this.settings.get('turbo'));
      this.grenades = new GrenadeSystem(this);
      this.drone = new DroneSystem(this);
      this.tags = new NameTags(this);
      this.flashlight = new Flashlight(this);
      this.body = new PlayerBody(this);
      this.weapons = new WeaponManager(this);
      this.menu.progress(0.5, 'Ausrüstung wird geladen …');
      await Promise.all([this.body.load(), this.weapons.load()]);
      if (this.weapons.setLoadout) await this.weapons.setLoadout(this.progress.loadout);
      this.gear?.clear();
      this.gear = new GearSystem(this);          // Zusatz-Gegenstaende (Wurf- und Taktisch-Platz)
      this.gear.install(this.weapons);
      this.avatars = new Avatars(this);
      this.enemies = this.avatars;     // Waffen fragen "enemies.raycast"
      this.ai = null;
      this.menu.progress(0.8, 'Figuren werden geladen …');
      await this.avatars.load();
      await audioP.catch((e) => console.warn('Audio', e));
      this.audio.synthExtras();
      this.menu.progress(0.95, 'Shader werden vorbereitet …');
      this.engine.camera.position.set(0, 6, 22);
      this.engine.camera.lookAt(0, 2, 0);
      if (this.settings.get('turbo') || this.settings.get('lightVolume')) {
        this.menu.progress(0.96, 'Licht wird berechnet …');
        const PW = this.physics.world, ts = PW.timestep; PW.timestep = 1e-5; PW.step(); PW.timestep = ts;
        this.turbo = new Turbo(this);
        this.turbo.bake(this.level);
        performance.mark('laden Licht fertig');
        this.turbo.setup(this.level, [this.engine.camera, ...this.avatars.list.map((a) => a.root)]);
      }
      this._later = new Set();         // Texturen, die im Menue nach und nach auf die Grafikkarte kommen
      const warm = new THREE.Group();   // alles, was erst spaeter auftaucht, einmal zeigen
      this.engine.scene.add(warm);
      this.fx.prewarm(warm);
      // Waffen der anderen schon jetzt laden: sonst ruckelt es, sobald der erste Bot damit auftaucht
      await Promise.all(['ak74m', 'g17', 'pp19', 'ar15', 'saiga', 'rpk16', 'sv98', 'deagle'].map(async (id) => {
        try { const m = await this.weapons.gunModel(id);
          // schwache Grafik: die anderen tragen die leichte Fassung. Die Texturen der vollen (fuer die eigene Hand) kommen einzeln im Menue dran
          if (this.avatars.farGuns?.[id]) { for (const q of m?.meshes || []) for (const k of ['map', 'normalMap', 'roughnessMap', 'emissiveMap']) if (q.material[k]) this._later.add(q.material[k]); return; }
          for (const q of m?.meshes || []) { const o = new THREE.Mesh(q.geometry, q.material); o.position.set(0, -30, 0); warm.add(o); } } catch (e) { /* Ersatzmodell greift */ }
      }));
      for (const l of Object.values(this.avatars.farGuns || {})) for (const q of l) { const o = new THREE.Mesh(q.geometry, q.material); o.position.set(0, -30, 0); warm.add(o); }
      if (this.turbo) { if (this.turbo.pbr) this.turbo._pbrRoot(warm); else this.turbo.apply(warm, true); }
      for (const a of this.avatars.list) a.root.visible = true;
      performance.mark('laden Waffen fertig');
      try { await this.engine.renderer.compileAsync(this.engine.scene, this.engine.camera); } catch (e) { /* egal */ }
      // Schwebstaub in der Luft (leuchtet im Licht, weicht Schuessen aus)
      if (!this.settings.get('turbo')) { this.dust = new AirDust(this); this.dust.collectLights(); }
      this.mapView = new MapView(this);
      await this.mapView.warm();
      performance.mark('laden Shader fertig');
      this._warmUp();
      performance.mark('laden Aufwaermen fertig');
      for (const a of this.avatars.list) a.root.visible = false;
      warm.removeFromParent();
      this.fx.chunkList?.forEach((c) => { this.physics.removeBody(c.body); c.mesh.removeFromParent(); });
      if (this.fx.chunkList) this.fx.chunkList.length = 0;
      this.fx.pools?.forEach((p) => p.mesh.removeFromParent());
      if (this.fx.pools) this.fx.pools.length = 0;
      this.menuScene = new MenuScene(this);
      this.killcam = new KillCam(this);
      if (this.settings.get('turbo')) this.occlusion = new Occlusion(this);
      this.state = 'menu';
      this.menu.ready();
      this.engine.renderer.setAnimationLoop(() => this.frame());
      // nach einem Kartenwechsel direkt wieder auf den gewaehlten Server
      if (this.pending && this.pending.server) {
        const pj = this.pending;
        this.pending = null;
        await this.join(pj.server, pj.name);
        if (!this.input.locked) this.pause();
      }
    } catch (e) {
      console.error(e);
      this.menu.error(e.message || String(e));
    }
  }

  // Sicherheitsnetz, falls die Erkennung danebenlag: im Menue ein paar Sekunden die Bildrate messen.
  // Zu langsam -> passende Grafikstufe (notfalls gleich ganz runter) und neu laden. Im Spiel wird nur umgestellt und Bescheid gesagt.
  _bench(real) {
    if (document.hidden || this.pending || this.joining || this.settings.get('preset') === 'turbo') { this._b = null; return; }
    const inMenu = this.state === 'menu', inPlay = this.state === 'play' && !this.paused;
    if ((!inMenu && !inPlay) || (inMenu && this._menuBenchDone)) { this._b = null; return; }
    const mode = inMenu ? 'menu' : 'play';
    if (!this._b || this._b.mode !== mode) this._b = { mode, t: 0, n: 0, sum: 0, l: [], hang: 0 };
    const b = this._b;
    // Einzelne Haenger (Shader uebersetzen, Texturen hochladen, ein anderes Programm) sagen nichts ueber die Bildrate: von vorn messen.
    // Vorher zaehlten sie mit, die Grafik sprang faelschlich auf Potato und die Seite lud neu, teils mitten im Beitritt.
    if (real > 0.45) { b.t = 0; b.n = 0; b.sum = 0; b.l = []; if (++b.hang > 12) { this._b = null; if (inMenu) this._menuBenchDone = true; } return; }
    b.t += real;
    if (b.t < (inMenu ? 2.5 : 6)) return;              // erst einschwingen
    b.sum += real; b.n++; b.l.push(real);
    if (b.sum < (inMenu ? 3 : 8)) return;
    b.l.sort((x, y) => x - y);
    const fps = 1 / b.l[b.l.length >> 1];              // mittleres Bild statt Durchschnitt
    this._b = null;
    if (inMenu) this._menuBenchDone = true;
    if (fps >= (inMenu ? 26 : 24)) return;
    const s = this.settings, i = PRESET_ORDER.indexOf(s.get('preset'));
    // Potato-Modus nur, wenn es sonst wirklich unspielbar ist; sonst hoechstens bis "Niedrig"
    if (i === 1 && (fps >= 8 || !inMenu)) return;
    const next = i > 1 ? (fps < 14 ? 'low' : PRESET_ORDER[i - 1]) : PRESET_ORDER[0];   // Potato nie direkt, erst "Niedrig" versuchen
    if (inPlay && this._playDown) return;
    s.applyPreset(next);
    if (inMenu) {
      this.menu.status(`Dein PC schafft hier nur ${Math.round(fps)} Bilder pro Sekunde. Grafik wird auf „${PRESET_NAME[next]}“ gestellt, die Seite lädt gleich neu …`);
      // wer in der Zwischenzeit beitritt, wird nicht herausgerissen: dann laedt die Seite erst nach dem Spiel neu
      setTimeout(() => { if (this.state === 'menu' && !this.joining && !this.pending) location.reload(); else this.reloadOnLeave = true; }, 1800);
    } else { this._playDown = true; this.reloadOnLeave = true; this.hud.banner('Grafik angepasst', 'Nach dem Spiel läuft es schneller (Seite lädt dann neu)'); }
  }

  onContextLost() {
    if (this.contextLost) return;
    this.contextLost = true;
    const s = this.settings;
    const tm = s.get('textureMax');
    if (tm > 1024) s.set('textureMax', tm / 2);
    else if (s.get('shadows') > 1) s.set('shadows', 1);
    else s.applyPreset('low');
    const d = document.createElement('div');
    d.className = 'recover';
    d.textContent = 'Grafikspeicher voll – das Spiel startet gleich mit geringerer Texturqualität neu …';
    document.body.appendChild(d);
    KeyGuard.allowUnload();
    setTimeout(() => location.reload(), 1800);
  }

  // ---------------------------------------------------------------- Server beitreten / verlassen
  // Alles einmal zeichnen und jede Textur hochladen, solange noch der Ladebildschirm steht.
  // Sonst passiert das in den ersten Sekunden im Spiel und es ruckelt genau dann.
  _warmUp() {
    const r = this.engine.renderer, s = this.engine.scene, cul = [], seen = new Set();
    s.traverse((o) => {
      if (!o.material) return;
      if (o.frustumCulled) { o.frustumCulled = false; cul.push(o); }
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (seen.has(m)) continue;
        seen.add(m);
        for (const k in m) { const t = m[k]; if (t && t.isTexture && t.image && !seen.has(t)) { seen.add(t); try { r.initTexture(t); } catch (e) { /* egal */ } } }
      }
    });
    if (this.turbo) this.turbo.uploadExtra?.(r);
    // Teile mit eigenem Shader, die gerade versteckt sind (Funken, Rauch, Vogelschwarm): einmal mitzeichnen, sonst wird ihr Shader mitten im Spiel gebaut
    const hid = [];
    s.traverse((o) => { if (o.material?.isShaderMaterial) for (let p = o; p; p = p.parent) if (!p.visible) { p.visible = true; hid.push(p); } });
    try { this.engine.render(0.016, 0); } catch (e) { console.warn('[Aufwaermen]', e); }
    for (const o of cul) o.frustumCulled = true;
    for (const o of hid) o.visible = false;
  }

  async join(server, name) {
    if (this.joining) return;                            // Doppelklick auf Beitreten
    this.joining = true;
    try { await this._join(server, name); } finally { this.joining = false; }
  }
  async _join(server, name) {
    this.menu.status('Verbinde …');
    // vor dem Verbinden zuruecksetzen: das erste Startereignis kann schon da sein, bevor diese Funktion weiterlaeuft
    this.player.dead = true;
    this.streak = 0; this.streaks = []; this.matchXp = 0; this.gunWeapon = null; this.lastPh = null;
    this.hud.streakUsed?.('all');
    try {
      const w = await this.net.connect(server, name);
      // Server spielt eine andere Karte: Seite mit dieser Karte neu laden und gleich wieder beitreten
      const want = getMap(w.map || 'ruine').ID;
      if (want !== this.level.mapId) {
        this.net.close();
        this.menu.status(`Lade Karte „${getMap(want).NAME}“ …`);
        sessionStorage.setItem('unredacted.map', want);
        sessionStorage.setItem('unredacted.join', JSON.stringify({ server, name, map: want }));
        location.reload();
        return;
      }
      this.mode = MODES[w.mode];
      this.modeId = w.mode;
      this.serverName = server.startsWith('offline') ? 'Offline' : server.startsWith('p-') ? 'Raum ' + server.slice(2).split('?')[0].toUpperCase() : server.replace('server-', 'Server ');
    } catch (e) {
      this.menu.status('Fehler: ' + e.message);
      return;
    }
    this.menu.hideAll();
    this.menuScene?.leave();
    this.hud.show(true);
    if (this.state === 'menu') this.state = 'dead';
    this.input.lock();                                   // sofort, solange der Klick noch frisch ist
    KeyGuard.start(this);                                // Vollbild + Tastensperre (Strg+W) bzw. Rueckfrage beim Schliessen
    // nicht darauf warten: ohne frischen Klick (z. B. nach dem Neuladen fuer eine andere Karte) antwortet der Browser hier nie,
    // und dann kaemen Waffen und Ausruestung nicht
    this.audio.resume();
    await this._applyLoadout(true);
    this.weapons.refill();
    if (!this.weapons.current) this.weapons.switchTo(1);
    this.startTime = performance.now() / 1000;
    if (!this.loopsStarted) {
      this.loopsStarted = true;
      this.audio.loop('amb2', 'amb_wind', 0.42, 'amb');
      this.audio.loop('gear', 'gear_loop', 0);
      this.audio.loop('breath', 'breath_loop', 0);
      for (const p of this.level.hums) this.audio.play('amb_hum', { pos: p, loop: true, volume: 0.25, maxDist: 1e9, delay: false, reverb: 0.05, pitch: 0 });
    }
  }

  leave() {
    if (this.mapView) this.mapView.toggle(false);
    this.net.close();
    this.killcam?.stop();
    this.avatars.clear();
    this.grenades.clear();
    this.drone.clear();
    this.gear?.clear();
    if (this.tags) this.tags.clear();
    if (this.crates) { for (const c of this.crates.values()) c.removeFromParent(); this.crates.clear(); }
    this.spec = null;
    this.player.dead = true;
    this.state = 'menu';
    this.hud.show(false);
    KeyGuard.stop();
    this.input.unlock();
    this.menu.show('menu');
    this.menu.refresh();
    if (this.reloadOnLeave) setTimeout(() => location.reload(), 300);
  }

  pause() {
    if (this.state !== 'play' && this.state !== 'dead') return;
    if (this.mapView) this.mapView.toggle(false);
    this.paused = true;
    this.menu.show('pause');
  }
  resume() {
    this.paused = false;
    this.audio.resume();
    this.menu.hideAll();
    this.input.lock();
    KeyGuard.start(this);
  }

  // ---------------------------------------------------------------- Ausruestung
  // Waffen aus der Laufbahn in die Haende geben und dem Server melden. In "Waffenspiel" gibt der Server die Waffe vor.
  async _applyLoadout(force = false) {
    if (!force && !this._loadoutDirty) return;
    this._loadoutDirty = false;
    const L = this.gunWeapon ? { ...this.progress.loadout, primary: this.gunWeapon.primary, secondary: this.gunWeapon.secondary, att: {} } : this.progress.loadout;
    try { if (this.weapons.setLoadout) await this.weapons.setLoadout(L); } catch (e) { console.warn('Ausruestung', e); }
    this._sendLoadout();
  }
  _sendLoadout() {
    const L = this.progress.loadout, n = (id) => Math.max(0, WEAPON_IDS.indexOf(id));
    this.gear?.sendLoadout();
    const fin = (id) => Math.max(0, FINISHES.findIndex((f) => f.id === ((L.camo && L.camo[id]) || 'none'))), att = (id) => (L.att && L.att[id]) | 0;
    this.net.send({ t: 'lo', l: [fin(L.primary), fin(L.secondary)], a2: att(L.secondary), p: n(L.primary), s: n(L.secondary), a: ((L.att && L.att[L.primary]) | 0) | (((L.att && L.att[L.secondary]) | 0) & 2), lvl: this.progress.level });
  }

  // Serienbelohnung zuenden (Tasten 5/6/7)
  useStreak(k) {
    if (!this.streaks || !this.streaks.includes(k) || this.player.dead) return;
    this.input.pressed.clear();      // Taste ist verbraucht (5 bis 7 waehlen sonst auch Verbandszeug)
    const m = { t: 'streak', k };
    if (k === 'strike') {
      // Zielpunkt: wohin man schaut (hoechstens 60 m)
      const cam = this.engine.camera, d = cam.getWorldDirection(new THREE.Vector3());
      const h = this.physics.ray(cam.position, d, 60);
      const p = h ? h.point : cam.position.clone().addScaledVector(d, 30);
      m.p = [p.x, p.y, p.z].map((v) => +v.toFixed(2));
    }
    this.net.send(m);      // verbraucht ist sie erst, wenn der Server sie annimmt (Ereignis 'streak')
  }

  // ---------------------------------------------------------------- Netz-Ereignisse
  _netHandlers() {
    const n = this.net;
    n.on('meta', (m) => {
      this.avatars?.setRoster(m.list, n.myId, m.of, m.gl);
      const me = m.list.find((x) => x[0] === n.myId);
      if (me) this.myTeam = me[2];
      this.hud.meta(m);
      if (m.ph !== 'end' && this.lastPh === 'end') this.matchXp = 0;
      this.lastPh = m.ph;
    });
    n.on('closed', () => { if (this.state !== 'menu') { this.leave(); this.menu.status('Verbindung zum Server verloren.'); } });
    n.on('event', (ev) => this._event(ev));
    n.on('gear', (m) => this.gear && this.gear.onMsg(m));
    n.on('welcome', () => this.gear && this.gear.sendLoadout());       // nach Wiederverbindung die Auswahl neu melden
    // Leben kommt vom Server (auch das langsame Erholen)
    n.on('snap', () => {
      const me = n.latest(n.myId), p = this.player;
      if (me && p && !p.dead && me[10] > 0) p.health = me[10];
    });
  }

  _event(ev) {
    const n = this.net, k = ev[0];
    if (this.drone && this.drone.event(ev)) return;
    if (this.gear && this.gear.event(ev)) return;
    const name = (id) => (id === n.myId ? 'DU' : this.avatars.info.get(id)?.name || '?');
    if (k === 'spawn') {
      const [, id, sp, x, y, z, yaw] = ev;
      if (id === n.myId) this._respawnMe(new THREE.Vector3(x, y, z), yaw, sp);
      else this.avatars.get(id).spawn(new THREE.Vector3(x, y, z), yaw);
    } else if (k === 'shot') {
      const [, id, w, ox, oy, oz, ex, ey, ez, , leise] = ev;
      this.killcam?.shot(ev);
      if (id === n.myId) return;
      if (!this.mode?.teams || this.avatars.info.get(id)?.team !== this.myTeam) this.hud.shotSeen?.(id, !!leise);
      this.level.noise(new THREE.Vector3(ox, oy, oz), leise ? 8 : 25);
      this.avatars.get(id).onShot(w, new THREE.Vector3(ox, oy, oz), new THREE.Vector3(ex, ey, ez));
    } else if (k === 'hit') {
      const [, att, vic, part, dmg, hp, fx, fy, fz] = ev;
      const from = new THREE.Vector3(fx, fy, fz);
      if (vic === n.myId) {
        if (att !== n.myId || part === 'body') { this.player.serverHit(dmg, att === n.myId ? null : from, hp); if (att !== n.myId) this.hud.hitFrom?.(from); }
      } else {
        const a = this.avatars.map.get(vic);
        if (a && att !== n.myId) {
          a.kick(part, a.pos.clone().sub(from), dmg);
          const pt = part === 'head' ? a.head() : a.pos.clone().add(new THREE.Vector3(0, part === 'leg' ? 0.5 : 1.2, 0));
          const bd = from.clone().sub(pt).normalize(), hk = part === 'head' ? 1.35 : 0.9;
          this.fx.blood(pt, bd, hk * 0.7);
          bd.negate(); this.fx.blood(pt, bd, hk);
          const bw = this.physics.ray(pt.clone().addScaledVector(bd, 0.3), bd, 3);
          if (bw) this.fx.bloodDecal(bw.point, bw.normal, bw.distance, hk);
          this.audio.play('impact_flesh', { pos: pt, volume: 0.7, maxDist: 40 });
        }
        if (att === n.myId) this.hud.hitConfirm(part === 'head');
      }
    } else if (k === 'kill') {
      const [, killer, vic, wi, head, flags = 0, dist = 0] = ev;
      const wid = WEAPON_IDS[wi] || (killer === vic ? 'fall' : '');
      if (wi >= 0 || killer === vic) this.hud.killfeed(name(killer), name(vic), wid, head, killer === n.myId || vic === n.myId, killer === vic, { killer, victim: vic, flags, dist, drone: !!(flags & DRONE_FLAG) });
      const kp = killer && killer !== n.myId ? this.avatars.map.get(killer)?.pos : killer === n.myId ? this.player.feet : null;
      if (vic === n.myId) {
        if (!this.player.dead) this.player.die();
        this.deathT = performance.now() / 1000;
        this.killerName = killer && killer !== vic ? name(killer) : null;
        this.progress.noteDeath?.();
        this.streak = 0; this.streaks = []; this.hud.streakUsed?.('all');
        const row = this.net.meta?.list?.find((x) => x[0] === killer);
        this.hud.death?.({ name: this.killerName, farbe: row ? row[11] : null, waffe: wid, dist, head: !!head, hp: this.net.latest?.(killer)?.[10] });
        this.killcam?.death({ killer, name: this.killerName, col: row ? PLAYER_COLORS[row[11]] : null, waffe: wid, wname: WD[wid]?.name, head: !!head, drone: !!(flags & DRONE_FLAG), hp: this.net.latest?.(killer)?.[10] });
      } else {
        const a = this.avatars.map.get(vic);
        if (a) a.die(kp ? a.pos.clone().sub(kp) : null, wid, !!head);
        if (killer === n.myId) {
          this.streak++;
          this.progress.noteStreak?.(this.streak);
          this.hud.killConfirm?.(!!head);
        }
      }
    } else if (k === 'xp') {
      const [, id, amount, key, wn] = ev;
      if (id !== n.myId) return;
      this.matchXp = (this.matchXp || 0) + amount;
      this.progress.addXp(amount, key, WEAPON_IDS[wn] || null);
      this.hud.xp?.(amount, key);
    } else if (k === 'streakup') {
      if (ev[1] !== n.myId) return;
      (this.streaks = this.streaks || []).push(ev[2]);
      this.hud.streakReady?.(ev[2]);
    } else if (k === 'streak') {
      const [, id, kind, dur, x, y, z] = ev;
      const mine = id === n.myId, mate = mine || (this.mode?.teams && this.avatars.info.get(id)?.team === this.myTeam);
      if (mine) { this.streaks = (this.streaks || []).filter((q) => q !== kind); this.hud.streakUsed?.(kind); }
      if (kind === 'uav') { if (mate) this.hud.uav?.(dur); this.hud.banner(mate ? 'Aufklärer in der Luft' : 'Feindlicher Aufklärer', mate ? 'Gegner sind auf der Karte zu sehen' : 'Du bist auf ihrer Karte zu sehen'); }
      else if (kind === 'supply') { if (mine) this.hud.banner('Versorgung', 'Kiste liegt bereit'); }
      else if (kind === 'strike') { this.hud.banner(mate ? 'Luftschlag angefordert' : 'Achtung, Luftschlag', mine ? '' : `von ${name(id)}`); this.audio.play('flyby', { pos: new THREE.Vector3(x, (y || 0) + 12, z), volume: 1, maxDist: 200, rate: 0.35, reverb: 0.5 }); }
    } else if (k === 'supply') {
      this._supply(ev);
    } else if (k === 'supplygot' || k === 'supplygone') {
      const cid = k === 'supplygot' ? ev[2] : ev[1];
      if (k === 'supplygot' && ev[1] !== n.myId) return;
      const c = this.crates?.get(cid);
      if (c) { c.removeFromParent(); this.crates.delete(cid); }
      if (k === 'supplygot') { this.weapons.refillAmmo(); this.hud.feed('Munition aufgefüllt'); this.audio.play('cloth', { volume: 0.6 }); }
    } else if (k === 'gun') {
      const [, id, wn, stage] = ev;
      if (id !== n.myId) return;
      this._gunStage(WEAPON_IDS[wn], stage);
    } else if (k === 'cap') {
      const [, id, team] = ev;
      this.hud.feed(team === this.myTeam ? `Punkt ${id} erobert` : `Punkt ${id} verloren`);
      this.audio.play('cam_beep', { volume: 0.5, reverb: 0, rate: team === this.myTeam ? 1.3 : 0.75 });
    } else if (k === 'nade') {
      const [, id, px, py, pz, vx, vy, vz, fu] = ev;
      if (id === n.myId) return;
      const item = this.weapons.list[3];
      this.grenades.spawn(new THREE.Vector3(px, py, pz), new THREE.Vector3(vx, vy, vz), item.data, item.gltf, { owner: id, fuse: fu + 2, remote: true });
    } else if (k === 'boom') {
      const [, id, x, y, z] = ev;
      if (id === n.myId) return;
      this.grenades.remoteBoom(id, new THREE.Vector3(x, y, z));
    } else if (k === 'msg') {
      this.hud.banner(ev[1], ev[2]);
      if (ev[1] === 'Los!') this.audio.play('cam_beep', { volume: 0.6, reverb: 0 });
    } else if (k === 'sec') {
      this.hud.secure(ev[1], ev[2]);
    } else if (k === 'round') {
      this.audio.play('cam_beep', { volume: 0.5, reverb: 0, rate: ev[1] === this.myTeam ? 1.2 : 0.8 });
    } else if (k === 'gone') {
      this.avatars.remove(ev[1]);
    }
  }

  _respawnMe(pos, yaw, sp) {
    this.killcam?.stop();
    this.mySp = sp;
    this.player.respawnAt(pos, yaw);
    this._applyLoadout().then(() => { this.weapons.refill(); });
    this.weapons.refill();
    this.grenades.clearLocal();
    const slot = this.gunWeapon ? this.gunWeapon.slot : 1;
    if (this.weapons.index !== slot) this.weapons.switchTo(slot);
    this.spec = null;
    for (const a of this.avatars.list) a.hiddenForSpectate = false;
    this.hud.fade(false);
    this.state = 'play';
    this.engine.bodycam.u.uDamage.value = 0;
  }

  // Waffenspiel: naechste Waffe der Leiter
  async _gunStage(id, stage) {
    const pistol = id === 'g17' || id === 'deagle';
    const slot = id === 'knife' ? 2 : pistol ? 0 : 1;
    this.gunWeapon = { primary: pistol || id === 'knife' ? this.progress.loadout.primary : id, secondary: pistol ? id : this.progress.loadout.secondary, slot };
    this.hud.gunStage?.(id, stage);
    this._loadoutDirty = true;
    await this._applyLoadout();
    this.weapons.refill();
    if (this.weapons.index !== slot) this.weapons.switchTo(slot);
  }

  // Versorgungskiste: einfache Kiste mit Leuchtstreifen (kein neues Licht)
  _supply(ev) {
    const [, x, y, z, id] = ev;
    this.crates = this.crates || new Map();
    const g = new THREE.Group();
    const wood = new THREE.Mesh(this._crateGeo || (this._crateGeo = new THREE.BoxGeometry(0.62, 0.36, 0.42)), this._crateMat || (this._crateMat = new THREE.MeshStandardMaterial({ color: 0x3d4a35, roughness: 0.8 })));
    const band = new THREE.Mesh(this._bandGeo || (this._bandGeo = new THREE.BoxGeometry(0.64, 0.05, 0.44)), this._bandMat || (this._bandMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x6dff9a, emissiveIntensity: 1.6 })));
    wood.position.y = 0.18; band.position.y = 0.24;
    g.add(wood, band); g.position.set(x, y, z);
    this.engine.scene.add(g);
    this.crates.set(id, g);
  }

  onPlayerDeath() {
    this.state = 'dead';
    this.audio.play('bodyfall', { volume: 0.6 });
    setTimeout(() => { if (this.killcam?.pending) return; if (this.state === 'dead') this.hud.fade(true); setTimeout(() => this.hud.fade(false), 700); }, 1800);
  }

  hitStop(t) { this.hitStopUntil = performance.now() / 1000 + t; }

  // Granate explodiert (Optik + Wucht auf Requisiten). Schaden rechnet der Server.
  explode(pos, data, item = null) {
    const p = this.player;
    this.fx.explosion(pos);
    this.level.noise(pos, 40, 'boom');
    this.audio.play('explosion', { pos, volume: 1.0, maxDist: 600, reverb: 0.75, ref: 8, pitch: 0.05 });
    setTimeout(() => this.audio.play('debris', { pos, volume: 0.7, maxDist: 80, reverb: 0.3 }), 350);
    if (item && item.local) this.net.send({ t: 'boom', p: [pos.x, pos.y, pos.z].map((v) => +v.toFixed(2)) });
    for (const s of this.physics.synced) {
      const t = s.body.translation();
      const c = new THREE.Vector3(t.x, t.y, t.z);
      const d = c.distanceTo(pos);
      if (d > data.damageRadius) continue;
      const los = this.physics.lineOfSight(pos.clone().add(new THREE.Vector3(0, 0.25, 0)), c);
      const dir = c.clone().sub(pos).normalize().add(new THREE.Vector3(0, 0.6, 0)).normalize();
      const k = s.body.mass() * data.impulse * 0.12 / (1 + d * d * 0.25) * (los ? 1 : 0.25);
      s.body.applyImpulseAtPoint({ x: dir.x * k, y: dir.y * k, z: dir.z * k }, { x: t.x, y: t.y + 0.1, z: t.z }, true);
    }
    for (const a of this.avatars.list) if (a.ragdoll) { const c = a.pos; const d = c.distanceTo(pos); if (d < 8) a.ragdoll.impulseAll(c.clone().sub(pos).normalize().add(new THREE.Vector3(0, 0.6, 0)).multiplyScalar(6 / (1 + d))); }
    const d = p.chest.distanceTo(pos);
    const strength = Math.max(0, 1.4 - d / 20);
    p.addShake(strength);
    p.addPunch(-strength * 6, (Math.random() - 0.5) * strength * 6, (Math.random() - 0.5) * strength * 8);
    if (d < 14) this.audio.stun(Math.min(1, 1.2 - d / 14), 2 + (14 - d) * 0.35);
    const bc = this.engine.bodycam.u;
    bc.uStun.value = Math.max(bc.uStun.value, Math.max(0, 1 - d / 12));
    const ndc = pos.clone().project(this.engine.camera);
    if (ndc.z < 1 && Math.abs(ndc.x) < 1.4 && Math.abs(ndc.y) < 1.4) {
      bc.uShockCenter.value.set(ndc.x * 0.5 + 0.5, ndc.y * 0.5 + 0.5);
      bc.uShockTime.value = 0;
      bc.uShockStrength.value = Math.max(0, 1.2 - d / 30);
    }
  }

  // ---------------------------------------------------------------- Eigenen Zustand senden (20 Hz)
  _sendState(dt) {
    this.sendT = (this.sendT || 0) - dt;
    if (this.sendT > 0 || !this.net.connected || this.player.dead) return;
    this.sendT = 0.05;
    const p = this.player, w = this.weapons.current;
    let f = 0;
    if (p.aiming) f |= 1;
    if (p.sprinting) f |= 2;
    if (this.flashlight.on) f |= 4;
    if (w && w.reloading) f |= 8;
    if (this.input.is('use') && !this.paused) f |= 16;
    if (w && w.suppressed) f |= 32;
    if (!p.grounded && p.airTime > 0.12) f |= 64;      // in der Luft (Sprungpose bei den anderen)
    if (p.sliding) f |= 128;                           // rutscht (st ist dabei 1 = geduckt; Bit fuer feinere Anzeige bei den anderen)
    const s = p.stance === 'prone' ? 2 : p.stance === 'crouch' || p.sliding ? 1 : 0;
    this.net.send({ t: 'st', sp: this.mySp, p: [p.feet.x, p.feet.y, p.feet.z].map((v) => +v.toFixed(3)), y: +p.yaw.toFixed(3), pi: +p.pitch.toFixed(3),
      s, l: +(p.lean * p.leanLimit).toFixed(2), w: this.weapons.netId, f });
  }

  // ---------------------------------------------------------------- Zuschauen (Team-Runden)
  _spectate() {
    if (this.modeId !== 'rounds' || !this.player.dead) return false;
    if (performance.now() / 1000 - (this.deathT || 0) < 2.5 && this.deathT) return false;
    const mates = [...this.avatars.map.values()].filter((a) => a.alive && !a.dead && a.team === this.myTeam && a.id !== this.net.myId);
    if (!mates.length) { if (this.spec) { this.spec.hiddenForSpectate = false; this.spec = null; } return false; }
    if (!this.spec || !mates.includes(this.spec) || this.input.mouse.leftPressed) {
      if (this.spec) this.spec.hiddenForSpectate = false;
      const i = this.spec ? (mates.indexOf(this.spec) + 1) % mates.length : 0;
      this.spec = mates[i];
    }
    const a = this.spec;
    a.hiddenForSpectate = true;
    const cam = this.engine.camera;
    const head = a.head(new THREE.Vector3());
    const fwd = new THREE.Vector3(-Math.sin(a.yaw), 0, -Math.cos(a.yaw));
    cam.position.copy(head).addScaledVector(fwd, 0.14).add(new THREE.Vector3(0, -0.02, 0));
    _e.set(a.pitch, a.yaw, -a.lean * 0.16, 'YXZ');
    cam.quaternion.setFromEuler(_e);
    return true;
  }

  // ---------------------------------------------------------------- Bild
  // Bricht ein Bild mit einem Fehler ab, duerfen Tasten und Mausweg nicht liegen bleiben (der Blick wuerde sonst durchdrehen)
  frame() {
    if (this.engine.gpuBusy()) return;
    try { this._frame(); this.engine.gpuMark(); } finally { this.input.endFrame(); }
  }
  _frame() {
    const now = performance.now();
    const real0 = Math.min(1, (now - this.last) / 1000);
    const real = Math.min(0.05, real0);              // fuer Federn und Effekte (stabil)
    const sim = Math.min(0.2, real0);                // Bewegung und Netz laufen auch bei wenig Bildern in echter Zeit
    this.last = now;
    const slow = now / 1000 < this.hitStopUntil ? 0.06 : 1;
    const dt = real * slow;
    this.time += real;
    const i = this.input;
    const bc = this.engine.bodycam.u;
    bc.uShockTime.value += real;
    bc.uStun.value = Math.max(0, bc.uStun.value - real * 0.25);
    bc.uFlash.value = Math.max(0, bc.uFlash.value - real * 2.5);
    bc.uKick.value = Math.max(0, bc.uKick.value - real * 9);

    if (this.state === 'play' || this.state === 'dead') {
      const ph = this.net.meta ? this.net.meta.ph : 'live';
      this.player.frozen = ph === 'prep';
      // Taste M: taktische 3D-Karte
      if (i.hit('map') && !this.paused) this.mapView.toggle();
      if (this.state === 'play' && !this.paused) {
        const flying = this.drone.input();      // fliegt gerade eine Drohne, gehoert ihr die Steuerung
        if (!flying) {
          if (!this.mapView.open) { const [mx, my] = i.takeLook(); this.player.look(mx, my); }
          this.player.readInput();
        }
        if (i.hit('help')) this.hud.toggleHelp();
        if (i.hit('w5')) this.useStreak('uav');
        if (i.hit('w6')) this.useStreak('supply');
        if (i.hit('w7')) this.useStreak('strike');
        this.progress.tickTime?.(real0);
      } else this.player.moveInput.set(0, 0);
      this.net.update(sim);
      const alpha = this.physics.step(sim * slow, (h) => this.player.fixed(h));
      this.avatars.postPhysics();
      this.player.update(dt, alpha);
      this.body.update(dt);
      if (!this.killcam.on) this.weapons.update(dt);
      this.drone.update(real);                  // setzt im Flug die Kamera
      this.engine.updateFrustum();
      this.avatars.update(dt);
      if (this.tags) this.tags.update(real);
      this.grenades.update(dt);
      if (this.gear) this.gear.update(dt);
      this.fx.update(dt);
      if (this.dust) this.dust.update(real);
      this.level.update(dt, this.time);
      this.level.followShadow(this.player.renderFeet);
      this.flashlight.update(dt);
      const kc = this.killcam.update(real);
      const speccing = kc || (!this.killcam.pending && this._spectate());
      if (this.weapons.current && this.weapons.current !== this.killcam.vmF) this.weapons.current.vm.group.visible = !speccing && !this.player.dead && !this.drone.active;
      const indoor = this.level.isIndoor(this.engine.camera.position) ? 1 : 0;
      if (indoor !== this.audio.indoor) this.audio.setIndoor(indoor);
      this.audio.updateListener(this.engine.camera);
      this._sendState(sim);
      this.hud.update(real);
    } else {
      // Menue: Szenenbild deckt die Welt ab, nur das Waffen-Studio zeichnet (die ersten Sekunden laeuft die Welt fuer den Leistungstest mit)
      const cam = this.engine.camera;
      this.menuScene.update(real);
      this.physics.step(real);
      this.fx.update(real);
      if (this.dust) this.dust.update(real);
      this.level.update(real, this.time);
      this.level.followShadow(cam.position);
      this.flashlight.update(real);
    }
    if (this.state === 'play') this.engine.adaptResolution(sim);
    if (this.occlusion) this.occlusion.update();
    if (this.turbo) this.turbo.update(real);
    this._bench(real0);
    if (this.state === 'menu' && !this.joining && this._later?.size) { const t = this._later.values().next().value; this._later.delete(t); try { this.engine.renderer.initTexture(t); } catch (e) { /* egal */ } }
    if (this.mapView && this.mapView.open && (this.state === 'play' || this.state === 'dead')) {
      this.mapView.update(real);
      this.mapView.render();
    } else if (this.state !== 'menu' || !this.menuScene.covers) this.engine.render(real, this.time);
  }
}

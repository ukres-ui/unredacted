import * as THREE from 'three';
import { PRESET_ORDER, PRESET_NAME } from './Quality.js';
import { Settings } from './Settings.js';
import { Engine } from './Engine.js';
import { Input } from './Input.js';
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
import { MapView } from '../ui/MapView.js';
import { AirDust } from '../fx/AirDust.js';
import { Net } from '../net/Net.js';
import { Avatars } from '../net/Avatars.js';
import { MODES, WEAPON_IDS, TEAM_NAME } from '../shared/Room.js';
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
    this.assets = new Assets(this.engine.renderer, this.settings.get('textureMax'));
    this.physics = new Physics();
    this.audio = new AudioSystem();
    this.audio.volume = this.settings.get('volume');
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
    this.input.onLockChange = (locked) => { if (!locked && (this.state === 'play' || this.state === 'dead') && !this.paused) this.pause(); };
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
      this.grenades = new GrenadeSystem(this);
      this.flashlight = new Flashlight(this);
      this.body = new PlayerBody(this);
      this.weapons = new WeaponManager(this);
      this.menu.progress(0.5, 'Ausrüstung wird geladen …');
      await Promise.all([this.body.load(), this.weapons.load()]);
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
      const warm = new THREE.Group();
      this.engine.scene.add(warm);
      this.fx.prewarm(warm);
      for (const a of this.avatars.list) a.root.visible = true;
      try { await this.engine.renderer.compileAsync(this.engine.scene, this.engine.camera); } catch (e) { /* egal */ }
      // Schwebstaub in der Luft (leuchtet im Licht, weicht Schuessen aus)
      this.dust = new AirDust(this);
      this.dust.collectLights();
      this.mapView = new MapView(this);
      await this.mapView.warm();
      for (const a of this.avatars.list) a.root.visible = false;
      warm.removeFromParent();
      this.fx.chunkList?.forEach((c) => { this.physics.removeBody(c.body); c.mesh.removeFromParent(); });
      if (this.fx.chunkList) this.fx.chunkList.length = 0;
      this.fx.pools?.forEach((p) => p.mesh.removeFromParent());
      if (this.fx.pools) this.fx.pools.length = 0;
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
  // Zu langsam -> eine Grafikstufe runter und neu laden (nur einmal pro Tab, nie im laufenden Spiel).
  _benchMenu(real) {
    if (this._benchDone) return;
    if (this.state !== 'menu' || this.pending || document.hidden) { this._bench = null; return; }
    const b = this._bench || (this._bench = { t: 0, n: 0, sum: 0 });
    b.t += real;
    if (b.t < 3) return;              // erst einschwingen (Shader, Texturen hochladen)
    b.sum += Math.min(real, 0.25); b.n++;
    if (b.t < 8) return;
    this._benchDone = true;
    const fps = b.n / b.sum;
    const s = this.settings, i = PRESET_ORDER.indexOf(s.get('preset'));
    if (fps < 24 && i > 0 && !sessionStorage.getItem('unredacted.downgraded')) {
      sessionStorage.setItem('unredacted.downgraded', '1');
      const next = PRESET_ORDER[i - 1];
      s.applyPreset(next);
      this.menu.status(`Dein PC schafft hier nur ${Math.round(fps)} Bilder pro Sekunde. Grafik wird auf „${PRESET_NAME[next]}“ gestellt, die Seite lädt gleich neu …`);
      setTimeout(() => location.reload(), 2500);
    }
  }

  onContextLost() {
    if (this.contextLost) return;
    this.contextLost = true;
    const s = this.settings;
    const tm = s.get('textureMax');
    if (tm > 1024) s.set('textureMax', tm / 2);
    else if (s.get('shadows') > 1) s.set('shadows', 1);
    else if (s.get('renderScale') > 0.75) s.set('renderScale', 0.75);
    const d = document.createElement('div');
    d.className = 'recover';
    d.textContent = 'Grafikspeicher voll – das Spiel startet gleich mit geringerer Texturqualität neu …';
    document.body.appendChild(d);
    setTimeout(() => location.reload(), 1800);
  }

  // ---------------------------------------------------------------- Server beitreten / verlassen
  async join(server, name) {
    this.menu.status('Verbinde …');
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
      this.serverName = server.startsWith('offline') ? 'OFFLINE' : server.startsWith('p-') ? 'RAUM ' + server.slice(2).split('?')[0].toUpperCase() : server.toUpperCase().replace('-', ' ');
    } catch (e) {
      this.menu.status('Fehler: ' + e.message);
      return;
    }
    try { await this.audio.ctx.resume(); } catch (e) { /* egal */ }
    this.menu.hideAll();
    this.hud.show(true);
    this.state = 'dead';
    this.player.dead = true;
    this.weapons.refill();
    if (!this.weapons.current) this.weapons.switchTo(1);
    this.input.lock();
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
    this.avatars.clear();
    this.grenades.clear();
    this.spec = null;
    this.player.dead = true;
    this.state = 'menu';
    this.hud.show(false);
    this.input.unlock();
    this.menu.show('menu');
    this.menu.refresh();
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
  }

  // ---------------------------------------------------------------- Netz-Ereignisse
  _netHandlers() {
    const n = this.net;
    n.on('meta', (m) => {
      this.avatars?.setRoster(m.list, n.myId);
      const me = m.list.find((x) => x[0] === n.myId);
      if (me) this.myTeam = me[2];
      this.hud.meta(m);
    });
    n.on('closed', () => { if (this.state !== 'menu') { this.leave(); this.menu.status('Verbindung zum Server verloren.'); } });
    n.on('event', (ev) => this._event(ev));
  }

  _event(ev) {
    const n = this.net, k = ev[0];
    const name = (id) => (id === n.myId ? 'DU' : this.avatars.info.get(id)?.name || '?');
    if (k === 'spawn') {
      const [, id, sp, x, y, z, yaw] = ev;
      if (id === n.myId) this._respawnMe(new THREE.Vector3(x, y, z), yaw, sp);
      else this.avatars.get(id).spawn(new THREE.Vector3(x, y, z), yaw);
    } else if (k === 'shot') {
      const [, id, w, ox, oy, oz, ex, ey, ez] = ev;
      if (id === n.myId) return;
      this.avatars.get(id).onShot(w, new THREE.Vector3(ox, oy, oz), new THREE.Vector3(ex, ey, ez));
    } else if (k === 'hit') {
      const [, att, vic, part, dmg, hp, fx, fy, fz] = ev;
      const from = new THREE.Vector3(fx, fy, fz);
      if (vic === n.myId) {
        if (att !== n.myId || part === 'body') this.player.serverHit(dmg, att === n.myId ? null : from, hp);
      } else {
        const a = this.avatars.map.get(vic);
        if (a && att !== n.myId) {
          a.kick(part, a.pos.clone().sub(from), dmg);
          const pt = part === 'head' ? a.head() : a.pos.clone().add(new THREE.Vector3(0, part === 'leg' ? 0.5 : 1.2, 0));
          this.fx.blood(pt, from.clone().sub(pt).normalize(), part === 'head' ? 1.4 : 0.8);
          this.audio.play('impact_flesh', { pos: pt, volume: 0.7, maxDist: 40 });
        }
        if (att === n.myId) this.hud.hitConfirm(part === 'head');
      }
    } else if (k === 'kill') {
      const [, killer, vic, wi, head] = ev;
      const wid = WEAPON_IDS[wi] || (killer === vic ? 'fall' : '');
      if (wi >= 0 || killer === vic) this.hud.killfeed(name(killer), name(vic), wid, head, killer === n.myId || vic === n.myId, killer === vic);
      const kp = killer && killer !== n.myId ? this.avatars.map.get(killer)?.pos : killer === n.myId ? this.player.feet : null;
      if (vic === n.myId) {
        if (!this.player.dead) this.player.die();
        this.deathT = performance.now() / 1000;
        this.killerName = killer && killer !== vic ? name(killer) : null;
      } else {
        const a = this.avatars.map.get(vic);
        if (a) a.die(kp ? a.pos.clone().sub(kp) : null, wid, !!head);
        if (killer === n.myId) this.hud.feed(head ? 'AUSGESCHALTET · KOPFTREFFER' : 'AUSGESCHALTET');
      }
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
      if (ev[1] === 'LOS!') this.audio.play('cam_beep', { volume: 0.6, reverb: 0 });
    } else if (k === 'sec') {
      this.hud.secure(ev[1], ev[2]);
    } else if (k === 'round') {
      this.audio.play('cam_beep', { volume: 0.5, reverb: 0, rate: ev[1] === this.myTeam ? 1.2 : 0.8 });
    } else if (k === 'gone') {
      this.avatars.remove(ev[1]);
    }
  }

  _respawnMe(pos, yaw, sp) {
    this.mySp = sp;
    this.player.respawnAt(pos, yaw);
    this.weapons.refill();
    this.grenades.clearLocal();
    if (this.weapons.index !== 1) this.weapons.switchTo(1);
    this.spec = null;
    for (const a of this.avatars.list) a.hiddenForSpectate = false;
    this.hud.fade(false);
    this.state = 'play';
    this.engine.bodycam.u.uDamage.value = 0;
  }

  onPlayerDeath() {
    this.state = 'dead';
    this.audio.play('bodyfall', { volume: 0.6 });
    setTimeout(() => { if (this.state === 'dead') this.hud.fade(true); setTimeout(() => this.hud.fade(false), 700); }, 1800);
  }

  hitStop(t) { this.hitStopUntil = performance.now() / 1000 + t; }

  // Granate explodiert (Optik + Wucht auf Requisiten). Schaden rechnet der Server.
  explode(pos, data, item = null) {
    const p = this.player;
    this.fx.explosion(pos);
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
    const s = p.stance === 'prone' ? 2 : p.stance === 'crouch' || p.sliding ? 1 : 0;
    this.net.send({ t: 'st', sp: this.mySp, p: [p.feet.x, p.feet.y, p.feet.z].map((v) => +v.toFixed(3)), y: +p.yaw.toFixed(3), pi: +p.pitch.toFixed(3),
      s, l: +(p.lean * p.leanLimit).toFixed(2), w: Math.max(0, Math.min(3, this.weapons.index)), f });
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
  frame() {
    const now = performance.now();
    const real = Math.min(0.05, (now - this.last) / 1000);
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
        if (!this.mapView.open) this.player.look(i.mouse.dx, i.mouse.dy);
        this.player.readInput();
        if (i.hit('help')) this.hud.toggleHelp();
      } else this.player.moveInput.set(0, 0);
      this.net.update(real);
      const alpha = this.physics.step(dt, (h) => this.player.fixed(h));
      this.avatars.postPhysics();
      this.player.update(dt, alpha);
      this.body.update(dt);
      this.weapons.update(dt);
      this.engine.updateFrustum();
      this.avatars.update(dt);
      this.grenades.update(dt);
      this.fx.update(dt);
      if (this.dust) this.dust.update(real);
      this.level.update(dt, this.time);
      this.level.followShadow(this.player.renderFeet);
      this.flashlight.update(dt);
      const speccing = this._spectate();
      if (this.weapons.current) this.weapons.current.vm.group.visible = !speccing && !this.player.dead;
      const indoor = this.level.isIndoor(this.engine.camera.position) ? 1 : 0;
      if (indoor !== this.audio.indoor) this.audio.setIndoor(indoor);
      this.audio.updateListener(this.engine.camera);
      this._sendState(real);
      this.hud.update(real);
    } else {
      // Menue: langsame Kamerafahrt um die Ruine
      this.menuT += real;
      const t = this.menuT * 0.04;
      const cam = this.engine.camera;
      const ms = this.level.M.MAP_SIZE;
      const hof = this.level.mapId === 'hof';
      cam.position.set(Math.sin(t) * ms.w * (hof ? 0.38 : 0.5), (hof ? 11 : 7) + Math.sin(t * 0.7) * 1.5, Math.cos(t) * ms.d * (hof ? 0.4 : 0.54));
      cam.lookAt(0, 2, 0);
      this.physics.step(real);
      this.fx.update(real);
      if (this.dust) this.dust.update(real);
      this.level.update(real, this.time);
      this.level.followShadow(cam.position);
      this.flashlight.update(real);
    }
    if (this.state === 'play') this.engine.adaptResolution(real);
    this._benchMenu(real);
    if (this.mapView && this.mapView.open && (this.state === 'play' || this.state === 'dead')) {
      this.mapView.update(real);
      this.mapView.render();
    } else this.engine.render(real, this.time);
    i.endFrame();
  }
}

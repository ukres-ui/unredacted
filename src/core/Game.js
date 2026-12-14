import * as THREE from 'three';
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
import { Enemies } from '../ai/Enemies.js';
import { Hud } from '../ui/Hud.js';
import { Medical } from '../player/Medical.js';
import { Director } from './Director.js';
import { Loot } from './Loot.js';
import { Menu } from '../ui/Menu.js';

// Spielablauf: Laden, Menue, Spielschleife, Tod und Neustart. (UE: GameMode + GameInstance.)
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
    this.menu = new Menu(this);
    this.hud = new Hud(this);
    this.state = 'loading';
    this.hitStopUntil = 0;
    this.time = 0;
    this.last = performance.now();
    this.menuT = 0;
    this.settings.onChange((k, v) => { if (k === 'volume') this.audio.setVolume(v); });
    this.input.onLockChange = (locked) => {
      if (!locked && this.state === 'play') this.pause();
    };
    addEventListener('keydown', (e) => {
      if (e.code === 'KeyR' && this.state === 'dead') this.respawn();
    });
  }

  async load() {
    const steps = { done: 0, total: 1 };
    const report = (label) => {
      const a = this.assets.total ? this.assets.done / this.assets.total : 0;
      const s = this.audioTotal ? this.audioDone / this.audioTotal : 0;
      this.menu.progress(a * 0.75 + s * 0.25, label);
    };
    this.assets.onProgress = () => report();
    try {
      // Alle grossen Dateien sofort parallel anfordern (der Cache in Assets verhindert doppeltes Laden)
      this.prefetch();
      await this.physics.init();
      this.audioDone = 0;
      this.audioTotal = 152;
      const audioP = this.audio.load(new URL('assets/audio/', document.baseURI).href, () => { this.audioDone++; report(); });
      this.level = new Level(this);
      this.menu.progress(0.02, 'Tatort wird aufgebaut …');
      await this.level.build();
      this.player = new Player(this);
      this.player.init();
      this.medical = new Medical(this);
      this.fx = new Effects(this);
      this.grenades = new GrenadeSystem(this);
      this.flashlight = new Flashlight(this);
      this.body = new PlayerBody(this);
      this.weapons = new WeaponManager(this);
      this.enemies = new Enemies(this);
      this.menu.progress(0.5, 'Ausruestung und Personen werden geladen …');
      await Promise.all([this.body.load(), this.weapons.load()]);
      this.menu.progress(0.8, 'Wegenetz der KI wird berechnet …');
      await this.enemies.load();
      this.ai = this.enemies;
      this.director = new Director(this);
      this.loot = new Loot(this);
      await this.loot.load();
      await audioP;
      this.menu.progress(0.95, 'Shader werden vorbereitet …');
      this.engine.camera.position.set(9, 2.2, 42);
      this.engine.camera.lookAt(0, 1.4, 20);
      // Vorwaermen: auch spaeter erscheinende Dinge (Explosion, Beute, Nachschub-Gegner) jetzt kompilieren
      const warm = new THREE.Group();
      this.engine.scene.add(warm);
      this.fx.prewarm(warm);
      this.loot.prewarm(warm);
      const hidden = this.enemies.list.filter((e) => !e.root.visible);
      for (const e of hidden) e.root.visible = true;
      try { await this.engine.renderer.compileAsync(this.engine.scene, this.engine.camera); } catch (e) { /* egal */ }
      for (const e of hidden) e.root.visible = false;
      warm.removeFromParent();
      this.fx.chunkList?.forEach((c) => { this.physics.removeBody(c.body); c.mesh.removeFromParent(); });
      if (this.fx.chunkList) this.fx.chunkList.length = 0;
      this.fx.pools?.forEach((p) => p.mesh.removeFromParent());
      if (this.fx.pools) this.fx.pools.length = 0;
      this.state = 'menu';
      this.menu.ready();
      this.engine.renderer.setAnimationLoop(() => this.frame());
    } catch (e) {
      console.error(e);
      this.menu.error(e.message || String(e));
    }
  }

  prefetch() {
    const M = (n) => `assets/models/${n}.glb`;
    const list = ['vm_pistol_rig', 'g17', 'vm_ak74m_rig', 'vm_knife_rig', 'm67', 'enemy_operator', 'player_body',
      'med_bandage', 'med_pills', 'med_ifak', 'med_injector', 'container', 'jersey_barrier', 'concrete_pipe', 'sandbags', 'pallet_box',
      'ph_barrel_01', 'ph_barrel_03', 'ph_wooden_crate_01', 'ph_cardboard_box_01', 'ph_metal_trash_can', 'ph_old_tyre',
      'ph_utility_box_02', 'ph_wetfloorsign_01', 'ph_steel_frame_shelves_01', 'ph_exterior_aircon_unit', 'ph_flood_lights',
      'ph_portable_generator', 'ph_hanging_industrial_lamp', 'ph_mounted_fluorescent_lights', 'ph_old_military_crate',
      'ph_wooden_military_crate', 'ph_metal_jerrycan', 'ph_cement_bag', 'ph_plastic_crate_01', 'ph_power_box_01',
      'ph_security_camera_01', 'ph_modular_chainlink_fence', 'g17_lod'];
    for (const n of list) this.assets.gltf(M(n)).catch(() => {});
  }

  // Grafikkarte hat aufgegeben (meist voller Grafikspeicher): Hinweis zeigen und mit kleineren Texturen neu laden
  onContextLost() {
    if (this.contextLost) return;
    this.contextLost = true;
    const s = this.settings;
    const tm = s.get('textureMax');
    if (tm > 1024) s.set('textureMax', tm / 2);
    else if (s.get('shadows') > 1) s.set('shadows', 1);
    else if (s.get('renderScale') > 0.75) s.set('renderScale', 0.75);
    try { sessionStorage.setItem('unredacted.recovered', '1'); } catch (e) { /* egal */ }
    const d = document.createElement('div');
    d.className = 'recover';
    d.textContent = 'Grafikspeicher voll – das Spiel startet gleich mit geringerer Texturqualität neu …';
    document.body.appendChild(d);
    setTimeout(() => location.reload(), 1800);
  }

  async start(mode = null) {
    this.input.lock();
    // Modus waehlen: beim ersten Start oder bei Wechsel neu aufbauen
    if (mode && (mode !== this.director.mode || !this.started)) { this.director.mode = mode; this.player.respawn(); this.weapons.refill(); this.medical.reset(); this.director.restart(); }
    else if (!this.started) this.director.restart();
    this.started = true;
    try { await this.audio.ctx.resume(); } catch (e) { /* egal */ }
    this.menu.hideAll();
    this.hud.show(true);
    this.state = 'play';
    this.startTime = performance.now() / 1000;
    if (!this.weapons.current) this.weapons.switchTo(0);
    this.player.respawn();
    if (!this.loopsStarted) {
      this.loopsStarted = true;
      this.audio.loop('amb1', 'amb_city', 0.55, 'amb');
      this.audio.loop('amb2', 'amb_wind', 0.32, 'amb');
      this.audio.loop('gear', 'gear_loop', 0);
      this.audio.loop('breath', 'breath_loop', 0);
      for (const p of this.level.hums) this.audio.play('amb_hum', { pos: p, loop: true, volume: 0.35, maxDist: 1e9, delay: false, reverb: 0.05, pitch: 0 });
    }
  }

  pause() {
    this.state = 'pause';
    this.menu.show('pause');
    this.hud.show(false);
  }
  resume() {
    this.audio.resume();
    this.menu.hideAll();
    this.hud.show(true);
    this.state = 'play';
    this.input.lock();
  }

  respawn() {
    this.player.respawn();
    this.medical.reset();
    this.loot.clear();
    this.weapons.refill();
    this.director.restart();
    this.grenades.clear();
    this.hud.fade(false);
    this.menu.hideAll();
    this.hud.show(true);
    this.state = 'play';
    this.input.lock();
  }

  onPlayerDeath() {
    this.state = 'dying';
    this.director.onPlayerDeath();
    setTimeout(() => {
      this.hud.fade(true);
      setTimeout(() => {
        this.state = 'dead';
        this.menu.show('dead');
        this.input.unlock();
      }, 900);
    }, 1300);
  }

  hitStop(t) { this.hitStopUntil = performance.now() / 1000 + t; }

  // Granate explodiert
  explode(pos, data) {
    const p = this.player;
    this.fx.explosion(pos);
    this.audio.play('explosion', { pos, volume: 1.0, maxDist: 600, reverb: 0.75, ref: 8, pitch: 0.05 });
    setTimeout(() => this.audio.play('debris', { pos, volume: 0.7, maxDist: 80, reverb: 0.3 }), 350);
    this.ai?.noise(pos, 160, 'shot');
    this.enemies.explosion(pos, data);
    // Wucht auf bewegliche Teile
    for (const s of this.physics.synced) {
      const t = s.body.translation();
      const c = new THREE.Vector3(t.x, t.y, t.z);
      const d = c.distanceTo(pos);
      if (d > data.damageRadius) continue;
      const los = this.physics.lineOfSight(pos.clone().add(new THREE.Vector3(0, 0.25, 0)), c);
      const dir = c.clone().sub(pos).normalize().add(new THREE.Vector3(0, 0.6, 0)).normalize();
      const k = s.body.mass() * data.impulse * 0.12 / (1 + d * d * 0.25) * (los ? 1 : 0.25);
      s.body.applyImpulseAtPoint({ x: dir.x * k, y: dir.y * k, z: dir.z * k }, { x: t.x + (Math.random() - 0.5) * 0.2, y: t.y + 0.1, z: t.z }, true);
    }
    // Spieler
    const d = p.chest.distanceTo(pos);
    const los = this.physics.lineOfSight(pos.clone().add(new THREE.Vector3(0, 0.3, 0)), p.chest);
    if (d < data.damageRadius) {
      const k = Math.max(0, 1 - Math.max(0, d - data.lethalRadius) / (data.damageRadius - data.lethalRadius));
      const dmg = (d < data.lethalRadius ? data.maxDamage * (1 - d / data.lethalRadius * 0.5) : data.maxDamage * 0.45 * k) * (los ? 1 : 0.2);
      if (dmg > 1) p.damage(dmg, pos, 'blast');
    }
    const strength = Math.max(0, 1.4 - d / 20);
    p.addShake(strength);
    p.addPunch(-strength * 6, (Math.random() - 0.5) * strength * 6, (Math.random() - 0.5) * strength * 8);
    if (d < 14) this.audio.stun(Math.min(1, 1.2 - d / 14), 2 + (14 - d) * 0.35);
    const bc = this.engine.bodycam.u;
    bc.uStun.value = Math.max(bc.uStun.value, Math.max(0, 1 - d / 12));
    bc.uFlash.value = Math.max(bc.uFlash.value, los ? Math.max(0, 1 - d / 20) * 0.1 : 0);
    // Druckwelle auf dem Bild
    const ndc = pos.clone().project(this.engine.camera);
    if (ndc.z < 1 && Math.abs(ndc.x) < 1.4 && Math.abs(ndc.y) < 1.4) {
      bc.uShockCenter.value.set(ndc.x * 0.5 + 0.5, ndc.y * 0.5 + 0.5);
      bc.uShockTime.value = 0;
      bc.uShockStrength.value = Math.max(0, 1.2 - d / 30);
    }
  }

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

    if (this.state === 'play' || this.state === 'dying') {
      if (this.state === 'play') {
        this.player.look(i.mouse.dx, i.mouse.dy);
        this.player.readInput();
        if (i.hit('help')) this.hud.toggleHelp();
        if (i.hit('resetEnemies')) this.director.restart();
      }
      const alpha = this.physics.step(dt, (h) => this.player.fixed(h));
      this.enemies.postPhysics();
      this.player.update(dt, alpha);
      this.medical.update(dt);
      this.body.update(dt);
      this.weapons.update(dt);
      this.engine.updateFrustum();
      this.enemies.update(dt);
      this.director.update(dt);
      this.loot.update(dt);
      this.grenades.update(dt);
      this.fx.update(dt);
      this.level.update(dt, this.time);
      this.level.followShadow(this.player.renderFeet);
      this.flashlight.update(dt);
      const indoor = this.player.indoor > 0.5 ? 1 : 0;
      if (indoor !== this.audio.indoor) this.audio.setIndoor(indoor);
      this.audio.updateListener(this.engine.camera);
      this.hud.update(real);
    } else {
      // Menue: langsame Kamerafahrt ueber den Hof
      this.menuT += real;
      const t = this.menuT * 0.05;
      const cam = this.engine.camera;
      cam.position.set(9 * Math.cos(t) - 2, 2.4 + Math.sin(t * 0.7) * 0.3, 40 + Math.sin(t) * 3);
      cam.lookAt(0, 1.5, 18);
      this.physics.step(real);
      this.enemies.postPhysics();
      this.fx.update(real);
      this.level.update(real, this.time);
      this.level.followShadow(new THREE.Vector3(0, 0, 25));
      this.flashlight.update(real);
    }
    if (this.state === 'play') this.engine.adaptResolution(real);
    this.engine.render(real, this.time);
    i.endFrame();
  }
}

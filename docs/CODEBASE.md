# UNREDACTED – Codebase-Handbuch

Stand: 15.12.2026 (Commit `49a3692`). Diese Datei erklärt, wie der Code aufgebaut ist, wie die Teile zusammenspielen und wo man was ändert.
Für Spielstand und Neuigkeiten: `docs/STAND_ONLINE.md`. Für Steuerung: `README.md`. Für Quellen/Lizenzen: `CREDITS.md`.

---

## 1. Überblick in 30 Sekunden

UNREDACTED ist ein Bodycam-Shooter im Browser mit Online-PvP.

| Teil | Technik |
|---|---|
| Grafik | three.js 0.187 (WebGL), eigene Nachbearbeitung (Bodycam-Look) |
| Physik | Rapier 0.21 (`@dimforge/rapier3d-compat`, WASM) |
| Bauen | Vite 8 (`base: './'`), Dev-Server Port 4317 |
| Server | Cloudflare Worker + Durable Objects (`server/worker.js`) |
| Spiellogik | `src/shared/Room.js` – **läuft identisch auf dem Server und offline im Browser** |
| Hosting | GitHub Pages (`https://ukres-ui.github.io/unredacted/`), baut bei jedem Push auf `main` neu |

**Grundidee:** Der Server ist der Chef (autoritativ). Er rechnet Leben, Treffer-Prüfung, Runden, Spawns und Bots. Der Browser zeigt alles an, bewegt den eigenen Spieler selbst und *meldet* Schüsse und Treffer. Der Server prüft jede Meldung, bevor er Schaden verteilt.
Ohne Online-Server (z. B. auf GitHub Pages) läuft genau derselbe `Room` im Browser (`LocalLink` in `Net.js`) – dann spielt man gegen Bots.

---

## 2. Starten, bauen, veröffentlichen

| Was | Wie |
|---|---|
| Spielen lokal | Doppelklick `UNREDACTED starten.cmd` (startet `vite`, öffnet Chrome/Edge mit eigenem Profil auf der starken Grafikkarte) |
| Entwickeln | `npm run dev` → http://localhost:4317 |
| Bauen | `npm run build` → `dist/` |
| Echter Server lokal | `UNREDACTED Mehrspieler lokal.cmd` bzw. `npm run server` (baut + `wrangler dev` auf Port 8787) |
| Online stellen | `UNREDACTED online stellen.cmd` bzw. `npm run deploy` (Philipp muss sich selbst mit `wrangler login` anmelden) |
| GitHub Pages | Push auf `main` → Workflow baut und veröffentlicht |

**Nur beim Entwickeln** (in `src/main.js` / `vite.config.js`):
- `window.__game` – das ganze Spiel zum Nachsehen in der Konsole.
- `window.__shot('name')` – speichert ein Bild nach `SourceArt/_tmp/shots/name.jpg` (über `POST /__shot`).
- `window.__exportBake()` – exportiert Geometrie + Lampen nach `SourceArt/_tmp/bake/` (über `POST /__save`) für das Licht-Backen.
- URL-Parameter `?map=hof` bzw. `?map=ruine` erzwingt eine Karte.

---

## 3. Ordnerkarte

```
index.html            Grundgerüst: Canvas, Menü, HUD, Karte (M), Lade-Balken
src/main.js           Einstieg: erzeugt Game, Dev-Helfer
src/style.css         Aussehen von Menü/HUD/Karte (Akten-Look, Monospace)
src/core/             Motor: Game (Ablauf), Engine (Renderer), Physics, Assets, Input, Settings, Hilfen
src/shared/           Läuft auf Server UND Client: Room (Spiellogik), collide (Sicht/Kugel), maps/*
src/net/              Net (Verbindung, Interpolation), Avatars (andere Spieler/Bots)
src/player/           Player (Bewegung), PlayerBody (eigener Körper), Medical (Medizin, in PvP aus)
src/weapons/          WeaponManager, Firearm, Viewmodel, Ballistics, Knife, Grenade, Flashlight, MedItem
src/world/            Level (baut die Karte), Materials (Oberflächen-Shader), Details (Einrichtung, Zargen …)
src/fx/               Effects (Partikel, Decals, Hülsen), AirDust (Schwebstaub)
src/render/           BodycamPass + AutoExposurePass (Nachbearbeitung)
src/ui/               Hud, Menu, MapView (taktische 3D-Karte, Taste M)
src/audio/            AudioSystem (3D-Ton, Hall, Betäubung)
src/data/             weapons.json, movement.json (alle Spielwerte)
src/ai/               ALT (Einzelspieler-KI), wird nicht mehr geladen – außer Ragdoll.js
server/worker.js      Cloudflare Worker + Durable Object RoomDO
public/assets/        audio, decals, hdri, lightmaps, models, textures
tools/                Python-Werkzeuge (Downloads, Sound-Zuschnitt, Backen, Vereinfachen) + tools/blender/
SourceArt/            Original-Downloads, Sicherungen, Prüfbilder (nicht im Spiel)
docs/                 Diese Datei, STAND_ONLINE, UE5_PORTIERUNG, Karten-Layouts
```

---

## 4. Ablauf eines Spiels

### 4.1 Laden (`Game.load()` in `src/core/Game.js`)
1. `physics.init()` (Rapier-WASM), dann Töne laden (`AudioSystem.load`, ca. 152 Dateien laut `public/assets/audio/manifest.json`).
2. **Karte wählen:** `?map=` → sessionStorage `unredacted.join` / `unredacted.map` → Standard `'ruine'`.
3. `Level.build()` – Welt bauen (siehe Abschnitt 7).
4. `Player.init`, `Effects`, `GrenadeSystem`, `Flashlight`, `PlayerBody`, `WeaponManager`.
5. `Avatars` (auch als `game.enemies` verfügbar, damit die Waffen darauf zielen können).
6. Vorwärmen: `renderer.compileAsync`, `Effects.prewarm`, `AirDust.collectLights()`, `MapView.warm()`.
7. `renderer.setAnimationLoop(frame)`.

**Zustände** (`game.state`): `loading` → `menu` → `play` ⇄ `dead`.

**Beitreten** (`game.join(server, name)`): `net.connect`. Wenn der Server eine andere Karte hat als die geladene, merkt sich das Spiel den Wunsch in sessionStorage und lädt die Seite neu (`location.reload`), danach tritt es automatisch bei.

### 4.2 Ein Bild (`frame()`)
Reihenfolge pro Bild:
1. Hit-Stop (kurze Zeitlupe nach Messertreffer), Abklingen der BodycamPass-Effekte.
2. `net.update` – Nachrichten vom Server abarbeiten.
3. `physics.step(dt, player.fixed)` – feste 60 Hz, höchstens 4 Unterschritte.
4. `avatars.postPhysics` → `player.update` → `body` → `weapons` → Kamera-Sichtkegel → `avatars.update` → `grenades` → `fx` → `dust`.
5. `level.update` (Lampen flackern, Details ein/aus) und `followShadow` (Mond-Schatten alle 2 Bilder).
6. `flashlight`, Zuschauen (Spectate), Innen/Außen-Hall, `_sendState` (20× pro Sekunde), `hud.update`.
7. Rendern (oder `MapView.render()`, wenn die Karte offen ist). Im Menü kreist die Kamera langsam.
8. `adaptResolution` – senkt die Auflösung automatisch (0,7–1,0), wenn es ruckelt (Einstellung `autoRes`).

### 4.3 Netz-Ereignisse (`Game._event`)
`spawn`, `shot`, `hit`, `kill`, `nade`, `boom`, `msg`, `sec`, `round`, `gone`.
`game.explode()` macht nur Bild + Stoß auf Physik-Teile; den Schaden rechnet der Server.

---

## 5. Netzwerk

### 5.1 Server (`server/worker.js`, `wrangler.toml`)
- `GET /api/rooms` → Status aller Server (Spieler, Bots, Modus, Karte).
- `/ws/<id>` → WebSocket zum Durable Object `RoomDO` (ein `Room` + Takt alle 50 ms; Takt stoppt, wenn leer).
- Alles andere: statische Dateien aus `dist/` (`env.ASSETS`).

### 5.2 Server-Liste und Modi (`src/shared/Room.js`)
| Server | Modus | Karte |
|---|---|---|
| server-1 | rounds (Team-Runden) | ruine |
| server-2 | rounds | hof |
| server-3 | tdm | hof |
| server-4 | ffa | ruine |

| Modus | Werte |
|---|---|
| rounds | mit Bots auf 8 auffüllen, max. 10, Runde 150 s, Vorbereitung 6 s, Nachlauf 6 s, Sieg bei 7, Seitenwechsel nach 6 |
| tdm | Respawn 4 s, 50 Abschüsse, 600 s |
| ffa | auf 6 auffüllen, max. 12, 25 Abschüsse |

Teams: A = **SEK**, B = **BANDE**. Waffen-IDs: `g17`, `ak74m`, `knife`, `m67`. Protokoll-Version: `PROTOCOL = 3`.

### 5.3 Nachrichten Client → Server
| `t` | Bedeutung |
|---|---|
| `hello` | Name, Protokoll-Version |
| `st` | eigener Zustand (Position, Blick, Haltung, Lehnen, Waffe, Flags), 20 Hz |
| `shot` | Schuss abgegeben (für Ton/Mündungsfeuer bei anderen) |
| `hit` | Treffer-Behauptung `{v: Opfer, part, w: Waffe, o: Ursprung, p: Punkt, en: Energie, heavy}` |
| `nade` / `boom` | Granate geworfen / explodiert |
| `fall` | Fallschaden |
| `ping` / `lat` | Laufzeit messen / melden |
| `team` | Team wechseln |

**Flag-Bits** im Zustand: 1 Zielen, 2 Sprinten, 4 Lampe an, 8 Nachladen, 16 Benutzen (T halten = Ziel sichern).

### 5.4 Nachrichten Server → Client
- **Schnappschuss** `{t:'s', T, e:[[id,x,y,z,yaw,pitch,st,lean,w,fl,hp], …], ev:[…]}` – Positionen aller Spieler + Ereignisse.
- **Meta** `{t:'m', mode, ph, tl, sc, rn, att, list}` alle 0,5 s – Phase, Restzeit, Punktestand, Runde, Angreifer-Team, Spielerliste.
  Spielerliste-Zeile: `[id, name, team, istBot, kills, deaths, lebt, punkte, ping]`.

### 5.5 Treffer-Prüfung (`Room._claimHit`)
Der Server glaubt dem Client nicht blind:
- Schussrate begrenzt, Ursprung höchstens 3,2 m vom Schützen entfernt, Reichweite der Waffe.
- Opfer-Position aus dem Verlauf der letzten 1 s (Verzögerung ausgleichen).
- `bulletClear` – keine feste Wand dazwischen (Holz lässt durch).
- Schaden × Multiplikatoren aus `weapons.json` (Kopf, Gliedmaßen, Weste).

### 5.6 Runden-Ablauf
Phasen: `wait` → `prep` → `live` → `post` → `end`.
Ziele: Angreifer halten im Zielbereich T (Flag 16) für `SECURE_TIME = 6 s`.
Spawns: Team-Runden je Seite fest; TDM/FFA bewertet freie Spawnpunkte nach Abstand und Sichtlinie zu Gegnern.

### 5.7 Bots (im `Room`, also auf dem Server)
- Wahrnehmung alle 0,15 s: Sichtweite hängt ab von Licht (Lampe an), drinnen/draußen, Haltung und ob geschossen wird.
- Kampf: drehen zum Ziel, ducken, Feuerstöße (`_botShoot`) mit Trefferwahrscheinlichkeit.
- Sonst: Patrouille auf dem Wegpunkt-Netz, Ziele angreifen/verteidigen, Position halten.
- **Wegpunkt-Netz** (`graph(M)`): Kanten, wenn zwei Punkte höchstens 12 m auseinander, höchstens 0,3 m Höhenunterschied und frei begehbar sind (`walkClear` auf 0,45 m und 1,3 m Höhe, ±0,3 m seitlich, Boden darunter). Dazu `LINKS` (Treppen, Sprünge, auch Einbahn). Wegsuche mit A*.

### 5.8 Client-Seite (`src/net/Net.js`)
- `fetchRooms()` – Serverliste, ohne Server die eingebaute Offline-Liste.
- `LocalLink` – offline: `offline:<modus>:<karte>` startet einen `Room` im Browser.
- Interpolation: andere Spieler werden **100 ms in der Vergangenheit** gezeigt (`INTERP = 0.1`), Puffer 40 Schnappschüsse, kurzes Vorausrechnen (bis Faktor 1,5), wenn Daten fehlen.
- Ping alle 2 s.

---

## 6. Karten

### 6.1 Format
Eine Karte ist eine JS-Datei in `src/shared/maps/` und besteht **nur aus Quadern** (Boxen). Client (Grafik, Physik) und Server (Sicht/Kugel-Prüfung) lesen dieselben Daten.

Wichtige Exporte: `NAME`, `MAP_SIZE`, `FLOOR2`, `BOX_LIST`, `WALL_LIST`, `ROOMS`, `SPAWNS`, `OBJECTIVES`, `WAYPOINTS`, `LINKS`, `LIGHTS`, `GLASS`, `GRAFFITI`, `DECOR`, `FENCES`, `GROUND_PATCHES`, `ENV` (Boden, Nebel, Mond), `isIndoor(x,y,z)`.

**Box-Arten (`KIND`)** – was eine Box kann:

| kind | blockiert Laufen | stoppt Kugeln | blockiert Sicht | sichtbar |
|---|---|---|---|---|
| wall, floor, prop | ✓ | ✓ | ✓ | ✓ |
| wood | ✓ | – (Durchschuss) | ✓ | ✓ |
| bush | – | – | ✓ (nicht aus der Nähe) | – (Modell kommt extra) |
| fence | ✓ | – | – | – |
| rail | ✓ | – | – | ✓ |
| bound | ✓ | – | – | – (Kartenrand) |
| ghost | ✓ | ✓ | ✓ | – (Modell sitzt drauf) |
| ghostwood | ✓ | – | ✓ | – |
| deco | – | – | – | ✓ |

### 6.2 Bausteine (`maps/builder.js`)
- Planskizzen-Koordinaten: `W(px)` = Welt-x, `Z(py)` = Welt-z (Ruine: `px-30`, `24-py`; Hof: `px-28`, `25-py`).
- `pbox(...)` – eine Box, `wall(axis, c, a, b, y0, top, t, mat, {holes, crown, seed, kind})` – Wand mit Löchern (Türen/Fenster), merkt sich die Wand in `WALL_LIST` (für Details.js).
- `prop(...)`, `stairs(...)`, `rng(seed)` – fester Zufall, damit Server und Client gleich bauen.
- **Achtung:** `ruine.js` hat noch eine **eigene Kopie** des Builders (älter), `hof.js` nutzt `builder.js`.

### 6.3 Die zwei Karten
| | Die Ruine (`ruine.js`) | Der Hinterhof (`hof.js`) |
|---|---|---|
| Größe | 60 × 48 m | 56 × 50 m |
| Etagen | `FLOOR2 = 3.4`, Decke 3.2 | `FLOOR2 = 3.3`, Decke 3.1, Empore 2.8 |
| Inhalt | Fabrik-Wohnheim, U-Treppe, Feuertreppe, Schuttberg, Garten, Schuppen | Vorderhaus mit Kiosk, Durchfahrt, Treppenhaus, Wohnungen, 50-m-Flur oben, Hof, Werkstatt mit Empore, Waschküche, Lager, Straße, Gasse |
| Ziele | A HEIZUNGSKELLER, B SCHLAFSAAL | A WERKSTATT, B WASCHKUECHE |
| Umgebung | Gras, Kulisse, Nebel 0.022, Mond 0.75 | Pflaster, Nebel 0.028, Mond 0.55 |
| Extras | – | `ROOMS` (Raumarten für Einrichtung), gebackenes Licht |

Neue Karte: Datei in `src/shared/maps/` anlegen, in `maps/index.js` (`MAPS`) eintragen, Server in `SERVERS` (Room.js) zuordnen.

### 6.4 Server-Kollision (`src/shared/collide.js`)
`makeWorld(map)` legt die Boxen in ein 4-m-Raster und bietet:
`bulletClear` (feste Boxen), `sightClear` (Sicht-Boxen, Büsche aus der Nähe ignoriert), `walkClear` (Lauf-Boxen ohne Kartenrand), `firstHit`, `inBox`.

---

## 7. Welt bauen (`src/world/Level.js`)

Reihenfolge in `build()`:
1. **Materialien** – nur die, die diese Karte braucht (`Materials.js`).
2. **Umgebung** – HDR-Himmel `kloppenheim_07_2k`, Nebel (FogExp2), Mond als gerichtetes Licht mit Schatten (wird nicht jedes Bild neu berechnet), Himmelslicht.
3. **Boxen** – sichtbare Geometrie je Material + Rapier-Kollision. `fence`/`bound`/`rail` sind eigene Physik-Gruppe (BLOCK), damit Kugeln/Granaten durchgehen.
4. Boden-Optik, **Glas** (Scherben), **Details** (`Details.js`), **Graffiti** (per Strahl auf Wände, alle 4 Ecken müssen auf der Wand liegen), **Decals** (ambientCG: Wasserläufe, Gullys, Asphaltschäden, Reifenspuren; als InstancedMesh, Seed 1337), Ziel-Markierungen.
5. **Requisiten** – Modelle (`PROP_MODEL`), Büsche/Bäume, Kulisse, Zaun (instanziert), DECOR, Kleinkram.
6. **Lampen** – Straßenlaterne (Spot mit Schatten), Sicherheitsstrahler, Arbeitslicht, Feuer, Glühbirnen (Käfig/Industrie), Flackern. Bei Schatten „hoch“ wandert ein Punkt-Schattenlicht (512) zur nächsten Glühbirne.
7. `_finalizeStatic` – statische Geometrie je Material zusammenfassen (`static_<mat>`, weniger Zeichenaufrufe).
8. `_lightmap` – gebackenes indirektes Licht laden (falls `public/assets/lightmaps/<karte>.*` existiert und Einstellung `lightmap` nicht `false`).

### 7.1 Oberflächen (`src/world/Materials.js`)
- `DEFS` – welche Poly-Haven-Textur pro Material (diff/nor/arm, 2K), `LOOK` – Farbe/Rauheit-Feineinstellung.
- `enhanceSurface`-Shader: bricht das Kachelmuster (zweite Abtastung), großflächiger Schmutz, Schmutzkante über jedem Boden (auch OG über `uFloor2`), Pfützen (`uWet`).
- `boxGeometry` – UVs in Metern, damit Texturen auf allen Boxen gleich groß sind.

### 7.2 Einrichtung (`src/world/Details.js`)
- Aus `WALL_LIST`: Innenputz/Tapete, Fußleisten, Türzargen, offene Türblätter, Fensterrahmen, Fensterbänke, Heizkörper, Schalter, Steckdosen, Kabel.
- Aus `ROOMS` + `CATALOG`: ca. 770 Poly-Haven-Scans pro Karte, fester Zufall, Türwege und Bot-Wege bleiben frei.
- Pro Bild: weit entfernte Teile und andere Stockwerke ausblenden.

### 7.3 Licht backen (nur Hinterhof bisher)
1. Einstellung `lightmap: false` (sonst wird alte Geometrie exportiert), Dev-Server starten, Karte laden.
2. In der Konsole: `await __exportBake()`.
3. `BAKE_DEVICE=CUDA blender -b --factory-startup -P tools/bake_lightmap.py -- hof 2048 256` (OptiX stürzt ab → CUDA).
4. Ergebnis: `public/assets/lightmaps/hof.{glb,jpg,json}`. **Nach jeder Wand-/Detail-Änderung neu backen.**

---

## 8. Spieler

### 8.1 Bewegung (`src/player/Player.js`, Werte in `src/data/movement.json`)
- Rapier-Charakter-Controller (Stufen 0,34 m, Boden-Einrasten 0,3 m).
- Haltungen: stehen / ducken / rutschen / liegen, mit Kopffreiheits-Prüfung.
- Sprinten mit Ausdauer, Springen, **Überklettern** (`_tryMantle`: drüber / hoch / hoch-geduckt, 0,35–1,35 m), Rutschen.
- Fallschaden ab 4 m → an den Server (`fall`).
- **Lehnen/Peeken** Q/E mit Wandprüfung, Q+E geduckt = über Deckung spähen.
- Kopfwippen, Schritte (Metall, Glasscherben), Federn für Stauchung/Rückstoß/Wackeln.
- Freies Zielen: Waffe darf sich etwas vor der Kamera bewegen (`aimOff` 0,045, Einstellung `freeAim`).
- Treffer: Blut auf der Linse; Selbstheilung nur bis 40.
- `serverHit`, `respawnAt` – vom Server gesteuert.

### 8.2 Eigener Körper (`PlayerBody.js`)
Sichtbarer Körper + Schatten-Körper (`player_body.glb`). Kopf und Arme werden weggeskaliert (die Arme kommen aus dem Waffen-Rig); kippt beim Runterschauen, damit die Füße sichtbar sind.

### 8.3 Medizin (`Medical.js`, `MedItem.js`)
Verband, Schmerzmittel, IFAK, Adrenalin mit Wunden/Schmerz/Zittern. **In PvP aus** (`game.medical` ist `null`, keine Medizin in der Waffenliste).

---

## 9. Waffen

### 9.1 `WeaponManager.js`
- Lädt `vm_pistol_rig`, `g17`, `vm_ak74m_rig`, `ak74m_fjh` (HQ), `vm_knife_rig`, `m67`.
- `_buildPistol`: setzt die Glock 17 in das Pistolen-Rig (Maßstab 186/157), legt Anschlusspunkte an (Mündung, Auswurf, Kimme, Korn, Lampe).
- `_buildRifle` / `_swapRifle`: das HQ-AK wird teilweise auf Knochen gesetzt (Gehäuse PBody, Verschluss Rif, Abzug, Sicherung, Magazin Pmag + Kopie Pmag2) – alle Animationen bleiben.
- Liste: `[pistol, rifle, knife, grenade]` (Tasten 1–4). Wechseln, Schnell-Granate (G), Schnell-Messer (V).
- R tippen = nachladen, R halten 0,3 s = Magazin prüfen.
- `hitscan()`: `traceBullet` + Avatare treffen → **erst `shot` senden**, dann `_hitEnemy` (sendet `hit`) bzw. `_hitSurface` (Einschlag-Effekte).

### 9.2 `Firearm.js` (Glock, AK)
Schießen mit Rückstoßmuster (erst hoch, dann seitliches Wandern), Streuung (Hüfte/Zielen/Bewegung/Hitze/Luft), Mündungsfeuer, Hülsen, Kamera-Wackeln, Staub-Druckwelle, Nachladen mit Varianten und **Patzern unter Stress**, fallendes Physik-Magazin, Zielen-Übergang, Lauf-/Renn-Schleifen.

### 9.3 `Viewmodel.js`
- Kamera-Knochen des Rigs wird auf die Spielkamera gelegt.
- `SHRINK = 0.12`: das ganze Rig wird Richtung Kamera verkleinert → Waffe steckt nicht in Wänden.
- Zielen: Kimme und Korn werden auf die Bildmitte ausgerichtet. Federn für Schwanken/Rückstoß. `hipPos/hipRot` = Hüft-Haltung.
- `socketWorld()` rechnet den Schrumpf wieder heraus (für Mündung in der echten Welt).

### 9.4 Kugeln (`Ballistics.js`)
`traceBullet`: bis 5 Treffer, Durchschuss nach Widerstand (Holz 1, Kiste 0,3, Pappe 0,25, Fleisch 3), Dicke wird mit einem Rückwärts-Strahl gemessen, Energie nimmt ab.

### 9.5 Messer, Granate, Lampe
- `Knife.js`: Clips als Abschnitte eines Clips (30 fps), Ausfallschritt, 7 Strahlen im Fächer, Hit-Stop, Blut.
- `Grenade.js`: M67-Modell, LMB werfen / RMB rollen; `GrenadeSystem`: Physik-Kugel, Abprall-Töne, Bügel fliegt weg, Zünder 3,8 s → `game.explode`, Netz `nade`/`boom`.
- `Flashlight.js`: SpotLight (2200, Schatten 1024) + Streulicht + sichtbarer Lichtkegel; an der Glock-Lampe, sonst Helmlampe.

### 9.6 Werte (`src/data/weapons.json`)
| | Glock 17 | AK-74M |
|---|---|---|
| Magazin / Reserve | 17 / 68 | 30 / 120 |
| Schuss/min | 420 (Einzel) | 650 (Auto) |
| Schaden | 34 | 41 |
| Kopf / Glied / Weste | ×5 / ×0,65 / ×0,45 | ×4 / ×0,7 / ×0,75 |
| Rückstoß (hoch/seitlich) | 3,0° / 1,0° | 2,15° / 1,1° |
| Durchschlag | 0,16 | 0,42 |

Messer 55 / 140 (schwer), Reichweite 1,7 m. M67: 3 Stück, tödlich 5 m, Schaden bis 15 m, max. 260.

---

## 10. Andere Spieler (`src/net/Avatars.js`)
- Pro Spieler/Bot ein `Avatar`. Team A: `enemy_operator.glb` (SWAT), Team B: `opfor_operator.glb` (Tarnfleck).
- Zwei Animations-Schichten (Beine / Oberkörper, `AnimBlend` + `splitClips`).
- Waffe in der rechten Hand (Pistole `g17_lod`, AK aus den HQ-Teilen), linke Hand per Zwei-Knochen-IK am Handschutz.
- **Trefferzonen:** Kapseln zwischen Knochen (`rayCapsule`). `damage()` schickt `hit` an den Server.
- Tod: Ragdoll (`src/ai/Ragdoll.js`), Waffe fällt mit Physik, nach 25 s ausgeblendet.
- Schritte hörbar, Animation seltener bei weit entfernten, die 3 nächsten Lampen sind echte SpotLights. Raycast ignoriert Mitspieler.

---

## 11. Bild

### 11.1 Renderer (`src/core/Engine.js`)
WebGLRenderer ohne MSAA, AgX-Tonemapping, PCF-Schatten, Kamera-Nahebene 0,006.
Kette: `RenderPass` → `GTAO` (wenn `ao`) → `AutoExposurePass` → `UnrealBloom` (schwach, halbe Auflösung) → `BodycamPass` → `OutputPass` → `SMAA`.
Grafikkarte gibt auf (`webglcontextlost`) → Einstellungen senken, neu laden.

### 11.2 `src/render/BodycamPass.js`
- **BodycamPass**: Linsenverzerrung, Farbsäume, Nachschärfen, fotografische Farbe, Sensorrauschen (stärker im Dunkeln), Vignette; Spiel-Effekte: Druckwelle, Schaden, wenig Leben (farblos + Puls), Betäubung, Explosionsblitz, Rückstoß-Verwischer, **Blut auf der Linse** (`BloodLens`, Leinwand mit Dicke + Brechung, trocknet in ca. 8 s).
- **AutoExposurePass**: misst alle 6 Bilder die Helligkeit (Mitte zählt mehr, asynchron), Belichtung 0,35–2,8 ×, heller langsam, dunkler schnell.

### 11.3 Effekte (`src/fx/Effects.js`)
- Texturen werden beim Start gemalt (Canvas): Rauch, Blitz, Loch-Atlas (Beton/Metall/Holz/Holz-Austritt), Blut, Brandfleck, Splitter.
- `Particles`: eigener Punkt-Shader mit Größe/Farbe/Drehung, Ausblenden nahe der Kamera. Systeme: Rauch, Feuer, Funken, Staub, Blut, Brocken, Splitter, Krümel.
- `muzzleFlash`, `impact` (je Material anders), `exitWound`, `bulletHole` (400 Instanzen, an beweglichen Teilen eigenes Mesh), `blood`, `bloodPool`, `explosion` (Licht, Blitz, Feuerball, Rauchsäule, Staubring, Druckring, Physik-Brocken, Brandfleck), `casing` (Physik-Hülsen mit Klimpern, max. 40).

### 11.4 Schwebstaub (`src/fx/AirDust.js`)
2600 Teilchen in einem Würfel um die Kamera. Leuchten nur im Licht (Taschenlampen-Kegel + 4 nächste Lampen inkl. Mündungsblitz). `blast` (Schuss drückt Staub weg), `push` (Einschlag/Explosion). Drinnen dichter.

---

## 12. Oberfläche und Ton

- **`Hud.js`**: sparsam – kein Fadenkreuz, Munition nur kurz, Uhr/Datum (Bodycam-Zeitstempel), Runden-Zeile, Abschussliste, Treffer-Marker, Tab = Punktetabelle, „T halten“-Hinweis, Zuschauen-Text. `CONTROLS` = Tastenliste (auch für Menü).
- **`Menu.js`**: Serverliste (`fetchRooms`), Offline-Knopf, Steuerung, Einstellungen (Zeilen-Tabelle in `settings()`), Quellen. Name in localStorage `unredacted.name`.
- **`MapView.js`** (Taste M): echte 3D-Welt von schräg oben mit Schnittebene (`clippingPlanes`), Bauplan-Schnittflächen aus `BOX_LIST`, Marker für dich, Mitspieler, Ziele. **Gegner nie.** Linksklick = Etage wechseln.
- **`AudioSystem.js`**: 3D-Ton (HRTF bis 25 m), Luftdämpfung, Schallverzögerung (343 m/s), Faltungshall innen/außen (`ir_indoor`/`ir_outdoor`), Kompressor, `stun()` (Tiefpass + Tinnitus), Glasscherben-Schritte werden synthetisch erzeugt. Töne: `public/assets/audio/manifest.json`.
- **Einstellungen** (`Settings.js`, localStorage): `textureMax`, `renderScale`, `autoRes`, `shadows`, `cameraLook`, `fov`, `sensitivity`, `invertY`, `volume`, `dot`, `freeAim`, `ao`, `hints`, `lightmap`.

---

## 13. Kleine Helfer (`src/core/`)
- `Physics.js`: Gruppen `G` (WORLD 1, PLAYER 2, DYNAMIC 4, DEBRIS 8, RAGDOLL 16, ENEMY 32, BLOCK 64), `addStaticBox`, `addStaticTrimesh`, `addDynamic`, `ray()` (liefert `{distance, point, normal, collider, info}`), `lineOfSight`.
- `Assets.js`: GLTF/Textur/HDR laden mit Cache, Texturen auf `textureMax` verkleinern.
- `AnimBlend.js`: Schleifen- und Einmal-Clips mit Überblenden.
- `groundFit.js`: repariert Hüftspuren (Füße auf dem Boden), trennt Ober-/Unterkörper-Clips.
- `geom.js`: Hilfen für Modellachsen (Pistolen-Rahmen, Hauptachse, Punkte).
- `Input.js`: Tastatur/Maus mit Pointer-Lock.

---

## 14. Werkzeuge (`tools/`)
| Datei | Zweck |
|---|---|
| `fetch_polyhaven.py`, `fetch_polyhaven_models2.py`, `fetch_ruine.py`, `fetch_hof.py` | Poly-Haven-Texturen und -Modelle (CC0) holen, Modelle mit gltf-transform zu GLB + WebP |
| `fetch_hq.py` | 2K-Texturen nachladen, ambientCG-Decals aufbereiten |
| `simplify_clutter.py` | Modelle auf Dreiecks-Budget kürzen (Kleinkram 2500, Möbel 6000/8000, Pflanzen 20000) |
| `bake_lightmap.py` | Indirektes Licht in Blender Cycles backen |
| `build_audio.py`, `freesound_search.py` | Freesound-Töne (CC0) suchen, holen, schneiden → OGG + Manifest |
| `export_ue_datatables.py` | Werte als CSV für Unreal |
| `karten_layout_ruine.py` | Kartenentwurf als Bild |
| `blender/build_characters.py` | Figuren aufbereiten + Quaternius-Animationen übertragen |
| `blender/build_viewmodels.py` | Ego-Waffen bauen (Glock in Pistolen-Rig) |

---

## 15. Alter Code (wird nicht geladen)
`src/ai/Enemy.js`, `Enemies.js`, `Navigation.js`, `src/core/Director.js`, `src/core/Loot.js` stammen aus der Einzelspieler-Zeit (Yuka-KI, Recast-Navigation, Wellen, Beute). Keiner davon wird von `main.js` aus erreicht. Nur `src/ai/Ragdoll.js` wird noch benutzt (von Avatars). Die Pakete `yuka` und `recast-navigation` stehen noch in `package.json`.

---

## 16. Bekannte Baustellen
- **Leistung nicht gemessen**: Hinterhof ca. 2800 Zeichenaufrufe pro Bild (Kleinkram instanzieren wäre der nächste Schritt).
- Ruine hat das Fotorealismus-Paket (Details, Einrichtung, gebackenes Licht) noch nicht.
- Ruine: 3 Wegpunkte sind für Bots nicht erreichbar.
- `ruine.js` hat eine eigene Builder-Kopie statt `builder.js`.
- Medizin ist in PvP aus.
- Cloudflare-Server noch nie live deployt.
- Lizenz der Arm-Meshes in den Waffen-Rigs ungeklärt (siehe `CREDITS.md`).

---

## 17. Wo ändere ich was?
| Ich will … | Datei |
|---|---|
| Schaden, Magazin, Rückstoß ändern | `src/data/weapons.json` |
| Laufen, Springen, Ducken anpassen | `src/data/movement.json`, `src/player/Player.js` |
| Rundenzeit, Modi, Server-Liste | `src/shared/Room.js` (`MODES`, `SERVERS`) |
| Bots schlauer/dümmer machen | `src/shared/Room.js` (Bot-Teil, `_botShoot`) |
| Wände, Räume, Spawns, Ziele | `src/shared/maps/<karte>.js` |
| Neue Karte | `src/shared/maps/` + `maps/index.js` + `SERVERS` |
| Texturen/Materialien | `src/world/Materials.js` (`DEFS`, `LOOK`) |
| Möbel, Kleinkram | `src/world/Details.js` (`CATALOG`) und `ROOMS` in der Karte |
| Lampen | `LIGHTS` in der Karte, Lampenarten in `Level._lights` |
| Bodycam-Look, Farbe, Rauschen | `src/render/BodycamPass.js` |
| Helligkeit/Belichtung | `AutoExposurePass` (gleiche Datei) |
| Partikel, Einschläge, Blut | `src/fx/Effects.js` |
| HUD, Menü, Einstellungen | `src/ui/Hud.js`, `src/ui/Menu.js`, `src/core/Settings.js`, `index.html`, `src/style.css` |
| Töne | `tools/build_audio.py` → `public/assets/audio/`, abspielen über `game.audio.play(name, opts)` |
| Waffenhaltung in der Hand | `vm.hipPos/hipRot` in `WeaponManager.js` / `Viewmodel.js` |

## 18. Stand nach dem großen Update (21.12.2026)
Wo dieser Abschnitt älteren Abschnitten widerspricht, gilt dieser. Bauplan mit allen Schnittstellen: `docs/UPDATE_6.md`.

**Licht und Grafikstufen**
- `src/render/Turbo.js` schreibt das Licht aller Lampen beim Laden einmal in ein 3D-Raster (Strahlen gegen die Wände). Alle Stufen lesen es aus.
  `patch` = Potato, `patchQ` = Niedrig (Relief, Glanz, Pfützen), `patchPbr` = Mittel und Hoch (normale Materialien plus Raster; Mond, Taschenlampe und Mündungsfeuer bleiben echte Lichter).
- Eigene Shader-Zusätze an einem Material gehen auf Potato/Niedrig verloren, außer es trägt `userData.turboPre = '<schlüssel>'` (Tarnungen, Einschusslöcher, Graffiti).
- Materialien mit `colorWrite = false` (Schattenkörper) werden dort unsichtbar geschaltet, sonst sieht man sie.
- Hinterhof-Lightmap (`public/assets/lightmaps/hof.*`) wird nicht mehr geladen, solange `lightVolume` an ist.
- `Game._warmUp()` zeichnet im Ladebildschirm alles einmal und lädt alle Texturen hoch: keine Shader-Ruckler beim Einstieg.
- `src/world/lodList.js` (erzeugt von `tools/make_lodlist.mjs`): welche Kleinteile auf Mittel/Hoch als `*_lod.glb` geladen werden. Neue Modelle: erst `tools/make_lods.mjs`, dann `make_lodlist.mjs`.
- Karte (M): Der Schnitt läuft über eine schräge Sichtgrenze (`MapView._cutProjection`), nicht über Clipping-Shader.

**Neu im Spiel**
- `src/player/Mover.js` eigene Stufen- und Kollisionsbewegung (ersetzt Rapiers Autostep, der an Bordsteinen hing).
- `src/core/Progress.js` XP, Stufen, Waffenstufen, Aufträge (nur im Browser gespeichert). `src/ui/{Menu,Loadout,Career,Hud,MiniMap,NameTags}.js`.
- Waffen: Nummern in `Room.WEAPON_IDS` (nur anhängen). Modelle `w_<id>.glb` aus `tools/waffen/specs.mjs` + `prep.mjs`; Hüftposition in `src/weapons/GunModels.js` (`FIT`).
- `src/shared/drones.js` (Server) und `src/weapons/Drone.js` (Bild und Steuerung).
- `src/world/Life.js` Tauben, Ratten, Radio, Zerstörbares, Geheimnisse; Daten je Karte in `export const LIFE`.
- `src/core/FigureAnim.js` Bewegung der Figuren.

**Prüfen ohne Spielstart:** `node tools/test_room.mjs`, `test_net.mjs`, `test_mover.mjs`, `test_drone.mjs`, `test_life.mjs <karte>`, `check_map.mjs <karte>`.
**Prüfen mit Spielstart:** `node tools/bench_weak_pc.mjs <url> <stufe> <bild.jpg> <b> <h> [--gpu]`, dazu die Umgebungsvariablen `POSEN`, `SCHRITTE`, `PROFIL`, `EVAL`. Liegt `tools/SPIEL_GESPERRT`, startet nichts.

## 19. Menü, Anzeige und Kill-Cam (21.12.2026)
- **Aussehen:** Schwarz, Blau (`--mark`), Weiß; Schriften Quantico (Titel, Zahlen) und Saira Semi Condensed (Text), beide OFL.
- **`src/ui/Menu.js`** Reiter oben (`_navItems`), Seiten `play` (Bildkarten `.mcard`), `servers`, `train`, `gear`, `career`, `friends`, `settings`, `guide`, `credits`. `playMode(modus)` sucht den vollsten passenden Server, sonst offline. Bilder: `public/assets/ui/modes/*.jpg`.
- **`src/ui/MenuScene.js`** Soldat und drehbare 3D-Waffe hinter dem Menü. Standplatz je Karte in `SPOT` (Weltkoordinaten, neben einer Laterne), Kamera je Seite in `SEITE`. `leave()` räumt beim Beitreten auf.
- **`src/net/KillCam.js`** `death()` plant, `update()` übernimmt die Kamera, `sample()` liest die alten Bilder aus `net.snaps` (Vorrat 110). `shot()` merkt sich Schüsse. Einstellung `killcam`.
- **`src/ui/Hud.js`** Einstellung `hudFade`: `#ammo`, `#streaks`, `#vit` bekommen die Klasse `away`, wenn nichts passiert.
- Das Lichtraster in `Turbo.js` ist HalfFloat. Mit 8 Bit blieb im Dunkeln nur Rot übrig (rote Flecken).

## 20. Bewegungs- und Schussgefühl (21.12.2026)
Wo dieser Abschnitt Abschnitt 8/9 widerspricht, gilt dieser. Test: `node tools/test_feel.mjs` (echte `Player.js` + Rapier, 20/60/144 Bilder je Sekunde, Server-Prüfung, Schussfolge).
- **Bewegung** (`Player.js`, Werte `movement.json`): Anlauf/Bremsen über Zeiten (`accelTime` 0,11 s, `stopTime` 0,09 s, Richtungswechsel `turnBoost`), Luftsteuerung hält den Schwung, Schwerkraft nach dem Gipfel ×1,35 (`fallGravityMult`), Kantennachlauf 0,12 s, Sprungvormerkung 0,15 s, harte Landung bremst (`landSlow`) außer bei vorgemerktem Sprung/Rutschen. Alles läuft in `fixed(h)` mit 1/60 s, die Kamera interpoliert.
- **Rutschen**: Strg links (`BINDINGS.crouchHold`) oder C im Sprint (`_canSlide`: Tempo > 5 m/s oder Sprint). Schub `slideBoost`, Reibung `slideFriction`, bergab weniger Reibung (Gefälle aus `lastDy`), Lenken `slideSteer`, Abklingzeit `slideCooldown`, Sprung bricht ab und gibt `slideJumpBoost`. Im Stand/Gehen ist Strg nur Ducken. Flagbit 128 im Zustand (`f`) = rutscht (Server maskiert mit 255), `st` bleibt 1 (geduckt).
- **Browser**: `src/core/KeyGuard.js` (von `Game.join/leave/resume` aufgerufen): Vollbild + `navigator.keyboard.lock` (nur im Vollbild wirksam, Einstellung `fullscreenLock`), sonst `beforeunload`-Rückfrage während einer Runde. Vor gewollten `location.reload()` `KeyGuard.allowUnload()`.
- **Server** (`Room.js`): `MOVE_MAX` 11 m/s, `MOVE_BURST` 8 m (legal: Rutschen bis 9,2, Rutsch-Sprung bis 9,6).
- **Waffen**: `Firearm.tryFire` summiert den Schussabstand auf (Feuerrate stimmt bei wenig Bildern), erster Schuss exakt, Rückstoß-Erholung je Waffe (`recoilRecover`), `Viewmodel`-Federn in 4-ms-Schritten, `drawTime`/`sprintToFire` in `weapons.json` (Pistole 0,16 / 0,09 s, Gewehr 0,24–0,25 / 0,15–0,16 s), Wechsel: alte Waffe 0,1 s weg.

## 21. Zusammenführung vom 21.12.2026 abends
- **Serverliste:** `Menu._live()` (Startseite rechts), `refresh(true)` alle 8 s. `Room.status()` liefert `names`; der Worker merkt sich die Liste 3 s. Achtung: `room.bots` ist die Bot-Steuerung, `room.withBots` sagt, ob der Raum Bots hat.
- **Bots:** `src/shared/bots.js`, Ansicht `?botdebug=1` nur offline. **Gegenstände:** `src/shared/gear.js`, Auswahl `GEAR_OFFER`. **Outfits:** `src/shared/cosmetics.js`, `src/net/Outfit*.js`.
- **PCs ohne Grafikkarte:** `weakGpu()` in `Quality.js` (Test: `?schwach`), einfacher Shader `TURBO_LITE`, höchstens 1 Mio. Bildpunkte, `src/render/Occlusion.js` blendet Verdecktes aus. Gemessen Firefox auf Intel UHD: rund 26 fps, Bremse ist der Prozessor (etwa 18 ms je Bild für rund 430 Zeichenaufrufe).
- `PROTOCOL` ist 5.

## 22. Firefox, leichte Figuren, Bot-Stufen (23.12.2026)
Wo dieser Abschnitt älteren widerspricht, gilt dieser.
- **Beitritt in Firefox:** Ein Muster-Shader rechnete sein Rauschen selbst aus, Firefox/Windows brauchte dafür über 30 s. Alle Muster lesen das Rauschen jetzt aus einer 3D-Textur (`src/render/NoiseTex.js`). `Game.join()` ist gegen doppelten Aufruf geschützt und wartet nicht mehr auf den Ton. `_bench()` lässt lange Hänger weg und misst nicht während des Beitritts.
- **Leichte Figuren (Stufen `turbo` und `low`):** `src/net/FigureLite.js` zeigt jede Figur als ein Netz mit einem Material, drei Stufen (`fig_a.glb`, `fig_b.glb`, Wechsel ab 7,5 m und 22 m in `Avatars._setLiteLvl`). Kleidungsbereiche stehen in `figureRegions.js`. Waffen in Händen: `farguns.glb` (`near_<id>`, `far_<id>`, ab 13 m fern). Eigener Körper: `fig_p.glb`. Neu bauen: `node tools/make_figures.mjs`, `node tools/make_farguns.mjs`.
- **`userData.dirty`:** `Turbo.js` sieht eine Figur nur noch durch, wenn `root.userData.dirty` gesetzt ist. Wer einer Figur neue Teile gibt, setzt es auf `true`.
- **Waffen-Optik für andere:** `'lo'` schickt zusätzlich `l` (Lack Haupt/Zweit) und `a2` (Aufsätze Zweit). Der Server prüft und verteilt `meta.gl[id] = [Waffe, Lack, Aufsätze, Zweitwaffe, Lack, Aufsätze]`. Anzeige: `src/net/GunLook.js` (ein Shader für alle Muster), `Avatar.setGuns`.
- **Bot-Stufen:** `BOT_LEVELS` in `src/shared/bots.js` (Leicht, Normal, Schwer, Profi). Training: Einstellung `botLevel`; private Räume: `&bl=` in Adresse und Einladung. Öffentliche Server bleiben auf Normal.
- **Gegenstände:** Alle in `GEAR_THROW`/`GEAR_TAC` sind freigeschaltet. `GearItem` merkt sich die Handhaltung beim Aufbau (`rest`), damit ein später gewählter Gegenstand richtig in der Hand sitzt.
- **Blut:** `Blood.js` zeichnet jede Fleckensorte als ein `InstancedMesh` (`sets`), voll heißt: ältester Fleck der Sorte weg.
- **Mittel/Hoch:** `Turbo._pbrRoot` stellt neue Figuren und Waffen sofort auf das Lampenlicht um, sonst baut der Browser ihre Shader zweimal. Alles, was erst im Spiel auftaucht, muss in `warm` oder in `WARM_OUTFIT`.
- **Einrichtung:** `botLanes(M)` in `Details.js` hält die Strecken zwischen verbundenen Wegpunkten frei. Die festen Möbel (`DECOR`) stehen als Umrisse in `src/shared/maps/moebel.json`; `graph()` in `Room.js` sperrt Strecken hindurch und liefert `solid`, die Möbel, denen Bots ausweichen. Nach Änderungen an `DECOR`: `node tools/make_moebel.mjs`, dann `check_map.mjs`.
- **Westen und Rucksäcke:** Stoffteile ab 3,4 cm Dicke werden als gepolsterte Form gebaut (`softBox`), Teile auf der Brust folgen der Rundung (`wrapTorso`), beides in `OutfitParts.js`.
- **Messen:** `node tools/bench_firefox.mjs --map hof` (Ladezeiten und Bildwerte in Firefox), `node tools/stage.mjs <schritte.json> <bild.jpg> [stufe] [karte]` (Bilderbogen), `node tools/fastbuild.mjs` (schneller Zwischenbau nach `dist`), `node tools/test_botlevel.mjs`.

## 23. Licht, Karten-Optik und Drohne (23.12.2026)
Wo dieser Abschnitt älteren widerspricht, gilt dieser.
- **Tageszeit je Karte:** `ENV.mood` in den Kartendaten (`tag` Ruine, `abend` Güterbahnhof, ohne Angabe `nacht`). Alle Farben und Stärken stehen in `src/world/Moods.js`. `_environment` dreht den Himmel so, dass die Sonne im Bild zur Richtung `dir` passt.
- **Schatten auf den leichten Stufen:** `src/render/WorldShade.js` rechnet beim Laden einmal ein Sonnenbild (`sunMap`) und ein Abstandsraster (`distance`, dunkle Ecken). `Turbo.js` liest beides (`sunVis`, `corner`). Material mit `userData.noSun` wirft darin keinen Schatten. Figuren: `src/net/FigureShadows.js`, ein Zeichenaufruf für alle.
- **Hüllen statt nackter Quader:** `src/world/Dress.js`. `dressBox` baut aus Quadern der Kartendaten Container, Kisten und Stahlkisten, `rubble` legt Brocken auf abgebrochene Mauern (Quader mit `crown`), `weeds` setzt Grasbüschel, `patchShape` franst Wege aus. Kollision bleibt immer der Quader.
- **Horizont:** `src/world/Backdrop.js`, zwei gemalte Bänder (Waldrand, dahinter Häuser und Masten) für Karten mit `ENV.backdrop`.
- **Drohne:** Das Flugverhalten ist reine Rechnung in `src/weapons/droneFlight.js` (Werte in `FLIGHT`, Test `node tools/test_flight.mjs`). Unter `crash` (8,5 m/s senkrecht) prallt sie ab, darüber zündet sie. Der Server (`drones.js`) lässt enge Bögen um Ecken zu (`around`) und sprengt erst, wenn die Drohne 6 Meldungen lang hinter einer Wand steckt.

## 24. Oberfläche als Akte, Visiere, Hände (24.12.2026)
Wo dieser Abschnitt älteren widerspricht, gilt dieser (vor allem Farben und Aufbau aus Abschnitt 18 ff.).
- **Bildsprache:** freigegebene Akte vor der Bodycam-Aufnahme. Papier und Tinte = Inhalt, Textmarker-Gelb (`--mark`, #ffe24a) = gewählt oder bereit, schwarzer Balken = gesperrt (Name beim Zeigen lesbar) oder Knopf, Stempelrot = Warnung. Blau und Rot nur für die Teams. Keine Großschreibung, keine Sperrschrift.
- **Menü (`menu.css`):** links Aktendeckel mit Seiten und Spielerkarte, daneben das Blatt, dahinter das Bild. Die Farben des Blatts sind als Variablen auf `.screen` überschrieben; im Spiel gelten die aus `style.css`. Pfeil hoch/runter wechselt die Seite, Pfeil rechts springt ins Blatt.
- **Anzeige im Spiel (`hud.css`):** Punktetafel und Endbildschirm sind Papier und setzen eigene, dunklere Teamfarben. Beim Start stehen nur `START_KEYS`, mit H die ganze Liste (`Hud.js`).
- **Meldungen** aus `Room.js` stehen in normaler Schreibweise. `Game.js` erkennt den Rundenstart am Text `Los!`.
- **Zielen:** `FIT` in `GunModels.js` hat je Waffe `adsDist`, `adsDrop`, `dotDist`, `sightR`, `railLift`. `Viewmodel` richtet beim Zielen auch nach `sockets.up` aus, die Waffe steht also aufrecht. `_rig()` im `WeaponManager` gibt immer eine Kopie zurück, sonst erben Waffen Teile voneinander.
- **Hände:** `src/weapons/HandPose.js`. `Hand` legt Finger rechnerisch um Zylinder oder Kugel, `ThrowArms` führt Halten, Splint ziehen, Ausholen, Werfen. Griff je Gegenstand in `GRIPS`. Neuer Gegenstand: dort eintragen. Geworfen wird frühestens `PIN_T` + 0,03 s nach dem Drücken.
- **Mindestlicht:** `Turbo.js` (Stufe Niedrig) hellt Waffe und Hände direkt vor der Kamera in dunklen Räumen auf.

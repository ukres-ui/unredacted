# Update 6: Bauplan (verbindlich für alle, die gerade daran arbeiten)

Ziel: schneller, moderner Bodycam-Shooter mit XP, Freischaltungen, neuer Oberfläche, lebendiger Welt. Eigene Namen, eigene Optik
(nichts aus Call of Duty kopieren: keine Namen, Logos, Klänge, Menü-Layouts, Abzeichen). Erst `docs/CODEBASE.md` lesen.

## Regeln
- Mehrere arbeiten GLEICHZEITIG im selben Ordner. Nur die eigenen Dateien ändern. Braucht man etwas in einer fremden Datei: im
  Abschlussbericht genau sagen (Datei, Stelle, Code), nicht selbst ändern. Kein git (kein commit, stash, checkout, add, reset).
- Alles Sichtbare auf Deutsch mit echten Umlauten. Kommentare kurz, deutsch.
- KEINE neuen three.js-Lichter und nie die Zahl sichtbarer Lichter ändern (jede Änderung baut alle Shader neu = Ruckler).
- `settings.get('turbo') === true` = PC ohne echte Grafikkarte: dort keine transparenten Extras, keine zusätzlichen Render-Durchläufe,
  höchstens ein Viertel der Partikel/Tiere. Pro Bild keine neuen Objekte anlegen (Vektoren wiederverwenden).
- Neue 3D-Modelle/Sounds nur CC0, CC-BY, MIT oder selbst erzeugt; Quelle melden. Nichts aus dem Asset-Lager (3D).
- Dev-Server läuft auf http://localhost:4317 (nicht starten/stoppen, kein automatisches Neuladen). Test:
  `EVAL='<js>' node tools/bench_weak_pc.mjs "http://localhost:4317/?map=hof" high SourceArt/_tmp/shots/x.jpg 1366 768 --gpu`
  lädt das Spiel, tritt offline bei, misst, führt EVAL aus (Rückgabe wird gedruckt, darf ein Promise sein), macht ein Bild. Karten: hof, ruine.
  Immer nur ein Test gleichzeitig (Sperrdatei regelt das). Stürzt das Spiel wegen einer fremden halbfertigen Datei ab: 60 s warten, nochmal.
  Kurze Syntaxprüfung: `npx vite build --outDir "$TEMP/unr-build-<name>"`.

## Waffen (`src/data/weapons.json`, `WEAPON_IDS` in Room.js, Reihenfolge = Netznummer)
g17, ak74m, knife, m67, pp19, saiga, ar15, rpk16, deagle, sv98. Felder: cls, klass, unlock (Spielerlevel), falloff [ab m, bis m, Rest-Faktor],
pellets/pelletSpreadDeg (Schrot, damage gilt je Kugel), bolt, scope, desc.
Plätze: `weapons.list[0]` = Zweitwaffe (g17/deagle), `[1]` = Hauptwaffe, `[2]` Messer, `[3]` Granate. `weapons.current.id` = Waffen-id.

## Netz (PROTOCOL 4)
Client -> Server:
- `{t:'lo', p, s, a}`: Ausrüstung (Netznummern Haupt-/Zweitwaffe, a = Bits Aufsätze: 1 Rotpunkt, 2 Schalldämpfer, 4 Griff, 8 großes Magazin). Gilt ab sofort.
- `{t:'st', …, w}`: w = Netznummer der Waffe in der Hand. `f`-Bits: 1 zielen, 2 sprinten, 4 Lampe, 8 nachladen, 16 benutzen, 32 Schalldämpfer.
- `{t:'shot', w, o, e}`: ein Ereignis je Schuss (bei Schrot nur eine Linie, dazu `n` = Kugelzahl).
- `{t:'hit', v, part, w, o, p, en, heavy, n}`: bei Schrot EINE Meldung je getroffenem Gegner, n = Zahl der Treffer-Kugeln (1..9).
- `{t:'streak', k}`: Serienbelohnung zünden, k = 'uav' (3 Abschüsse ohne Tod), 'supply' (5), 'strike' (7, dazu `p:[x,y,z]` Zielpunkt).
Server -> Client (Ereignisse):
- `['kill', killer, opfer, wi, head, flags, distanz]`: flags-Bits: 1 Erster Abschuss des Spiels, 2 Rache, 4 Doppel (<4 s), 8 Mehrfach (3+), 16 Weitschuss, 32 durch Wand, 64 Serie des Opfers beendet.
- `['xp', id, menge, schlüssel, waffennummer]`: Schlüssel: kill, head, assist, first, revenge, double, multi, long, stop, capture, defend, secure, win, match, streak, gunup.
- `['streakup', id, k]` Belohnung verdient; `['streak', id, k, dauer, x, y, z]` gezündet; `['supply', x, y, z]` Kiste liegt da; `['boom', …]` wie bisher.
- `['spawn', …]` wie bisher, bei Gun Game folgt `['gun', id, waffennummer, stufe]`.
- Meta: list-Zeile `[id, name, team, bot, kills, deaths, alive, score, ping, assists, level, farbe]`. `farbe` = Index 0..11 in PLAYER_COLORS (Room.js exportiert die Liste).
  Zusatz `dom:[{id:'A',o:'A'|'B'|null,f:0..1,c:'A'|'B'|null,p:[x,y,z]},…]` im Modus dom; `hello` darf `lvl` (1..60) mitschicken.
Neue Modi: `dom` „Eroberung“ (3 Punkte A/B/C halten, erstes Team mit 150), `gun` „Waffenspiel“ (jeder gegen jeden, jeder Abschuss = nächste Waffe, Messer am Ende gewinnt).

## Fortschritt (`src/core/Progress.js`, liegt in localStorage)
`game.progress`: `.level` (1..60), `.xp`, `.xpInLevel`, `.xpForLevel`, `.addXp(menge, schlüssel, waffenId)`, `.isUnlocked(waffenId)`, `.weaponLevel(id)` (1..10),
`.loadout = {primary:'ak74m', secondary:'g17', att:{ak74m:3,…}, camo:{ak74m:'none',…}}`, `.save()`, `.on(fn)` (fn(ereignis, daten): 'xp','level','unlock','weaponlevel').
Waffenlevel schaltet frei: 2 Rotpunkt, 3 Griff, 4 Schalldämpfer, 5 großes Magazin, danach Tarnungen (camo-ids: none, sand, wald, nacht, rost, gold).

## Waffen-Schnittstelle (`src/weapons/`)
- `await weapons.setLoadout(progress.loadout)`: lädt fehlende Modelle nach, baut list[0]/[1] um. Während des Spiels erst beim nächsten Spawn anwenden.
- `weapons.gunModel(id)` -> Promise `{meshes:[{geometry,material,matrix}], frame:{L,U,R}, muzzle, fore, kind:'pistol'|'long', length}` in echter Größe (Meter,
  Ursprung im Griff) wie bisher `Avatars._rifleFromParts`; für die Waffen anderer Spieler.
- Bilder der Waffen: `public/assets/ui/weapons/<id>.png` (freigestellt, Lauf nach links, 640 px breit, aus den Modellen gerendert).

## Wem gehört was
- WAFFEN: src/weapons/* (außer Flashlight.js), weapons.json, public/assets/models/<waffen>, Waffenklänge, public/assets/ui/weapons.
- FIGUREN: src/net/Avatars.js, src/ai/Ragdoll.js, src/core/AnimBlend.js, groundFit.js, src/player/PlayerBody.js, neu src/ui/NameTags.js.
- SERVER: src/shared/Room.js, src/shared/collide.js, src/net/Net.js, server/*.
- OBERFLÄCHE: src/ui/Menu.js, Hud.js, neu src/ui/*, index.html, src/style.css, src/core/Progress.js, public/assets/ui/* (außer weapons), public/anleitung.html.
- WELT: src/shared/maps/*, src/world/Details.js, src/world/Level.js (NICHT `_lights`, `_updateShadowLamp`, `_streetLamp`, `_splitStatic`, `_finalizeStatic`, `followShadow`), neu src/world/Life.js, src/fx/AirDust.js.
- LEITUNG (Hauptsitzung): Game.js, main.js, Engine.js, Quality.js, Settings.js, Assets.js, Physics.js, Input.js, Player.js, movement.json, Materials.js, BodycamPass.js, Effects.js, Flashlight.js, Lichter in Level.js, AudioSystem.js.

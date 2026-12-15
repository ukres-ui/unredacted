# UNREDACTED Online – Stand 14./15.12.2026 (nachts gebaut, noch UNGETESTET)

## Was neu ist
- **Online-Mehrspieler** über Cloudflare (kostenlos): Workers + Durable Objects. 3 Server:
  - Server 1: Team-Runden (ein Leben, 150 s, Angreifer sichern Ziel A oder B mit **T halten**, Sieg bei 7, Seitenwechsel nach Runde 6)
  - Server 2: Team-Deathmatch (Respawn 4 s, 50 Abschüsse)
  - Server 3: Jeder gegen jeden (Respawn 3 s, 25 Abschüsse)
  - Leere Plätze füllen **Bots** (laufen auf einem Wegpunkt-Netz, hören Schüsse, schießen mit Trefferchance).
- **Offline-Modus**: derselbe Server läuft im Browser (Button „OFFLINE ÜBEN (BOTS)“ oder wenn kein Server erreichbar ist).
- **Neue Karte „Die Ruine“** (60 × 48 m): verlassenes Fabrik-Wohnheim, Rundlauf, eingeschlagene Fenster, Glasscherben (knirschen hörbar!), Graffiti, eingestürzte Halle mit Schuttbergen, U-Treppe + Feuertreppe nach oben, Schlafsaal, Heizungskeller, verwilderter Garten mit Büschen, Schuppen, Container, halb offenes Rolltor (nur geduckt).
- **Peeken**: Q/E lehnt weiter raus (federnd), **Q+E geduckt** = über die Deckung hochspähen. Die anderen sehen das Lehnen.
- **Kamera**: freies Zielen (Waffe schwenkt etwas vor der Kamera, abschaltbar), Kamera kippt beim Drehen leicht, kein Mittelpunkt mehr als Standard.
- **Nachladen**: Waffe kippt, Blick geht runter, **altes Magazin fällt physikalisch zu Boden**, AK wechselt zwischen zwei Nachlade-Animationen, **R halten = Magazin prüfen** (grobe Schätzung statt Zahl).
- **HUD**: Runden-Zeile oben, Abschussliste rechts, Treffer-Marker, Tab = Punkte, Zuschauen über die Bodycam eines Mitspielers (Team-Runden).
- Medizin, Wellen-Modus, alte KI und Parcours sind für PvP rausgenommen (Dateien liegen noch da: src/ai, Director.js, Loot.js, Medical.js).

## Nachtrag (später in der Nacht): zweite Karte, bessere Figuren, Animationen, Bild
- **Neue Karte „Der Hinterhof“** (`src/shared/maps/hof.js`): Berliner Altbau-Block bei Nacht – Straße mit Autos und Kiosk (zerschlagene Schaufenster), Hausdurchfahrt, Treppenhaus mit U-Treppe, Wohnungen in zwei Etagen (Tapete, Dielen, Sofa, Betten), Hof mit halbhoher Mauer, Mülltonnen, Holzverschlag und Feuertonne, Werkstatt mit Hebebühne und Büro-Empore, Waschküche, Lager, Hintergasse mit Containern. Viele kurze Sichtlinien und dunkle Ecken. 10 neue Poly-Haven-Texturen und 20 neue Modelle (alle CC0).
- **Server:** 1 = Team-Runden auf der Ruine, 2 = Team-Runden im Hinterhof, 3 = TDM im Hinterhof, 4 = Jeder gegen jeden auf der Ruine. Wechselt man auf einen Server mit anderer Karte, lädt die Seite die Karte neu und tritt automatisch bei (danach einmal klicken).
- **Karten-System:** alle Karten in `src/shared/maps/` (Bausteine in `builder.js`, Liste in `index.js`). Server-Prüfungen (`collide.js`: `makeWorld(map)`) und Bot-Wegenetz gelten je Karte.
- **Gegner:** Team B ist jetzt ein eigener Tarnfleck-Operator (`opfor_operator.glb`, aus dem FSB-Operator mit Blender + Quaternius-Bewegungen gebaut), Team A bleibt der schwarze SWAT-Operator. Andere halten die AK jetzt mit **beiden Händen** (linke Hand per IK am Handschutz) und zucken bei Treffern mit echten Treffer-Animationen.
- **Nachladen wie Bodycam/Unrecord:** jedes Mal etwas anders (Tempo, Kippwinkel), unter Stress (gerade getroffen, Dauerfeuer) manchmal ein **Patzer** (Magazin klemmt kurz, Klappern, Nachsetzen). Die Brustkamera folgt den Händen verzögert.
- **Bild:** Umgebungsverdeckung (GTAO, abschaltbar), kräftigere Oberflächen-Normalen, radialer Verwischer beim Rückstoß.
- Recherche: Bodycam setzt auf Lumen-Licht, Megascans und viele Nachlade-Varianten mit Fehlern; Unrecord auf freies Zielen, Kamera, die den Händen verzögert folgt, und Bewegungsunschärfe beim Rückstoß. Fotogrammetrie-Menschen wie dort gibt es frei nur mit Anmeldung (Sketchfab/Mixamo) – deshalb Figuren aus dem vorhandenen Bestand.

## Nachtrag 2: Taktische 3D-Karte (Taste M) und Foto-Oberflächen
- **Taste M = taktische Karte** (`src/ui/MapView.js`): die echte 3D-Welt von schräg oben als aufgeschnittenes Architekturmodell (Dächer/obere Etage weggeschnitten, Wandschnitte dunkel mit hellen Kanten wie ein Bauplan). Maus dreht/kippt, Mausrad zoomt, Linksklick wechselt Erdgeschoss/Obergeschoss. Eingezeichnet: du (Pfeil, Blickkegel, Lichtstrahl), Mitspieler (blau, mit Namen), Ziele (Team-Runden). **Gegner werden nie angezeigt.** Während die Karte offen ist, kann man nicht schießen, aber weiterlaufen.
- **Oberflächen** (`src/world/Materials.js`, `enhanceSurface`): Kachelmuster gebrochen, großflächige Verschmutzung, Schmutzkante unten an Wänden, spiegelnde Pfützen auf Straße/Pflaster/Hof (Lampen spiegeln sich).
- **Texturen**: alle Poly-Haven-Texturen jetzt in 2K. Neue Foto-Decals von ambientCG (CC0): Wasser- und Schmutzläufe an Wänden, Gully-/Schachtdeckel, Asphaltschäden, Reifenspuren (`public/assets/decals/`, Werkzeug `tools/fetch_hq.py`).
- Sketchfab-Downloads gehen nur mit Konto/Token – deshalb Poly Haven und ambientCG (frei, ohne Anmeldung).

## Nachtrag 3 (15.12. morgens, getestet)
- **Neues AK-74M** (FJH, Sketchfab, CC-BY, 4K → 2K WebP, `public/assets/models/ak74m_fjh.glb`): wird zur Laufzeit in das Hände-Rig eingesetzt (`WeaponManager._swapRifle`): Gehäuse an PBody, Verschluss an Rif, Abzug/Sicherung, Magazin an Pmag (+ Kopie an Pmag2 fürs Nachladen). Alle Animationen bleiben. Gegner tragen dasselbe Modell (`Avatars._rifleFromParts`). Das fallende Magazin beim Nachladen ist jetzt das echte Modell.
- **AK-Haltung**: tiefer, etwas weiter weg und leicht gekantet (`vm.hipPos/hipRot`), das Gehäuse verdeckt nicht mehr das halbe Bild.
- **Fehler behoben: Gegner ohne Waffe.** Nach dem ersten Tod wurde die Waffe beim Wiederbeleben ohne Größe zurückgesteckt (1 cm groß). Jetzt wird die Größe mit zurückgesetzt.
- **Bild**: Belichtungsautomatik höchstens 2,8-fach statt 7-fach (Nacht bleibt Nacht), Bloom stark reduziert (der Schleier über allem war Bloom), Kamera-Nachschärfung und fotografische Farbabstimmung in `BodycamPass`.
- Putz im Hinterhof: `damaged_plaster` statt `worn_cracked_plaster` (sah aus wie Kopfsteinpflaster).
- M-Karte: HUD (Uhr, Punkte, Abschussliste) wird unter der Karte ausgeblendet; Graffiti werden nicht mehr über Fenster gelegt.
- Test-Hilfe (nur beim Entwickeln): `window.__shot('name')` speichert ein Bild nach `SourceArt/_tmp/shots/`.

## Dateien
- `src/shared/maps/ruine.js`, `src/shared/maps/hof.js` – Karten als Quader (Client und Server identisch), Spawns, Ziele, Wegpunkte
- `src/shared/collide.js` – Sichtlinien/Kugel-Prüfung auf dem Server
- `src/shared/Room.js` – komplette Spiellogik (Server-autoritativ: Leben, Treffer-Prüfung, Runden, Bots)
- `server/worker.js` + `wrangler.toml` – Cloudflare
- `src/net/Net.js` – Verbindung, Offline-Raum, Interpolation (100 ms)
- `src/net/Avatars.js` – andere Spieler/Bots (Figur, Animation, Waffe, Ragdoll, Schritte, Lampen, Treffer)
- `src/world/Level.js` – baut die Karte aus `src/shared/maps/<id>.js` (inkl. Decals)
- `src/ui/MapView.js` – taktische 3D-Karte (M)
- `src/core/Game.js`, `src/ui/Hud.js`, `src/ui/Menu.js`, `index.html`, `src/style.css`
- `src/player/Player.js`, `src/weapons/*` – Peeken, freies Zielen, Nachladen, Treffer an den Server

## Starten
- **Offline / zum Ausprobieren:** `UNREDACTED starten.cmd` (Doppelklick) → „OFFLINE ÜBEN (BOTS)“ oder einen Server wählen.
- **Echter Server lokal:** `UNREDACTED Mehrspieler lokal.cmd` → http://localhost:8787 (zwei Fenster = zwei Spieler).
- **Online stellen:** `UNREDACTED online stellen.cmd` → einmal bei Cloudflare anmelden (eigenes kostenloses Konto), dann kommt ein Link `https://unredacted.<name>.workers.dev`.

## Offen / ungetestet
- Alles ist nur gebaut (`npm run build` lief fehlerfrei), aber **nicht im Browser getestet**. Test geplant um 7:00 (leise).
- Graffiti-Bilder: Die Dunkelkammer war nachts belegt. Erneut versuchen:
  `python "G:\Claude Mind\Asset-Bibliothek\asset.py" malen SourceArt/_tmp/graffiti/auftraege.json SourceArt/_tmp/graffiti --projekt UNREDACTED`
  und die Bilder nach `public/assets/graffiti/` kopieren (Namen: graffiti_tag_1..4, graffiti_skull, graffiti_arrow .png). Bis dahin malt das Spiel Ersatz-Schriftzüge.
- `wrangler dev` / Deploy noch nie gelaufen (npm hat Install-Skripte blockiert; ggf. `npm install-scripts approve workerd esbuild`).
- Sprachchat: später.

## Nachtrag 4 (15.12.2026): Realismus-Paket
- Hinterhof: langer Flur im Obergeschoss über die ganze Hauslänge (px 2..54, ca. 50 m Sichtlinie), Zimmertüren, Deckung an den Seiten, drei Flurlampen, Bot-Wegpunkte ergänzt (200 Knoten, alle erreichbar).
- Rückstoß: deutlich stärker (AK 2.15°/1.1°, Glock 3.0°/1.0°), Muster bei Dauerfeuer (erst hoch, dann seitliches Wandern), Kamera-Rollen und stärkeres Wackeln.
- Schwebstaub `src/fx/AirDust.js`: 2600 Teilchen um die Kamera, leuchten nur im Licht (Taschenlampe, Lampen, Mündungsblitz), Schüsse/Einschläge/Explosionen drücken sie weg.
- Partikel: Mündungs-Druckwelle + stehender Rauchschleier (drinnen dichter), Einschläge mit rieselndem Putzstaub und Druckkranz.
- Licht: die nächste Glühbirne wirft echte Schatten (ein wanderndes Schatten-Licht, nur bei Schatten „hoch“).

## Nachtrag 5 (15.12.2026): Fotorealismus-Paket Hinterhof
- `src/world/Details.js`: Bau-Details aus den Kartendaten (Builder merkt sich jetzt `WALL_LIST`): Innenputz/Tapete auf Aussenwaenden, Fussleisten, Tuerzargen, offene Tuerblaetter mit Klinke, Fensterrahmen mit Kreuz, Fensterbaenke, Heizkoerper unter Fenstern, Lichtschalter, Steckdosen, Aufputzkabel.
- Kleinkram: `ROOMS` in `hof.js` (Raumart je Rechteck), Katalog je Raumart, ~770 Poly-Haven-Scans pro Runde zufaellig (fester Seed) an Waende/Boden gesetzt; Tuerwege und Bot-Wege bleiben frei. Fern- und Stockwerk-Ausblendung im Update.
- Licht gebacken: `__exportBake()` (nur DEV) -> `tools/bake_lightmap.py` (Blender Cycles, CUDA; OptiX stuerzte ab) -> `public/assets/lightmaps/hof.{glb,jpg,json}`. Nur indirektes Licht; direktes Licht bleibt dynamisch. **Nach jeder Aenderung an Waenden/Details neu backen** (Einstellung `lightmap:false` beim Export, sonst wird alte Geometrie exportiert).
- Texturen: Decken `plastered_wall_03`, Flur/Treppenhaus Putz `plastered_wall_03`, Dielen `old_wood_floor`.
- Modelle verschlankt: `tools/simplify_clutter.py` (Kleinkram 2500, Moebel 8000, Pflanzen 20000 Dreiecke).
- Offen: ~2800 Zeichenaufrufe pro Bild (Instanzierung waere der naechste Schritt), Ruine noch ohne dieses Paket.

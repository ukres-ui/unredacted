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

## Dateien
- `src/shared/map.js` – Karte als Quader (Client und Server identisch), Spawns, Ziele, Wegpunkte
- `src/shared/collide.js` – Sichtlinien/Kugel-Prüfung auf dem Server
- `src/shared/Room.js` – komplette Spiellogik (Server-autoritativ: Leben, Treffer-Prüfung, Runden, Bots)
- `server/worker.js` + `wrangler.toml` – Cloudflare
- `src/net/Net.js` – Verbindung, Offline-Raum, Interpolation (100 ms)
- `src/net/Avatars.js` – andere Spieler/Bots (Figur, Animation, Waffe, Ragdoll, Schritte, Lampen, Treffer)
- `src/world/Level.js` – baut die Ruine aus map.js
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

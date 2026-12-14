# UNREDACTED – Arbeitsstand (29.11.2026, dritte Runde)

Browser-Prototyp eines Bodycam-Shooters (three.js 0.187 + Rapier 0.21 + recast-navigation 0.44 + Yuka, Vite 8). Ziel später: Unreal Engine 5.9 (oder vorher Unity).

## Fertig und spielbar
- Start: `UNREDACTED starten.cmd` (Port 4317, eigenes Chrome/Edge-Fenster auf der starken Grafikkarte).
- Alles aus der Anfrage ist drin: Glock 17 + AK-74M mit Ego-Animationen, Parcours mit Zeitmessung, Gehen/Schleichen/Ducken/Kriechen/Sprinten/Rutschen/Klettern/Lehnen, M67-Granate mit Physik und Explosion, Messer mit Ausfallschritt und Hit-Stop, Taschenlampe (Waffenlampe an der Glock), 4K-Boden, Gegner mit KI und Ragdoll, echter Körper, dezenter Bodycam-Look, 136 echte Sounds.
- Per Skript geprüft: Laden ohne Fehler, Glock-Feuer, Waffenwechsel, Messer, Granate (Wurf, Abprall, Explosion, Schaden), Gegner-Tod mit Ragdoll, Klettern über Wand 1 und 2, Rutschen, Hinlegen, Gegner kämpft und schießt.

## Zweite Runde (29.11., nach Philipps Rückmeldung)
- Gegner stecken nicht mehr im Boden (Hüftspur der Clips repariert, `src/core/groundFit.js`), Ober-/Unterkörper getrennt animiert, Waffe tief auf Patrouille, Zielen mit Oberkörper, Trefferzucken je Zone, Humpeln, Deckungssuche.
- Messer- und Granaten-Rig: Augenpunkt von Hand gesetzt (Rig hatte keinen Kamera-Knochen) -> richtige Haltung; Granate: nur der Wurfarm holt aus.
- Zielen: Kimme/Korn werden aus dem Modell gesucht (Mittelstreifen), Glock-Visier am Schlitten.
- Eigener Körper: beide Füße sichtbar (Körper kippt beim Runterschauen nach hinten).
- Licht: 4 Flutlicht-Stative statt Laternen, Industrie-Hängelampen, Leuchten in der Halle, 12 statt 18 Lichtquellen.
- Physik: Ragdolls starten über dem Boden, kleinere Kugel-Impulse, Tempo-Bremse.
- Durchschuss + echte Löcher in Holz, bessere Einschläge je Material, Einschusslöcher als Instanzen.
- Hotbar (Tasten 5-8, Tab), Medizin mit Bluten/Schmerz/Heilung und Heil-Animationen.
- Neue Modelle (Poly Haven, Sketchfab) und 16 neue Geräusche; Leistung: kein MSAA, Bloom halb, Schatten seltener, asynchrone Belichtungsmessung, automatische Auflösung.

## Dritte Runde (29.11., Leistung + Spielspaß)
- Abstürze: Ursache war sehr wahrscheinlich voller Grafikspeicher (Texturen für rund 7 GB bei 4 GB Karte). Texturen in allen Modellen verkleinert (Sicherung in `SourceArt/_glb_backup`), Standard 2K, Absturzschutz mit automatischem Neustart.
- Ladezeit: alle Modelle parallel, 2K-Himmel statt 4K, Dateien von 190 auf 71 MB.
- Leistung: Dreiecke pro Bild 5,2 Mio. -> 1,9 Mio. (vereinfachte Requisiten, Gegner-Pistole `g17_lod.glb`), Gegner-Sichtbarkeit/Detailstufe, Explosionen sparsam, Teilchen nahe der Kamera ausgeblendet, Shader vorab kompiliert.
- Licht: Flutlichter, Hallenlampen, Taschenlampe, Mündungsfeuer und Explosionen gedämpft; alle Flutlichter mit Schatten (kein Durchscheinen durch Wände).
- Holz: große runde Löcher, passende Ränder; Holzkisten und Paletten hohl (Kugeln gehen durch).
- KI: ruhige Treffer-Reaktionen (keine verdrehten Clips mehr), Funk, Flankieren, Granatenwürfe, Flucht vor Granaten, Pistole fällt bei Tod.
- Spielmodi: Wellen-Einsatz und Freies Training (`src/core/Director.js`), Beute (`src/core/Loot.js`), Munitionskiste, Punkte, Serien, Bestwert.
- Blut auf der Linse, Bild bei wenig Leben, Blutlachen, Physik-Brocken bei Explosionen, Granate weiter (START-Schild hing im Wurfweg).

## Nicht geprüft
- Spielgefühl von Hand, Zielen über Kimme/Korn optisch, AK-Dauerfeuer nach dem letzten Fix, Granate/Messer optisch, Sounds nach Gehör, Leistung auf der RTX 3050 im Vollbild, Start über die `.cmd`.

## Bekannte Grenzen
- 4K nur Boden, Waffen, Arme; Figuren und Requisiten 2K (Grafikspeicher).
- Hinlegen ist eine vereinfachte Körperhaltung (keine echte Kriech-Animation).
- Arme im AK/Pistolen-Rig: Lizenz der Arm-Meshes ungeklärt (siehe `CREDITS.md`) – für eine Veröffentlichung ersetzen.

## Unreal (pausiert)
- Projekt `C:\Users\PhilippM\claude shooter\UNREDACTED`, Plugins und MCP vorbereitet, C++-Gerüst angefangen (nicht eingetragen). Details und Offenes: `docs/UE5_PORTIERUNG.md`.

## Dateien
- `README.md` Steuerung und Überblick · `docs/UE5_PORTIERUNG.md` Übergabe · `docs/ue_datatables/*.csv` Werte für DataTables · `CREDITS.md` Quellen

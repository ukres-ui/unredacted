# Prompt für die neue Sitzung: UNREDACTED wird ein Kriegsspiel

> Diesen ganzen Text in die neue Sitzung kopieren. Arbeitsordner der neuen Sitzung: `C:\UnredactedUnity`

---

Hallo! Wir machen aus meinem Bodycam-Shooter-Prototyp **UNREDACTED** ein vollwertiges Kriegsspiel. Bitte lies zuerst alles hier, dann den Vault und das Projekt, stell mir deine Fragen gesammelt am Anfang und mach dann einen Plan.

## 1. Das Ziel

Ein großes Militär-Sandbox-Spiel mit allen Waffengattungen, in der Art von Arma Reforger, aber im **Bodycam-Look**: Kamera am Kopf, Linsenverzerrung, Filmkorn, wackelige echte Bewegung, kaum HUD, alles fühlt sich wie echtes Bodycam-Material an.

**Eigene Welt:** eigene Karte, eigene erfundene Fraktionen, eigene Namen. Keine Kopie von Karten, Namen, Figuren oder Inhalten aus Arma oder anderen Spielen.

Was ich haben will:
- **Fahrzeuge:** Autos und Geländewagen, **Panzer**, **Jets** (gern später auch Hubschrauber). Einsteigen, Sitzplätze, fahren und fliegen, Schaden.
- **Eine richtige große Karte:** **Städte**, Dörfer, Straßen, Wald, Militärbasis, Flugplatz. Gebäude, in die man reingehen kann.
- **Looten:** Kisten, Schränke, Leichen, Fahrzeuge durchsuchen. Inventar mit Weste, Rucksack, Gewicht. Waffen und Aufsätze finden.
- **Sehr gute KI:** Trupps mit Anführer, Deckung, Flankieren, Niederhalten, Funk, KI fährt Fahrzeuge, zwei Fraktionen kämpfen um die Karte.
- **Ausgeformtes Gameplay:** Ein Hauptmodus, in dem zwei Fraktionen um Punkte und Basen kämpfen (einnehmen, halten, Nachschub, Wiedereinstieg an eigenen Basen). Dazu Einsätze gegen die KI und Fortschritt bei der Ausrüstung.

Mir ist klar: Das ist ein riesiges Projekt über viele Sitzungen. Bau es in **Meilensteinen**, und jeder Meilenstein muss für sich **spielbar** sein.

## 2. Wo wir stehen

- **Engine:**
  - Unity **6000.0.39f1** mit **HDRP 17**.
  - Projekt: `C:\UnredactedUnity`.
  - Unity: `C:\Program Files\Unity\Hub\Editor\6000.0.39f1\Editor\Unity.exe`.
- **Build:** `C:\UnredactedUnity\Build\UNREDACTED.exe`, Desktop-Verknüpfung „UNREDACTED (Unity)“.
  - Bauen im Batch: `Unity.exe -batchmode -quit -projectPath C:\UnredactedUnity -executeMethod BuildTool.CI -logFile Logs\build.log`, dauert dank Shader-Cache etwa 1 Minute.
  - `BuildTool.CINew` baut nach `Build_neu`. Das nimmst du, wenn ich gerade spiele, und tauschst die Ordner, sobald das Spiel zu ist.
- **Anleitung:** `C:\UnredactedUnity\README.md`.
- **Browser-Vorläufer** mit allen Rohdaten: `G:\Unredacted`.
  - Original-GLBs in `SourceArt\_glb_backup`.
  - Sounds in `public\assets\audio`.
  - Lizenzen in `CREDITS.md`.
- **Code:** `Assets/Unredacted/Scripts`, fast alles per Code aufgebaut, kaum Szenen oder Prefabs:
  - `Core/Game.cs` startet alles, mit Monitorwahl und Spielzuständen.
  - `World/LevelBuilder.cs` baut zwei kleine Arenen aus Code: Übungsgelände und Containerhafen.
  - `Player/PlayerController.cs`: Gehen, Schleichen, Sprinten, Ducken, Kriechen, Rutschen, Lehnen, Klettern, Ausdauer, Fallschaden, Tod.
  - `Weapons/WeaponSystem.cs` und `Viewmodel.cs`:
    - Pistole Glock 17 und AK-74M, jeweils als Ego-Rig mit Armen.
    - Messer, Granate M67 mit Wurfbogen, Medizin mit Bluten.
    - Treffer per Hitscan mit Durchschuss.
  - `Weapons/Attachments.cs`: Rotpunkt, Fernrohr 3x, Schalldämpfer, Frontgriff, Laser (Taste T).
  - `AI/Enemy.cs` und `Director.cs`:
    - SWAT-Gegner als Mecanim-Humanoid mit Quaternius-Animationen.
    - Sehen und Hören, Funk, Deckung, Flankieren, Granaten.
    - Ragdoll mit Sterbe-Animation.
    - Modi: Wellen, Geiselrettung, Training, Parcours.
  - `AI/Loot.cs`: einfache Beute und Munitionskiste.
  - `UI/Hud.cs`: HUD und Menüs in IMGUI, im Bodycam-OSD-Stil.
  - `Core/Autopilot.cs`: Selbsttest per `-autopilot`, Zielbild-Kurzcheck per `-adscheck`.
  - `Editor/BuildTool.cs`: legt Materialien, Animator und Szene an und baut.
- **Was gut läuft:** Schießen, Zielen über Kimme und Korn (AK und Pistole), Rückstoß, Waffen-Aufsätze, Bodycam-Look, Ragdolls, HUD.
- **Was fehlt oder schwach ist:**
  - Keine echte Karte, nur zwei kleine Arenen.
  - Kein Git.
  - Code wächst als große Einzeldateien.
  - Keine Fahrzeuge, kein Inventar, nur Einzelspieler.
  - Die KI ist für kleine Arenen gebaut.
- **Mein Rechner:** Laptop mit **RTX 3050 (nur 4 GB Grafikspeicher)**.
  - Eine große Welt braucht von Anfang an harte Leistungsgrenzen: Gelände-Streaming, LOD, Impostor-Bäume, Verdeckungsberechnung, Textur-Budget.
  - Der Prototyp stürzte schon einmal wegen vollem Grafikspeicher ab.

## 3. Regeln, die für dieses Projekt gelten

- **Assets nur CC0 oder CC-BY**, mit Eintrag in `CREDITS.md`.
- **Nichts aus dem Asset-Lager**, das ist mir zu low-poly. Ich will realistische Modelle, z. B. von Poly Haven oder CC-BY-Modelle von Sketchfab.
- **Keine langen Selbsttests oder Testreihen.** Arbeite lieber sorgfältig:
  - Ursache verstehen, Werte nachrechnen, dann ändern.
  - Pro Meilenstein höchstens ein kurzer Check (baut es, startet es, geht das Neue).
  - Wenn etwas nicht sicher behoben ist, ehrlich sagen.
- **Prozesse, die mir gehören**, nicht beenden. Wenn das Spiel läuft, nach `Build_neu` bauen.
- **Am Ende jeder Runde alles startklar hinlegen:** Build und Verknüpfung aktuell, README und Vault nachgeführt.

## 4. Technische Lehren aus dem Prototyp (unbedingt beachten)

- **Versteckte Maßstäbe in Sketchfab-GLBs.** Das AK-Rig hat im Knoten `Sketchfab_model` einen Maßstab von rund 2.
  - `SkinnedMeshRenderer.BakeMesh(m, true)` rechnet die Skalierung heraus. Zurück in die Welt also immer mit `transform.localToWorldMatrix`, nie mit `TRS(pos, rot, 1)`.
  - Genaue Punkte an einer Waffe (Kimme, Korn, Mündung) bekommst du am sichersten so: Knochen-Matrix × Bindpose × Mesh-Punkt (siehe `Viewmodel.UseMeshFrame`).
- **Erst nachrechnen, dann bauen.** Das GLB mit Python und numpy auslesen und das Bild simulieren. Das hat das AK-Zielen in einem einzigen Build gelöst, nachdem sechs Rate-Runden gescheitert waren.
- **glTFast kann keine WebP-Texturen.** GLBs vorher mit `gltf-transform png` umwandeln (liegt in `G:\Unredacted\node_modules\.bin`).
  - Texturen für den 4-GB-Speicher verkleinern (`gltf-transform resize`, Standard 2K).
  - Dreiecke sparen (`simplify`), sonst bricht die Bildrate ein.
- **HDRP-Materialien aus Code:** `HDMaterial.ValidateMaterial`, liegt im Namespace `UnityEngine.Rendering.HighDefinition`.
  - FBX-Texturen der Figuren mit `ModelImporter.ExtractTextures` auspacken.
  - Materialien ohne Farbtextur kommen weiß und müssen eingefärbt werden.
- **Treffer-Clips der Quaternius-Bibliothek** verdrehen den Oberkörper. Übertragene Hüftspuren hatten einen Einheitenfehler, deshalb steckte die KI im Boden.
- **Ein Batch-Editor mit Kompilierfehler bricht sofort ab.** Import-Regeln deshalb in ein eigenes asmdef legen.
- **Der Autopilot speichert meine PlayerPrefs** (Bestzeiten, Einstellungen) und stellt sie danach wieder her. So muss es bleiben.
- **PowerShell und Dateien:**
  - `.Replace()` auf CRLF-Dateien schlägt fehl, deshalb das Edit-Werkzeug nehmen.
  - Dateien als UTF-8 ohne BOM schreiben.
  - `.ps1` aus Bash wird von der Ausführungsrichtlinie blockiert, also über das PowerShell-Werkzeug mit `& "pfad"` starten.

## 5. Vorschlag für den Fahrplan (jeder Schritt spielbar)

Bitte prüfe und verbessere den Plan, bevor du anfängst.

1. **Fundament**
   - Git einrichten, mit `.gitignore` für Unity.
   - Code in klare Systeme aufteilen.
   - Daten als ScriptableObjects: Waffen, Gegenstände, Fahrzeuge, Fraktionen.
   - Prefabs statt reinem Code-Aufbau, wo es Sinn ergibt.
   - Neues Input System.
   - Leistungsbudget festlegen.
   - Speichern und Laden.
2. **Die Karte**
   - Gelände mit etwa 4 × 4 km (oder erst 2 × 2 km, erweiterbar).
   - Eine Stadt mit begehbaren Häusern, Dörfer, Straßennetz, Wald, Militärbasis, Flugplatz.
   - Streaming, LOD, Impostor-Bäume, Tag und Nacht.
   - Die Bodycam-Waffen und der Spieler aus dem Prototyp laufen darauf.
3. **Infanterie 2.0 und Looten**
   - Inventar mit Slots, Weste, Rucksack, Gewicht.
   - Durchsuchbare Behälter und Leichen, Beute je nach Ort.
   - Mehr Waffen, Aufsätze allgemein über die Mesh-Methode.
4. **KI für den Krieg**
   - Zwei Fraktionen, Trupps mit Anführer, eine Befehlsebene, die Punkte angreift und verteidigt.
   - Wahrnehmung mit Sicht, Gehör und Niederhalten, dazu Deckung und Flankieren.
   - KI-Detailstufen, damit 50 bis 100 Soldaten gleichzeitig flüssig laufen.
5. **Fahrzeuge** (in dieser Reihenfolge):
   - **Auto/Geländewagen**: Einsteigen, Sitze, Schaden, KI-Fahrer.
   - **Panzer**: Ketten, Turm, Richtschützen-Sicht, Panzerung nach Zonen.
   - **Jet**: Flugmodell, Start und Landung, Waffen, einfache KI-Piloten.
   - Hubschrauber optional.
6. **Hauptmodus „Konflikt“**
   - Punkte einnehmen und halten, Nachschub, Wiedereinstieg an eigenen Basen, Sieg- und Niederlage-Bedingungen.
   - Dazu Einsätze gegen die KI und Fortschritt bei der Ausrüstung.
7. **Feinschliff**
   - Ton: Entfernung, Hall, Überschallknall.
   - Bodycam-Look, Menüs (UI Toolkit statt IMGUI, wenn sinnvoll), Leistung, Speicherstände.

## 6. So fängst du an

1. Lies `G:\Claude Mind\Claude Mind\00 Index.md`, die Projektnotiz `Memory/Projekte/unredacted-bodycam-shooter` und `C:\UnredactedUnity\README.md`. Schau dir die Skripte an.
2. Stell mir **gesammelt am Anfang** deine Fragen. Darunter sollten auf jeden Fall diese sein:
   - **Einzelspieler oder Mehrspieler?** Das ändert den ganzen Aufbau. Gib mir eine Empfehlung mit Begründung.
   - **Größe und Setting der Karte:** Region, Klima, Epoche (modern?).
   - **Bleibt HDRP?** Gib eine Empfehlung mit Blick auf meine 4-GB-Grafikkarte.
   - **Welt weiter aus Code bauen oder mit Unity-Szenen und Gelände-Werkzeugen?**
   - **Reihenfolge der Meilensteine** und womit wir anfangen.
   - **Skills:** welche zur Aufgabe passen, z. B. `unity:craft-game-floors`, `unity:initialize-ai-navigation`, `unity:physics-3d-collision`, `unity:audio-setup-mixers`, `unity:ui-uitk`, `unity:unity-cli`.
   - **Animationen und größere Extras:** ob sie dazu sollen und was konkret ginge.
3. Mach dann einen Plan für Meilenstein 1 und 2 und bau los.

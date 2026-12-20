# UNREDACTED – Bodycam-Shooter im Browser

Realistischer Bodycam-Shooter (three.js + Rapier) mit **Online-PvP** auf zwei Karten: **„Die Ruine“** und **„Der Hinterhof“**.

## Sofort spielen
**▶ https://ukres-ui.github.io/unredacted/** (oder direkt beim Server: https://unredacted.stahlkoerper.workers.dev/)
PC/Laptop mit Maus und Tastatur, Chrome oder Edge. **Anleitung:** https://ukres-ui.github.io/unredacted/anleitung.html

- **Server 1–4:** öffentlich, leere Plätze werden mit Bots aufgefüllt.
- **Server 5–8:** nur echte Spieler, **keine Bots** (z. B. 1 gegen 1 mit Freunden, Server 6 Ruine / Server 8 Hinterhof). Einfach anklicken.
- **Grafik stellt sich automatisch ein** (Rechner wird erkannt; ohne Grafikkarte „Niedrig“: 1K-Texturen, weniger Einrichtung, lädt viel schneller).
- Optional: eigener privater Raum mit Link.
- Ist der Online-Server nicht erreichbar, kann man offline gegen Bots üben.

## Neu im Online-Stand
Team-Runden mit einem Leben (Ziele A/B mit **T halten** sichern), TDM, FFA, Bots füllen auf · echtes Peeken (Q/E, geduckt Q+E über Deckung) · freies Zielen · Magazin fällt beim Nachladen, **R halten** = Magazin prüfen · Glasscherben knirschen · Tab = Punkte. Details: `docs/STAND_ONLINE.md`.

---

## Alter Stand (Einzelspieler-Prototyp)


Realistischer Bodycam-Shooter, erster spielbarer Prototyp im Browser (three.js + Rapier). Vorlauf für die spätere Umsetzung in **Unreal Engine 5.9** (siehe `docs/UE5_PORTIERUNG.md`).

## Starten
- Doppelklick auf **`UNREDACTED starten.cmd`** – öffnet ein eigenes Spielfenster auf der starken Grafikkarte. Das schwarze Fenster offen lassen.
- Erstes Laden dauert etwa eine halbe Minute (rund 350 MB Modelle, Texturen und Sounds).
- Im Menü **WELLEN-EINSATZ** (Gegner kommen in Wellen, Punkte, Bestwert) oder **FREIES TRAINING** (es kommen immer Gegner nach) wählen. ESC pausiert.

## Steuerung
| Taste | Aktion |
|---|---|
| W A S D | Gehen |
| Umschalt | Sprinten (Ausdauer) |
| Alt halten | Schleichen |
| C | Ducken an/aus – **im Sprint: Rutschen** |
| Strg halten | Ducken halten |
| X | Hinlegen / Kriechen |
| Leertaste | Springen, **vor Hindernissen bis 1,35 m: Überklettern** |
| Q / E | Um die Ecke lehnen |
| Linke Maus | Schießen / Zustechen / Granate: Splint ziehen, loslassen = werfen |
| Rechte Maus | Zielen / schwerer Stich / Granate rollen |
| R | Nachladen |
| B | Feuermodus AK (Einzel/Auto) |
| F | Taschenlampe (an der Glock die Olight-Waffenlampe) |
| G | Schnellwurf Granate |
| V | Messer |
| 1 2 3 4 / Mausrad | Glock 17 / AK-74M / Messer / Granate |
| 5 6 7 8 | Verband / Schmerzmittel / Erste-Hilfe-Set / Adrenalin (sofort benutzen) |
| Tab halten | Hotbar mit Munition, Medizin und Zustand zeigen |
| N | Modus neu beginnen |
| H | Hilfe ein/aus |

## Spielmodi und Spaß
- **Wellen-Einsatz**: Gegner rücken in Wellen aus Hallentüren und vom Hofrand an, jede Welle größer und treffsicherer. Punkte für Treffer, Bonus für Kopftreffer, Messer, Granate und Serien, Bestwert wird gespeichert. Zwischen den Wellen 15 Sekunden Pause.
- **Freies Training**: Es sind immer etwa 6 Gegner unterwegs, Gefallene werden außer Sicht ersetzt.
- **Beute**: Gefallene Gegner verlieren Magazine, manchmal Verband, Schmerzmittel, Adrenalin oder Granate. Im Vorbeigehen aufheben. Ihre Pistole fällt mit Physik zu Boden.
- **Munitionskiste** am Start (leuchtet): danebenstellen füllt Munition und Granaten auf (alle 20 s).
- **Gegner** funken sich die Position zu, umgehen dich seitlich, werfen Granaten, wenn du dich versteckst, und laufen vor deinen Granaten weg.
- **Treffer**: Blut spritzt auf die Bodycam-Linse, bei wenig Leben wird das Bild farblos und pulsiert mit dem Herzschlag.

## Was drin ist
- **Waffen** mit echten Ego-Animationen: Glock 17 Gen 5 mit Olight (automatisch in das Pistolen-Rig eingepasst), AK-74M mit Ziehen, Rennen und drei Nachladevarianten. Rückstoß, Zielen über Kimme und Korn, Hülsen mit Physik und Klimpern, Mündungsfeuer, Einschläge, Einschusslöcher.
- **Messer** mit Ausfallschritt, Treffer-Stopp, Kameraschlag, Blut und Stichgeräuschen.
- **M67-Granate**: echter Physik-Körper (springt und rollt), Bügel fliegt ab, 3,8 s Zünder, Explosion mit Druckwelle, Rauch, Funken, Brandfleck, Wucht auf Fässer und Kisten, Ragdolls, Tinnitus und betäubtem Gehör.
- **Bewegung**: Gehen, Schleichen, Sprinten mit Ausdauer und Atmen, Ducken, Kriechen, Rutschen, Überklettern/Hochziehen, Lehnen, Kopfwippen mit Schritten, Landen mit Stauchung, Fallschaden.
- **Echter Körper** in der Ego-Sicht (Beine und Weste beim Runterschauen) mit Schatten.
- **Gegner-KI**: Patrouille, Verdacht, Kampf, Suche. Sehen (Sichtkegel, Sichtlinie, Helligkeit – Lampe und Mündungsfeuer verraten dich) und Hören (Schüsse, Schritte, Granaten). Recast-Navigation (wie Unreal), Zustände mit Yuka. Trefferzonen (Kopf, Weste, Gliedmaßen), Ragdoll beim Tod.
- **Karte**: nächtlicher Übungshof mit 6 Parcours-Stationen und Zeitmessung, Lagerhalle mit Übungsräumen (dunkel, flackernde Röhren), Schießstand mit pendelnden Stahlzielen.
- **Durchschuss**: Holzwände im Übungshaus, Bretterzäune, Holzwände am Schießstand und Munitionskisten lassen Kugeln durch (mit Energieverlust). Es entstehen echte Löcher, durch die man durchschauen kann und durch die Licht fällt. Splitter fliegen auf beiden Seiten. Gegner treffen dich auch durchs Holz.
- **Medizin und Verletzungen**: Treffer können bluten (Leben sinkt langsam). Verband stoppt Blutungen, Schmerzmittel nehmen das Zittern, das Erste-Hilfe-Set stoppt alles und heilt langsam, Adrenalin gibt Ausdauer und etwas Leben. Jede Anwendung hat eine eigene Animation mit Händen und Geräuschen. Von selbst heilt man nur noch langsam bis 40.
- **Hotbar** unten in der Mitte (blendet sich nach Wechseln ein, Tab hält sie offen).
- **Gegner**: stehen auf dem Boden, gehen und zielen gleichzeitig (Ober- und Unterkörper getrennt), tragen die Waffe auf Patrouille tief, zucken je nach Trefferzone, humpeln nach Beintreffern und suchen verletzt Deckung.
- **Ton**: 152 echte Aufnahmen (CC0), 3D-Ton mit Luftdämpfung, Schallverzögerung, Faltungshall drinnen/draußen.
- **Bodycam-Look** (dezent, abschaltbar): leichte Weitwinkelverzerrung, Sensorrauschen im Dunkeln, Farbsäume, Vignette, automatische Belichtung, Zeitstempel.

## Ordner
- `src/` Spielcode (Module nach Unreal-Klassen benannt, siehe `docs/UE5_PORTIERUNG.md`)
- `src/data/` Werte für Waffen und Bewegung (später Unreal-DataTables, Export: `python tools/export_ue_datatables.py`)
- `public/assets/` Modelle, Texturen, Himmel, Sounds
- `SourceArt/` Originaldownloads und Kontrollbilder
- `tools/` Werkzeuge (Blender-Retarget, Sound-Zuschnitt, Downloads)
- `CREDITS.md` alle Quellen und Lizenzen

## Leistung
- Texturen in den Modellen auf 2K (Waffen) bzw. 1K verkleinert, schwere Modelle vereinfacht (vorher über 5 Mio. Dreiecke pro Bild, jetzt rund 2 Mio.), Gegner-Pistolen als vereinfachte Version. Ladezeit von rund einer Minute auf etwa 5 bis 12 Sekunden.
- Absturzschutz: Gibt die Grafikkarte auf (voller Grafikspeicher), startet das Spiel von selbst mit kleineren Texturen neu.
- Gegner hinter der Kamera werden nicht gezeichnet, weit entfernte seltener animiert. Explosionen mit wenigen großen statt vielen kleinen Teilchen.
- Im Menü unter Einstellungen: Texturqualität, Render-Auflösung, Schatten und **„Auflösung automatisch senken“** (an: bei Rucklern rechnet das Spiel intern etwas kleiner).
- Schatten der Flutlichter werden nur alle paar Bilder neu berechnet, Bloom läuft in halber Auflösung, Einschusslöcher sind Instanzen (ein Zeichenaufruf für alle).

## Ehrliche Grenzen des Browsers
Bodycam/Unrecord-Optik kommt aus Unreal (Lumen, Nanite, Fotoscans). Der Browser schafft solide PBR-Grafik, aber kein globales Licht und keine 4K-Texturen überall (4 GB Grafikspeicher). 4K haben Boden, Waffen und Arme; Figuren und Requisiten 2K. Einstellbar im Menü.

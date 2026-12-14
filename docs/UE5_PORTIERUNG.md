# UNREDACTED – Übergabe an Unreal Engine 5.9

Der Browser-Prototyp ist so gebaut, dass jedes Modul ein klares Gegenstück in Unreal hat. Einheiten im Prototyp: **Meter, Y oben**. Unreal: **Zentimeter, Z oben** → Werte mal 100, Achsen Y↔Z.

## Module → Unreal-Klassen

| Browser (`src/`) | Unreal 5.9 | Hinweise |
|---|---|---|
| `core/Game.js` | `AURGameMode` + `UGameInstance` | Ablauf, Respawn, Explosion |
| `core/Input.js` | Enhanced Input (Input Actions + Mapping Context) | Tasten wie in `BINDINGS` |
| `core/Settings.js` | `UGameUserSettings` | Texturen, Schatten, Sichtfeld |
| `core/Physics.js` | Chaos Physics, Collision Channels | Gruppen `G.*` = Collision Channels |
| `player/Player.js` | `ACharacter` + `UCharacterMovementComponent` | Rutschen, Klettern als eigener Movement-Mode oder mit Motion Warping |
| `player/PlayerBody.js` | True First Person: Körper-Mesh + „Owner No See“ für Kopf | UE 5.5+ First Person Rendering (`FirstPersonPrimitiveType`) |
| `weapons/Viewmodel.js` | First-Person-Arme mit `FirstPersonFieldOfView`/`FirstPersonScale` | ersetzt das Verkleinern zur Kamera |
| `weapons/Firearm.js` | `AWeapon` + GameplayAbility „Fire“ | Hitscan mit Line Trace, Rückstoß über Camera Modifier |
| `weapons/Knife.js` | Melee-Ability mit Anim Notifies | Hit-Stop über `SetGlobalTimeDilation` |
| `weapons/Grenade.js` | `AGrenadeProjectile` (Chaos, CCD) + `URadialForceComponent` | Explosion: Niagara + Camera Shake |
| `weapons/Flashlight.js` | `USpotLightComponent` + IES-Profil + Light Function | Volumetric Fog statt Kegel-Mesh |
| `fx/Effects.js` | Niagara-Systeme + Decals | Mündungsfeuer, Einschläge, Rauch, Hülsen |
| `ai/Navigation.js` | NavMesh (Recast/Detour – **dieselbe Bibliothek**) + DetourCrowd | Werte cs/ch/walkable* passen direkt |
| `ai/Enemy.js` | `AAIController` + `UAIPerceptionComponent` (Sight, Hearing) + StateTree; AnimBP mit Layered Blend per Bone + Aim Offset + Physical Animation | Zustände Patrol/Investigate/Combat/Search/Deckung, Humpeln, Trefferzucken |
| `ai/Ragdoll.js` | Physics Asset + „Simulate Physics“ | wird beim Import automatisch erzeugt |
| `audio/AudioSystem.js` | MetaSounds, Submixe, Attenuation (Air Absorption, Occlusion), Convolution Reverb | Impulsantworten in `public/assets/audio/ir_*.ogg` |
| `render/BodycamPass.js` | Post Process Volume: Lens Distortion (Panini), Film Grain, Chromatic Aberration, Vignette, Auto Exposure | |
| `weapons/Ballistics.js` | Mehrere Line Traces + Physical Materials (Penetration Depth) | Durchschuss durch Holz/Pappe mit Energieverlust |
| `weapons/MedItem.js` | Montage je Medizin mit Anim Notifies | Heil-Animationen, Toene, Wirkung am Ende |
| `player/Medical.js` | `UHealthComponent` + Gameplay Effects (Bleed, Painkiller, Adrenaline) | Wunden, Schmerz-Zittern, Heilung ueber Zeit |
| `core/groundFit.js` | IK Retargeter: Pelvis/Root-Korrektur | repariert die Hueftspur der uebertragenen Clips |
| Holzplatten mit Loechern (`Level._panel`) | Decal + Render Target als Opacity Mask | echte Durchschussloecher |
| `src/data/*.json` | DataTables (`FWeaponData`, `FMovementData`) | Export als CSV: `python tools/export_ue_datatables.py` |

## Assets für Unreal
- **Glock, AK, Messer, Granate, Figuren, Requisiten** liegen als GLB in `public/assets/models` und als Original-glTF in `SourceArt/_Downloads`. Unreal 5.9 importiert glTF direkt (Interchange).
- **Animationen**: Die Figuren nutzen ein Mixamo-Skelett. Die Bewegungen stammen aus Quaternius UAL 2, das **dieselben Knochennamen wie der UE5-Mannequin** hat → mit dem IK Retargeter direkt auf den Mannequin übertragbar.
- **Besser in Unreal**: Für Bewegungen das **Game Animation Sample** (Motion Matching, über 500 Mocap-Animationen, kostenlos) – liegt schon unter `C:\Users\PhilippM\Documents\Unreal Projects\GameAnimationSample`. Für Umgebung **Megascans über Fab** (kostenlose 4K/8K-Scans).
- **Sounds**: Für Unreal die Original-WAVs von Freesound holen (IDs in `CREDITS.md`).

## Unreal-Projekt (Stand 29.11.2026)
- Projekt: `C:\Users\PhilippM\claude shooter\UNREDACTED` (UE 5.9, First-Person-Vorlage, Variante Shooter, Blueprint).
- Vorbereitet: Plugins Unreal MCP, All Toolsets, Python, Editor Scripting; MCP-Autostart; `.mcp.json`.
- Angefangen: C++-Gerüst in `Source/` (Einstellungen, Animationssystem ohne AnimBP, Tonanlage). Das Modul ist **noch nicht** in der `.uproject` eingetragen, weil Unreal 5.9 den Compiler MSVC 14.51 sperrt und 14.50 fehlt.
- Offen: MSVC 14.50 installieren, Port 8000 freimachen (zweites Unreal-Programm), Raytracing aus, dann Modul eintragen und bauen.

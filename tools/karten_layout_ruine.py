# Zeichnet den Kartenentwurf "Die Ruine" als ein PNG (Erdgeschoss mit Außenbereich + Obergeschoss)
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle, Polygon, Circle, FancyArrowPatch

OUT = r"G:\Unredacted\docs\Karten-Layout_Ruine.png"
BG = "#121418"
C = dict(gras="#2f3a2a", weg="#4a463e", kies="#3f3b34", raum="#5a5650", wand="#d8d2c4", fliese="#55606a",
         treppe="#9a8a62", schutt="#8b7a66", loch="#151515", busch="#3f6b35", baum="#2f5528", auto="#7a5a44",
         deck="#8d8f93", ziel="#ffc24a", A="#4ea1ff", B="#ff6b5a", glas="#9fe3ff", graffiti="#e05cff", licht="#ffe9a8")

fig = plt.figure(figsize=(22, 13), dpi=90, facecolor=BG)
fig.suptitle("Kartenentwurf „Die Ruine“ – verlassenes Fabrik-Wohnheim, 60 × 48 m, 2 bis 10 Spieler", color="w", fontsize=20, x=0.02, ha="left", y=0.975)

def axis(pos, title):
    ax = fig.add_axes(pos, facecolor=BG)
    ax.set_xlim(-1, 61); ax.set_ylim(-1, 49); ax.set_aspect("equal"); ax.axis("off")
    ax.set_title(title, color="#ffc24a", fontsize=15, loc="left")
    for g in range(0, 61, 5): ax.plot([g, g], [0, 48], color="#1d2026", lw=0.6, zorder=0)
    for g in range(0, 49, 5): ax.plot([0, 60], [g, g], color="#1d2026", lw=0.6, zorder=0)
    return ax

def box(ax, x, y, w, h, c, lab=None, fs=9, tc="w", z=1, alpha=1, hatch=None, ec="none"):
    ax.add_patch(Rectangle((x, y), w, h, fc=c, ec=ec, lw=1, zorder=z, alpha=alpha, hatch=hatch))
    if lab: ax.text(x + w / 2, y + h / 2, lab, ha="center", va="center", color=tc, fontsize=fs, zorder=z + 5, fontweight="bold")

def wall(ax, pts, lw=4):
    xs, ys = zip(*pts); ax.plot(xs, ys, color=C["wand"], lw=lw, solid_capstyle="butt", zorder=6)

def mark(ax, x, y, n, c="#ffc24a"):
    ax.add_patch(Circle((x, y), 0.95, fc=c, ec="k", lw=0.8, zorder=20))
    ax.text(x, y, str(n), ha="center", va="center", fontsize=8, color="k", fontweight="bold", zorder=21)

def glass(ax, x, y, w=1.6, h=0.6):
    ax.add_patch(Rectangle((x, y), w, h, fc=C["glas"], alpha=0.55, zorder=7, hatch="..", ec="none"))

def graff(ax, x1, y1, x2, y2):
    ax.plot([x1, x2], [y1, y2], color=C["graffiti"], lw=3, zorder=7, alpha=0.9)

# ------------------------------------------------------------------ Erdgeschoss + Außen
ax = axis([0.01, 0.05, 0.44, 0.86], "Erdgeschoss + Außenbereich")
box(ax, 0, 0, 60, 48, C["gras"])
box(ax, 26, 0, 8, 12, C["weg"])                       # Zufahrt
box(ax, 48, 10, 12, 18, C["kies"])                    # Ladehof Ost
box(ax, 12, 12, 36, 24, C["raum"])                    # Gebäude
box(ax, 22, 20, 16, 8, "#3d3a35")                     # Halle (Dach eingestürzt)
box(ax, 26.5, 21.5, 7, 5, C["schutt"], "Schutt", 9, hatch="xx")
box(ax, 12, 28, 12, 8, C["fliese"])                   # Waschraum Fliesen
box(ax, 24, 28, 8, 8, C["treppe"])
for i in range(6): ax.plot([25 + i, 25 + i], [29, 35], color="#5e5340", lw=1.2, zorder=3)
# Außenwände (Lücken = Türen/Löcher)
wall(ax, [(12, 12), (28, 12)]); wall(ax, [(32, 12), (48, 12)])
wall(ax, [(48, 12), (48, 21)]); wall(ax, [(48, 25), (48, 36)])
wall(ax, [(48, 36), (30, 36)]); wall(ax, [(27, 36), (12, 36)])
wall(ax, [(12, 36), (12, 25)]); wall(ax, [(12, 22), (12, 12)])
# Innenwände
wall(ax, [(26, 12), (26, 17)], 3); wall(ax, [(34, 12), (34, 17)], 3)
wall(ax, [(12, 20), (19, 20)], 3); wall(ax, [(21, 20), (24, 20)], 3); wall(ax, [(36, 20), (40, 20)], 3); wall(ax, [(43, 20), (48, 20)], 3)
wall(ax, [(22, 20), (22, 23)], 3); wall(ax, [(22, 25.5), (22, 28)], 3)
wall(ax, [(38, 20), (38, 22)], 3); wall(ax, [(38, 25), (38, 28)], 3)
wall(ax, [(12, 28), (15, 28)], 3); wall(ax, [(17.5, 28), (22, 28)], 3); wall(ax, [(26, 28), (34, 28)], 3); wall(ax, [(36.5, 28), (48, 28)], 3)
wall(ax, [(24, 28), (24, 31)], 3); wall(ax, [(24, 33.5), (24, 36)], 3); wall(ax, [(32, 28), (32, 36)], 3)
# Raumnamen
for (x, y, t) in [(19, 15.5, "Büro"), (30, 16, "Foyer"), (41, 16, "Kantine"), (17, 24, "Flur West"), (30, 24.2, ""),
                  (43, 24, "Lager"), (18, 32, "Waschraum"), (28, 33.5, "Treppe ↑"), (40, 32, "Heizungskeller")]:
    if t: ax.text(x, y, t, ha="center", va="center", color="w", fontsize=10, fontweight="bold", zorder=12)
ax.text(30, 18.6, "Halle – Dach eingestürzt", ha="center", color="#ddd", fontsize=8.5, zorder=12)
# Glas unter Fenstern (eingeschlagen)
for (x, y) in [(14, 12.2), (20, 12.2), (36, 12.2), (42, 12.2), (12.2, 14), (47.2, 14), (12.2, 31), (40, 35.2), (44, 35.2), (14, 35.2)]:
    glass(ax, x, y, 1.6 if y in (12.2, 35.2) else 0.6, 0.6 if y in (12.2, 35.2) else 1.6)
# Graffiti
graff(ax, 26.2, 13, 26.2, 16.5); graff(ax, 22.2, 25.8, 22.2, 27.6); graff(ax, 47.8, 29, 47.8, 34); graff(ax, 13, 20.2, 18, 20.2); graff(ax, 33, 35.8, 29.5, 35.8)
# Deckung innen
for (x, y, w, h, l) in [(37, 14, 3, 1.2, ""), (42, 17, 1.2, 2.5, ""), (40, 22, 4, 1.4, "Kisten"), (45, 26, 2, 1.2, ""),
                        (35, 30, 2.5, 2.5, "Kessel"), (42, 31, 4, 1.3, ""), (14, 16, 3, 1.2, "Tisch"), (14, 33, 1.2, 2, ""),
                        (17, 21.5, 1.2, 2, "Spinde"), (28, 14, 3, 1, "Theke")]:
    box(ax, x, y, w, h, C["deck"], l, 7.5, "k", z=8)
# Außen: Büsche, Bäume, Deckung
for (x, y, r) in [(4, 6, 2.2), (8, 3, 1.6), (3, 16, 1.8), (6, 22, 2.0), (3, 30, 2.3), (8, 40, 2.0), (16, 44, 1.8), (24, 42, 1.5),
                  (52, 40, 2.2), (57, 33, 1.8), (55, 5, 1.6), (44, 5, 1.8), (18, 6, 1.6), (36, 41, 1.4), (10, 10.5, 1.4)]:
    ax.add_patch(Circle((x, y), r, fc=C["busch"], ec="#264420", lw=1, zorder=4))
for (x, y) in [(5, 44), (46, 44), (57, 45), (2, 38)]:
    ax.add_patch(Circle((x, y), 2.8, fc=C["baum"], ec="#1d3518", lw=1, zorder=3, alpha=0.9))
box(ax, 34.5, 4, 4.5, 2, C["auto"], "Autowrack", 7.5, z=8)
box(ax, 50, 14, 6, 2.5, C["deck"], "Container", 7.5, "k", z=8)
box(ax, 51, 21, 2.5, 2, C["deck"], "Paletten", 6.5, "k", z=8)
box(ax, 2, 24, 5, 4, "#4f4a42", "Schuppen", 7.5, z=8)
box(ax, 20, 40, 9, 1, C["deck"], "Mauerrest", 6.5, "k", z=8)
box(ax, 40, 39, 3.5, 3, C["schutt"], "Schutt", 6.5, z=8, hatch="xx")
box(ax, 48.3, 26, 1.6, 7, "#6f6f75", z=8)  # Feuertreppe außen
ax.text(51.5, 29.5, "Feuertreppe ↑\n(außen)", color="w", fontsize=8, zorder=12)
# Zaun
ax.plot([0.3, 25.5], [0.3, 0.3], color="#888", lw=2, ls="--", zorder=5); ax.plot([34.5, 59.7], [0.3, 0.3], color="#888", lw=2, ls="--", zorder=5)
# Starts
box(ax, 22, 0.5, 16, 6, C["A"], "Start Team A", 10, alpha=0.35, z=9)
box(ax, 20, 43, 20, 4.5, C["B"], "Start Team B", 10, alpha=0.35, z=9)
# Ziele
box(ax, 34, 30, 6, 4.5, C["ziel"], "", alpha=0.0, z=9, ec=C["ziel"])
ax.text(37, 29.0, "ZIEL A", color=C["ziel"], fontsize=11, fontweight="bold", ha="center", zorder=15)
# Lichter
for (x, y) in [(30, 24), (28, 9), (54, 18), (18, 24)]:
    ax.add_patch(Circle((x, y), 0.6, fc=C["licht"], zorder=15)); ax.add_patch(Circle((x, y), 3, fc=C["licht"], alpha=0.08, zorder=2))
# Rundlauf-Pfeil
loop = [(19, 16), (17, 24), (18, 31), (28, 31.5), (40, 31.5), (43, 24), (41, 16), (30, 15)]
for a, b in zip(loop, loop[1:] + loop[:1]):
    ax.add_patch(FancyArrowPatch(a, b, arrowstyle="-|>", mutation_scale=12, color="#ffffff", lw=1.3, alpha=0.55, zorder=13, linestyle="--"))
# Nummern
for (x, y, n) in [(27, 11.2, 1), (12.6, 23.5, 2), (48.6, 23, 3), (28.6, 36.6, 4), (30, 20.8, 5), (23.4, 33, 6), (16.5, 28.6, 7), (21, 21, 8), (11.2, 33, 9)]:
    mark(ax, x, y, n)
ax.plot([1, 11], [-0.6, -0.6], color="w", lw=2); ax.text(6, -0.2, "10 m", color="w", ha="center", fontsize=8)

# ------------------------------------------------------------------ Obergeschoss
ax2 = axis([0.46, 0.05, 0.36, 0.86], "Obergeschoss (nur teilweise erhalten)")
box(ax2, 12, 12, 36, 24, "#1a1c20")
box(ax2, 12, 12, 12, 24, C["raum"])        # Schlafsaal West
box(ax2, 24, 28, 24, 8, C["raum"])         # Nordflügel
box(ax2, 24, 28, 8, 8, C["treppe"])
box(ax2, 22, 20, 16, 8, C["loch"], "Loch – Blick runter\nin die Halle", 8.5, "#bbb")
box(ax2, 24, 12, 24, 8, "#20242a", "eingestürzt – offen nach oben\n(nur Mauerkrone)", 8.5, "#888", hatch="//")
box(ax2, 38, 20, 10, 8, "#20242a", "", hatch="//")
box(ax2, 41, 30, 3, 3, C["loch"], "", z=3)  # Loch im Boden zum Heizungskeller
ax2.text(42.5, 33.8, "Bodenloch ↓", color="#bbb", fontsize=7.5, ha="center", zorder=12)
wall(ax2, [(12, 12), (24, 12)]); wall(ax2, [(12, 12), (12, 36)]); wall(ax2, [(12, 36), (48, 36)]); wall(ax2, [(48, 36), (48, 28)])
wall(ax2, [(24, 12), (24, 17)], 3); wall(ax2, [(24, 19.5), (24, 20)], 3)
wall(ax2, [(24, 28), (24, 31)], 3); wall(ax2, [(24, 33.5), (24, 36)], 3); wall(ax2, [(32, 28), (32, 31)], 3); wall(ax2, [(32, 33.5), (32, 36)], 3)
ax2.plot([22, 38], [28, 28], color="#c8a050", lw=1.5, ls=":", zorder=7); ax2.plot([22, 22], [20, 28], color="#c8a050", lw=1.5, ls=":", zorder=7)
ax2.text(18, 24, "Schlafsaal\n(Betten, Matratzen)", ha="center", color="w", fontsize=10, fontweight="bold", zorder=12)
ax2.text(28, 32, "Treppe", ha="center", color="w", fontsize=10, fontweight="bold", zorder=12)
ax2.text(40, 32, "Archiv", ha="center", color="w", fontsize=10, fontweight="bold", zorder=12)
for (x, y, w, h) in [(14, 14, 3, 1.4), (14, 18, 3, 1.4), (14, 30, 3, 1.4), (19, 31, 3, 1.4), (34, 34, 4, 1.2), (44, 29, 1.2, 4)]:
    box(ax2, x, y, w, h, C["deck"], z=8)
box(ax2, 14, 22, 5, 4, C["ziel"], "", alpha=0.0, z=9, ec=C["ziel"])
ax2.text(16.5, 26.8, "ZIEL B", color=C["ziel"], fontsize=11, fontweight="bold", ha="center", zorder=15)
box(ax2, 48.3, 26, 1.6, 7, "#6f6f75", z=8); ax2.text(50.5, 31, "Feuertreppe\nkommt hier an", color="w", fontsize=7.5, zorder=12)
for (x, y) in [(13, 13.5), (22.5, 35.2), (46, 35.2)]: glass(ax2, x, y, 1.6, 0.6)
graff(ax2, 23.8, 21, 23.8, 27); graff(ax2, 33, 35.8, 38, 35.8)
for (x, y, n) in [(23.4, 18.8, 10), (30, 19, 11), (42.5, 29.2, 12), (49.5, 27, 13)]:
    mark(ax2, x, y, n)

# ------------------------------------------------------------------ Legende + Erklärungen
tx = fig.add_axes([0.82, 0.05, 0.17, 0.86], facecolor=BG); tx.axis("off")
lines = [
    ("LEGENDE", "#ffc24a", 12, True),
    ("■ Gras/Außen   ■ Raum   ■ Fliesen", "#ddd", 9, False),
    ("■ Treppe   ■ Schutt   ● Busch/Baum", "#ddd", 9, False),
    ("— helle Linie = Wand, Lücke = Tür/Loch", "#ddd", 9, False),
    ("▦ hellblau = Glasscherben am Boden", "#9fe3ff", 9, False),
    ("— lila = Graffiti an der Wand", "#e05cff", 9, False),
    ("→ weiß gestrichelt = Rundlauf innen", "#ddd", 9, False),
    ("", "w", 6, False),
    ("WICHTIGE STELLEN", "#ffc24a", 12, True),
    ("1  Haupteingang, Doppeltür liegt am Boden", "#ddd", 9, False),
    ("2  Seitentür West zum verwilderten Garten", "#ddd", 9, False),
    ("3  Laderampe Ost, Rolltor halb offen", "#ddd", 9, False),
    ("4  Hintertür Nord zum Hinterhof", "#ddd", 9, False),
    ("5  Halle: Schuttberg, Licht von oben,", "#ddd", 9, False),
    ("    man sieht von oben herein", "#ddd", 9, False),
    ("6  Treppe nach oben (U-Form, eng)", "#ddd", 9, False),
    ("7  Peek-Ecke: Türrahmen Waschraum", "#ddd", 9, False),
    ("8  Peek-Ecke: Spinde im Flur West", "#ddd", 9, False),
    ("9  Fenster ohne Glas, Durchstieg", "#ddd", 9, False),
    ("10 Mauerdurchbruch zur Ruinenkante", "#ddd", 9, False),
    ("11 Galerie am Loch: runter in die Halle", "#ddd", 9, False),
    ("    peeken und schießen", "#ddd", 9, False),
    ("12 Bodenloch: runterspringen in den Keller", "#ddd", 9, False),
    ("13 Feuertreppe: zweiter Weg nach oben", "#ddd", 9, False),
    ("", "w", 6, False),
    ("VERSTECKE / HIDING-SPOTS", "#ffc24a", 12, True),
    ("Hinter dem Kessel im Heizungskeller,", "#ddd", 9, False),
    ("zwischen Spinden, unter der Treppe,", "#ddd", 9, False),
    ("im Schuppen, hinter Büschen am Zaun,", "#ddd", 9, False),
    ("hinter Matratzen im Schlafsaal.", "#ddd", 9, False),
    ("", "w", 6, False),
    ("SPIELMODI", "#ffc24a", 12, True),
    ("Team-Runden: A sichert Ziel A (Keller)", "#ddd", 9, False),
    ("oder B (Schlafsaal), 1 Leben, 2:30 min", "#ddd", 9, False),
    ("Team-Deathmatch + Jeder gegen jeden:", "#ddd", 9, False),
    ("10 Startpunkte rundum, Bots füllen auf", "#ddd", 9, False),
    ("", "w", 6, False),
    ("STIMMUNG", "#ffc24a", 12, True),
    ("Dämmerung/Nacht, kaltes Mondlicht durch", "#ddd", 9, False),
    ("Löcher im Dach, Staub in der Luft,", "#ddd", 9, False),
    ("Taschenlampe wichtig, Scherben knirschen", "#ddd", 9, False),
    ("beim Drübergehen (man hört Gegner!).", "#ddd", 9, False),
]
y = 0.99
for t, c, fs, b in lines:
    tx.text(0, y, t, color=c, fontsize=fs, fontweight="bold" if b else "normal", va="top", transform=tx.transAxes)
    y -= 0.034 if fs >= 12 else 0.024 if fs > 6 else 0.012
fig.savefig(OUT, facecolor=BG)
print("ok", OUT)

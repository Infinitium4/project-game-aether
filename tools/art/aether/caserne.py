"""Caserne de Sylvaris (niveau 1) et son chantier.

Modèle ORIGINAL (aucun maillage ni texture importés). Style bas-poly peint en couleurs de sommet,
palette Sylvaris : pierre ivoire, toits émeraude, liserés d'or, cristaux turquoise, bois.
Empreinte : 5 × 5 cases de 3 m (15 m), pivot = centre de l'empreinte au sol, façade (porte) vers
-Y Blender (= +Z glTF), comme les autres bâtiments.

Hiérarchie :
  SYL_caserne                 corps du bâtiment (dalle, grande salle, tour, cour d'entraînement)
    SYL_caserne_etendard      étendard de la tour (clip « idle » : il ondule)
    SORTIE                    vide : point où les troupes formées apparaissent (devant la porte)
"""
import math

import bmesh
from mathutils import Vector

from . import defenses as D
from .defenses import box, prism, ngon_slab, sphere, crystal, petal, join, to_object, empty

STONE = D.STONE
STONE_SHADE = D.STONE_SHADE
EMERALD = D.EMERALD
EMERALD_DARK = D.EMERALD_DARK
WOOD = D.WOOD
WOOD_LIGHT = D.WOOD_LIGHT
STRAW = "#D9B95E"
RED_TARGET = "#B8463A"

HALL_C = Vector((-0.8, 2.2))
HALL_W, HALL_D, HALL_H = 9.0, 6.0, 3.6
TOWER_C = Vector((4.2, 3.4))
TOWER_S, TOWER_H = 3.2, 7.2


def gable_roof(cx, cy, w, d, z, rise, over, col, trim):
    """Toit à deux pans, faîtage le long de X."""
    bm = bmesh.new()
    hw, hd = w / 2 + over, d / 2 + over
    th = 0.22
    pts = {
        "a": (cx - hw, cy - hd, z), "b": (cx + hw, cy - hd, z),
        "c": (cx + hw, cy + hd, z), "d": (cx - hw, cy + hd, z),
        "e": (cx - hw, cy, z + rise), "f": (cx + hw, cy, z + rise),
    }
    v = {k: bm.verts.new(p) for k, p in pts.items()}
    vt = {k: bm.verts.new((p[0], p[1], p[2] + th)) for k, p in pts.items()}
    for f in (("a", "b", "f", "e"), ("c", "d", "e", "f")):
        bm.faces.new([vt[k] for k in f])
        bm.faces.new([v[k] for k in reversed(f)])
    for f in (("a", "e", "d"), ("b", "c", "f")):
        bm.faces.new([vt[k] for k in f])
        bm.faces.new([v[k] for k in reversed(f)])
    for a, b in (("a", "b"), ("c", "d"), ("b", "c"), ("d", "a")):
        try:
            bm.faces.new((v[a], v[b], vt[b], vt[a]))
        except ValueError:
            pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    D._paint_all(bm, col, jitter=0.05, seed=7)
    ridge = prism((cx, cy, z + rise + th), 0.16, w + 2 * over + 0.2, 6, trim, axis="X", jitter=0.0)
    return [bm, ridge]


def gable_wall(cx, y, w, z, rise, col):
    """Pignon triangulaire (mur sous le toit) côté est / ouest, plan Y-Z à x = cx."""
    bm = bmesh.new()
    vs = []
    for dx in (-0.2, 0.2):
        vs.append([bm.verts.new((cx + dx, y - w / 2, z)), bm.verts.new((cx + dx, y + w / 2, z)), bm.verts.new((cx + dx, y, z + rise))])
    bm.faces.new(vs[0])
    bm.faces.new(list(reversed(vs[1])))
    for i in range(3):
        j = (i + 1) % 3
        bm.faces.new((vs[0][j], vs[0][i], vs[1][i], vs[1][j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return D._paint_all(bm, col)


def plinth():
    return [
        box((0, 0, -0.2), (13.6, 13.6, 0.7), STONE_SHADE, seed=1),
        box((0, 0, 0.17), (13.2, 13.2, 0.06), "gold", jitter=0.0),
        box((0, 0, 0.12), (13.0, 13.0, 0.1), STONE, jitter=0.07, seed=2),
    ]


def hall(done=True):
    parts = []
    cx, cy = HALL_C
    h = HALL_H if done else 1.4
    # Murs (4 pans), porte en façade (-Y)
    fy = cy - HALL_D / 2
    parts.append(box((cx - 3.0, fy, 0.2 + h / 2), (3.0, 0.5, h), STONE, seed=3))
    parts.append(box((cx + 3.0, fy, 0.2 + h / 2), (3.0, 0.5, h), STONE, seed=4))
    if done:
        parts.append(box((cx, fy, 0.2 + h - 0.55), (3.0, 0.5, 1.1), STONE, seed=5))
    parts.append(box((cx, cy + HALL_D / 2, 0.2 + h / 2), (HALL_W, 0.5, h), STONE, seed=6))
    parts.append(box((cx - HALL_W / 2, cy, 0.2 + h / 2), (0.5, HALL_D, h), STONE, seed=8))
    parts.append(box((cx + HALL_W / 2, cy, 0.2 + h / 2), (0.5, HALL_D, h), STONE, seed=9))
    # Soubassement plus sombre et chaînes d'angle
    parts.append(box((cx, cy, 0.45), (HALL_W + 0.12, HALL_D + 0.12, 0.5), STONE_SHADE, seed=10))
    if not done:
        return parts
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(box((cx + sx * HALL_W / 2, cy + sy * HALL_D / 2, 0.2 + h / 2), (0.7, 0.7, h + 0.1), STONE_SHADE, seed=11))
    parts.append(box((cx, cy, 0.2 + h), (HALL_W + 0.3, HALL_D + 0.3, 0.14), "gold", jitter=0.0))
    # Porte : encadrement, vantaux de bois, cristal au-dessus
    parts.append(box((cx, fy - 0.05, 0.2 + 1.25), (2.2, 0.3, 2.5), WOOD, seed=12))
    parts.append(box((cx, fy - 0.22, 0.2 + 1.25), (0.08, 0.08, 2.4), D.IRON, jitter=0.0))
    for k in range(3):
        parts.append(box((cx, fy - 0.22, 0.6 + k * 0.8), (2.0, 0.06, 0.1), D.IRON, jitter=0.0))
    parts.append(box((cx - 1.25, fy - 0.1, 0.2 + 1.4), (0.35, 0.6, 2.8), STONE_SHADE, seed=13))
    parts.append(box((cx + 1.25, fy - 0.1, 0.2 + 1.4), (0.35, 0.6, 2.8), STONE_SHADE, seed=14))
    parts.append(box((cx, fy - 0.1, 0.2 + 2.85), (2.9, 0.62, 0.3), "gold", jitter=0.0))
    parts.append(crystal((cx, fy - 0.38, 3.1), 0.7, 0.18))
    # Fenêtres étroites (meurtrières) sur la façade
    for sx in (-1, 1):
        parts.append(box((cx + sx * 3.0, fy - 0.27, 2.3), (0.35, 0.06, 1.0), "#2A2430", jitter=0.0))
        parts.append(box((cx + sx * 3.0, fy - 0.28, 2.85), (0.6, 0.08, 0.12), "gold", jitter=0.0))
    # Bannières de part et d'autre de la porte
    for sx in (-1, 1):
        x = cx + sx * 1.9
        parts.append(box((x, fy - 0.3, 2.3), (0.9, 0.06, 1.8), EMERALD, jitter=0.0))
        parts.append(box((x, fy - 0.32, 3.22), (1.05, 0.1, 0.1), "gold", jitter=0.0))
        parts.append(petal((x, fy - 0.34, 2.3), (0, 0, 1), 0.5, 0.18, "gold"))
        parts.append(petal((x, fy - 0.34, 2.3), (0, 0, -1), 0.45, 0.16, "gold"))
    # Toit et pignons
    z = 0.2 + h + 0.07
    parts += gable_roof(cx, cy, HALL_W, HALL_D, z, 2.4, 0.55, EMERALD, "gold")
    parts.append(gable_wall(cx - HALL_W / 2 + 0.05, cy, HALL_D, z, 2.3, STONE))
    parts.append(gable_wall(cx + HALL_W / 2 - 0.05, cy, HALL_D, z, 2.3, STONE))
    return parts


def tower(done=True):
    parts = []
    x, y = TOWER_C
    h = TOWER_H if done else 2.2
    parts.append(box((x, y, 0.2 + h / 2), (TOWER_S, TOWER_S, h), STONE, seed=20))
    parts.append(box((x, y, 0.6), (TOWER_S + 0.2, TOWER_S + 0.2, 0.8), STONE_SHADE, seed=21))
    if not done:
        return parts
    for zz in (2.6, 5.0):
        parts.append(box((x, y, zz), (TOWER_S + 0.12, TOWER_S + 0.12, 0.12), STONE_SHADE, jitter=0.0))
    top = 0.2 + h
    parts.append(box((x, y, top + 0.08), (TOWER_S + 0.6, TOWER_S + 0.6, 0.18), "gold", jitter=0.0))
    for i in range(4):
        for j in (-1, 0, 1):
            a = i * math.pi / 2
            ox, oy = math.cos(a), math.sin(a)
            px = x + ox * (TOWER_S / 2 + 0.1) - oy * j * 1.1
            py = y + oy * (TOWER_S / 2 + 0.1) + ox * j * 1.1
            parts.append(box((px, py, top + 0.55), (0.6, 0.6, 0.75), STONE, seed=30 + i * 3 + j))
    # Toit pointu émeraude + cristal sommital
    parts.append(prism((x, y, top + 1.9), TOWER_S * 0.72, 2.6, 4, EMERALD, radius2=0.05, rot=math.pi / 4, jitter=0.04))
    parts.append(crystal((x, y, top + 3.15), 0.9, 0.2))
    # Meurtrières
    for zz in (3.6, 6.0):
        parts.append(box((x, y - TOWER_S / 2 - 0.02, zz), (0.3, 0.06, 0.9), "#2A2430", jitter=0.0))
    # Mât d'étendard
    parts.append(prism((x - 1.75, y - 1.75, top + 2.1), 0.07, 4.2, 6, WOOD_LIGHT, jitter=0.0))
    return parts


def yard():
    """Cour d'entraînement devant la caserne : palissade basse, mannequin, cible, râtelier, caisses."""
    parts = []
    # Pavés de la cour (dalle plus claire)
    parts.append(box((0, -3.6, 0.19), (12.0, 5.2, 0.05), "#D8CBA4", jitter=0.08, seed=40))
    # Palissade basse sur les côtés et devant (ouverte au milieu)
    for sx in (-1, 1):
        for k in range(6):
            parts.append(prism((sx * 6.1, -6.0 + k * 1.0, 0.75), 0.09, 1.1, 6, WOOD_LIGHT, radius2=0.07, jitter=0.0))
        parts.append(box((sx * 6.1, -3.5, 1.05), (0.1, 5.2, 0.12), WOOD, jitter=0.0))
        for k in range(4):
            parts.append(prism((sx * (6.1 - k * 1.1), -6.1, 0.75), 0.09, 1.1, 6, WOOD_LIGHT, radius2=0.07, jitter=0.0))
        parts.append(box((sx * 4.45, -6.1, 1.05), (3.4, 0.1, 0.12), WOOD, jitter=0.0))
    # Mannequin d'entraînement (paille sur poteau, écu rouge)
    mx, my = -3.6, -3.6
    parts.append(prism((mx, my, 1.0), 0.07, 1.6, 6, WOOD, jitter=0.0))
    parts.append(prism((mx, my, 1.25), 0.3, 0.8, 7, STRAW, radius2=0.26, jitter=0.1, seed=41))
    parts.append(sphere((mx, my, 1.85), 0.22, STRAW, subdiv=1))
    parts.append(prism((mx, my, 1.5), 0.05, 1.3, 6, WOOD, axis="X", jitter=0.0))
    parts.append(prism((mx - 0.1, my - 0.33, 1.25), 0.3, 0.06, 8, RED_TARGET, axis="Y", jitter=0.0))
    # Cible ronde sur chevalet
    tx, ty = 3.2, -4.4
    for sx in (-1, 1):
        parts.append(prism((tx + sx * 0.5, ty + 0.2, 0.9), 0.05, 1.5, 5, WOOD, jitter=0.0))
    for r, c in ((0.75, STRAW), (0.55, RED_TARGET), (0.36, "#F2EAD0"), (0.17, RED_TARGET)):
        parts.append(prism((tx, ty - 0.02 * (0.8 - r) * 4, 1.3), r, 0.12, 12, c, axis="Y", jitter=0.0))
    # Râtelier d'armes : lances dressées
    rx, ry = -1.2, -1.15
    parts.append(box((rx, ry, 1.2), (2.4, 0.12, 0.1), WOOD, jitter=0.0))
    parts.append(box((rx, ry, 0.45), (2.4, 0.3, 0.1), WOOD, jitter=0.0))
    for k in range(5):
        x = rx - 1.0 + k * 0.5
        parts.append(prism((x, ry, 1.2), 0.025, 2.0, 5, WOOD_LIGHT, jitter=0.0))
        parts.append(petal((x, ry, 2.18), (0, 0, 1), 0.28, 0.06, "#C9D0D8"))
    # Caisses et tonneau
    parts.append(box((4.9, -1.5, 0.6), (0.9, 0.9, 0.8), WOOD_LIGHT, seed=42, rot_z=0.2))
    parts.append(box((4.95, -1.55, 1.25), (0.6, 0.6, 0.5), WOOD, seed=43, rot_z=-0.3))
    parts.append(prism((4.6, -2.7, 0.65), 0.38, 0.9, 8, WOOD, seed=44))
    # Bornes de cristal à l'entrée de la cour
    for sx in (-1, 1):
        parts.append(box((sx * 1.4, -6.25, 0.55), (0.5, 0.5, 0.7), STONE, seed=45))
        parts.append(crystal((sx * 1.4, -6.25, 0.9), 0.6, 0.14))
    return parts


def banner_mesh():
    """Étendard de tour : drapeau émeraude à liseré d'or et fleur, origine au mât."""
    parts = [
        box((0.9, 0, 0), (1.8, 0.04, 1.1), EMERALD, jitter=0.0),
        box((0.9, 0, 0.57), (1.86, 0.05, 0.06), "gold", jitter=0.0),
        box((0.9, 0, -0.57), (1.86, 0.05, 0.06), "gold", jitter=0.0),
    ]
    for k in range(5):
        a = 2 * math.pi * k / 5
        parts.append(petal((0.95, -0.03, 0), (math.cos(a), 0, math.sin(a)), 0.25, 0.08, "gold"))
    return parts


def animate_banner(flag):
    for f in range(0, 91, 10):
        t = f / 90
        flag.rotation_euler = (0.05 * math.sin(2 * math.pi * t * 2), 0, 0.3 * math.sin(2 * math.pi * t))
        flag.keyframe_insert("rotation_euler", frame=f)
    D._push_clip(flag, "idle", 0, 90)
    flag.rotation_euler = (0, 0, 0)


def build_caserne(col):
    mats = D.defense_materials()
    root = to_object("SYL_caserne", join(plinth() + hall() + tower() + yard()), [mats["painted"]], col)
    x, y = TOWER_C
    flag = to_object("SYL_caserne_etendard", join(banner_mesh()), [mats["painted"]], col, parent=root,
                     loc=(x - 1.75, y - 1.75, 0.2 + TOWER_H + 3.6))
    animate_banner(flag)
    empty("SORTIE", col, parent=root, loc=(HALL_C.x, HALL_C.y - HALL_D / 2 - 2.2, 0.2))
    return root


def build_caserne_chantier(col):
    mats = D.defense_materials()
    parts = plinth() + hall(done=False) + tower(done=False)
    cx, cy = HALL_C
    # Échafaudage autour de la grande salle
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(prism((cx + sx * (HALL_W / 2 + 0.6), cy + sy * (HALL_D / 2 + 0.6), 2.1), 0.09, 3.8, 6, WOOD_LIGHT, jitter=0.0))
        parts.append(box((cx + sx * (HALL_W / 2 + 0.6), cy, 2.4), (0.12, HALL_D + 1.4, 0.12), WOOD_LIGHT, jitter=0.0))
        parts.append(box((cx + sx * (HALL_W / 2 + 0.6), cy, 1.7), (0.7, HALL_D + 1.2, 0.08), WOOD, jitter=0.0))
    parts.append(box((cx, cy - HALL_D / 2 - 0.6, 3.6), (HALL_W + 1.4, 0.12, 0.12), WOOD_LIGHT, jitter=0.0))
    # Grue de levage en bois près de la tour
    x, y = TOWER_C
    parts.append(prism((x - 1.8, y - 2.2, 2.4), 0.12, 4.4, 6, WOOD_LIGHT, jitter=0.0))
    parts.append(box((x - 0.6, y - 2.2, 4.5), (2.8, 0.14, 0.14), WOOD, jitter=0.0))
    parts.append(box((x + 0.6, y - 2.2, 3.6), (0.4, 0.4, 0.4), STONE, seed=50))
    # Piles de pierres taillées et de poutres dans la cour
    for k in range(3):
        parts.append(box((-3.5 + k * 0.05, -3.5, 0.45 + k * 0.4), (2.0 - k * 0.4, 1.0, 0.38), STONE, seed=51 + k))
    for k in range(4):
        parts.append(prism((2.5, -3.0 - k * 0.35, 0.4 + (k % 2) * 0.3), 0.15, 3.0, 6, WOOD, axis="X", jitter=0.0))
    parts.append(box((4.6, -4.8, 0.6), (0.9, 0.9, 0.8), WOOD_LIGHT, seed=55, rot_z=0.4))
    root = to_object("SYL_caserne_chantier", join(parts), [mats["painted"]], col)
    return root

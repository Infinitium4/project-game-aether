"""Dragonnerie de Sylvaris (niveau 1), son chantier et les œufs de créatures.

Modèle ORIGINAL (aucun maillage ni texture importés). Style bas-poly peint en couleurs de sommet,
palette Sylvaris : pierre ivoire, dôme émeraude, liserés d'or, cristaux turquoise, fleurs violettes.
Empreinte : 6 × 6 cases de 3 m (18 m), pivot = centre de l'empreinte au sol, façade vers -Y Blender
(= +Z glTF), comme les autres bâtiments.

Hiérarchie (noms de nœuds lus par le code du jeu) :
  SYL_dragonnerie              socle, nid d'éclosion, tour-perchoir, abreuvoir, fleurs
    SYL_dragonnerie_cristal    cristal flottant au-dessus du nid (clip « idle » : tourne et flotte)
    NID                        vide : où l'œuf est posé, puis où naît le bébé
    PERCHOIR_1                 vide : sommet de la tour, où se pose un dragon adulte
    PERCHOIR_2                 vide : aire herbeuse à droite du nid, au sol
    ENVOL                      vide : point d'envol / d'atterrissage devant le bâtiment
"""
import math

import bmesh
from mathutils import Vector

from . import defenses as D
from .defenses import box, prism, sphere, crystal, petal, join, to_object, empty, lathe_y

STONE = D.STONE
STONE_SHADE = D.STONE_SHADE
EMERALD = D.EMERALD
EMERALD_DARK = D.EMERALD_DARK
WOOD = D.WOOD
WOOD_LIGHT = D.WOOD_LIGHT
STRAW = "#D9B95E"
VIOLET = "#BA82C4"
VIOLET_DARK = "#8A5A9C"
LEAF = "#4E8A44"
WATER = "#2B9DB0"

NEST_C = Vector((-1.2, -1.6))
NEST_R = 3.0
TOWER_C = Vector((2.8, 4.6))
TOWER_R = 2.0
TOWER_H = 6.6
DECK_R = 3.7
SIZE = 17.4


def plinth():
    parts = [
        prism((0, 0, -0.15), SIZE / 2 * 1.04, 0.7, 8, STONE_SHADE, rot=math.pi / 8, seed=1),
        prism((0, 0, 0.13), SIZE / 2 * 1.02, 0.12, 8, "gold", rot=math.pi / 8, jitter=0.0),
        prism((0, 0, 0.14), SIZE / 2, 0.14, 8, STONE, rot=math.pi / 8, jitter=0.07, seed=2),
        # Pelouse au sol (aire de jeu des dragonneaux)
        prism((4.6, -3.2, 0.22), 3.2, 0.06, 10, "#7CC860", jitter=0.12, seed=3),
    ]
    return parts


def nest(done=True):
    """Bassin d'éclosion : muret circulaire, couronne d'or, lit de paille et de brindilles."""
    parts = []
    cx, cy = NEST_C
    h = 1.0 if done else 0.45
    parts.append(prism((cx, cy, 0.2 + h / 2), NEST_R, h, 14, STONE, seed=10))
    parts.append(prism((cx, cy, 0.2 + h / 2), NEST_R + 0.15, 0.35, 14, STONE_SHADE, seed=11))
    if not done:
        return parts
    parts.append(prism((cx, cy, 0.2 + h + 0.05), NEST_R + 0.1, 0.12, 14, "gold", jitter=0.0))
    # Creux de paille (plus bas que le muret)
    parts.append(prism((cx, cy, 0.2 + h + 0.02), NEST_R - 0.45, 0.14, 14, STRAW, jitter=0.12, seed=12))
    # Couronne de brindilles entrelacées
    for k in range(18):
        a = 2 * math.pi * k / 18
        r = NEST_R - 0.75
        p = (cx + r * math.cos(a), cy + r * math.sin(a), 0.2 + h + 0.25)
        parts.append(prism(p, 0.09, 1.3, 5, WOOD_LIGHT if k % 2 else WOOD, axis="X", rot=0, jitter=0.0))
        bm = parts[-1]
        # tourner la brindille tangente au cercle
        from mathutils import Matrix
        bmesh.ops.rotate(bm, verts=bm.verts, cent=Vector(p), matrix=Matrix.Rotation(a + math.pi / 2, 3, "Z"))
    # Cristaux d'incubation autour du nid (chaleur magique)
    for k in range(5):
        a = 2 * math.pi * k / 5 + 0.3
        r = NEST_R + 0.05
        parts.append(crystal((cx + r * math.cos(a), cy + r * math.sin(a), 0.2 + h), 0.9 + 0.2 * (k % 2), 0.16,
                             lean=(0.15 * math.cos(a), 0.15 * math.sin(a))))
    # Marches d'accès côté façade
    parts.append(box((cx, cy - NEST_R - 0.45, 0.4), (1.8, 0.8, 0.4), STONE_SHADE, seed=13))
    return parts


def tower(done=True):
    """Tour-perchoir ronde, plateforme à liseré d'or, dôme émeraude sur colonnettes."""
    parts = []
    x, y = TOWER_C
    h = TOWER_H if done else 2.0
    parts.append(prism((x, y, 0.2 + h / 2), TOWER_R, h, 12, STONE, seed=20))
    parts.append(prism((x, y, 0.75), TOWER_R + 0.25, 1.1, 12, STONE_SHADE, seed=21))
    if not done:
        return parts
    for zz in (2.4, 4.6):
        parts.append(prism((x, y, zz), TOWER_R + 0.08, 0.14, 12, STONE_SHADE, jitter=0.0))
    # Encorbellement + plateforme
    top = 0.2 + h
    parts.append(prism((x, y, top - 0.35), TOWER_R + 0.1, 0.7, 14, STONE, radius2=DECK_R, seed=22))
    parts.append(prism((x, y, top + 0.04), DECK_R + 0.12, 0.18, 14, "gold", jitter=0.0))
    parts.append(prism((x, y, top + 0.06), DECK_R, 0.2, 14, STONE, jitter=0.05, seed=23))
    # Fenêtres en arc (bandeaux sombres) et porte
    for k in range(3):
        a = -math.pi / 2 + (k - 1) * 0.9
        parts.append(box((x + (TOWER_R + 0.01) * math.cos(a), y + (TOWER_R + 0.01) * math.sin(a), 3.6),
                         (0.4, 0.4, 1.0), "#2A2430", jitter=0.0, rot_z=a))
    parts.append(box((x, y - TOWER_R - 0.02, 1.25), (1.3, 0.3, 2.1), WOOD, seed=24))
    parts.append(box((x, y - TOWER_R - 0.08, 2.35), (1.6, 0.3, 0.2), "gold", jitter=0.0))
    # Merlons à pointe de cristal sur l'arrière de la plateforme (l'avant reste libre pour l'atterrissage)
    for k in range(5):
        a = math.pi * (0.1 + 0.8 * k / 4)
        px, py = x + (DECK_R - 0.25) * math.cos(a), y + (DECK_R - 0.25) * math.sin(a)
        parts.append(box((px, py, top + 0.55), (0.55, 0.55, 0.8), STONE, seed=25 + k, rot_z=a))
        parts.append(box((px, py, top + 0.98), (0.62, 0.62, 0.08), "gold", jitter=0.0, rot_z=a))
        parts.append(crystal((px, py, top + 1.0), 0.6, 0.12))
    # Toit pointu émeraude sous la plateforme (encorbellement habillé) et fanion
    parts.append(prism((x, y, top - 1.0), TOWER_R + 0.5, 0.5, 12, EMERALD, radius2=TOWER_R + 0.05, jitter=0.03))
    return parts


def trough():
    """Abreuvoir de pierre et bottes de foin à gauche du nid."""
    parts = []
    bx, by = -6.0, 2.6
    parts.append(box((bx, by, 0.55), (1.6, 3.6, 0.7), STONE, seed=30))
    parts.append(box((bx, by, 0.86), (1.2, 3.2, 0.06), WATER, jitter=0.0))
    parts.append(box((bx + 0.82, by, 0.92), (0.06, 3.7, 0.08), "gold", jitter=0.0))
    for k in range(3):
        parts.append(prism((-6.1 + (k % 2) * 0.3, -1.6 - k * 1.05, 0.62), 0.5, 1.2, 8, STRAW, axis="X", jitter=0.1, seed=31 + k))
    return parts


def flowers():
    """Massifs de fleurs violettes le long du bord (palette florale Sylvaris)."""
    parts = []
    spots = [(-7.2, -5.6), (-3.6, -7.2), (1.6, -7.3), (7.0, 0.6), (-7.4, 5.6), (-2.2, 7.2), (6.6, 6.4)]
    for i, (x, y) in enumerate(spots):
        parts.append(sphere((x, y, 0.45), 0.55, LEAF, subdiv=1, jitter=0.1))
        for k in range(5):
            a = 2 * math.pi * k / 5 + i
            for j in range(4):
                b = 2 * math.pi * j / 4
                parts.append(petal((x + 0.45 * math.cos(a), y + 0.45 * math.sin(a), 0.78),
                                   (math.cos(b), math.sin(b), 0.6), 0.22, 0.08, VIOLET if (k + i) % 2 else VIOLET_DARK))
    return parts


def banners():
    parts = []
    for sx in (-1, 1):
        x, y = sx * 2.2 + NEST_C.x, -7.6
        parts.append(prism((x, y, 2.0), 0.08, 3.8, 6, WOOD_LIGHT, jitter=0.0))
        parts.append(box((x + 0.55 * sx, y, 3.1), (1.0, 0.05, 1.4), EMERALD, jitter=0.0))
        parts.append(box((x + 0.55 * sx, y, 3.83), (1.1, 0.07, 0.08), "gold", jitter=0.0))
        parts.append(petal((x + 0.55 * sx, y - 0.04, 3.1), (0, 0, 1), 0.4, 0.14, "gold"))
        parts.append(petal((x + 0.55 * sx, y - 0.04, 3.1), (0, 0, -1), 0.35, 0.12, "gold"))
        parts.append(sphere((x, y, 3.95), 0.14, "gold"))
    return parts


def floating_crystal():
    parts = [crystal((0, 0, -0.55), 1.1, 0.3)]
    # Double pointe : le même cristal retourné
    bm = crystal((0, 0, 0), 0.7, 0.3)
    from mathutils import Matrix
    bmesh.ops.transform(bm, matrix=Matrix.Rotation(math.pi, 4, "X") @ Matrix.Translation((0, 0, 0.55)), verts=bm.verts)
    parts.append(bm)
    # Anneau d'or
    parts.append(prism((0, 0, 0), 0.55, 0.06, 12, "gold", jitter=0.0))
    return parts


def animate_crystal(obj, base_z):
    for f in range(0, 91, 15):
        t = f / 90
        obj.location.z = base_z + 0.25 * math.sin(2 * math.pi * t)
        obj.rotation_euler = (0, 0, 2 * math.pi * t)
        obj.keyframe_insert("location", frame=f)
        obj.keyframe_insert("rotation_euler", frame=f)
    D._set_interp(obj, "LINEAR")
    D._push_clip(obj, "idle", 0, 90)
    obj.location.z = base_z
    obj.rotation_euler = (0, 0, 0)


def build_dragonnerie(col):
    mats = D.defense_materials()
    root = to_object("SYL_dragonnerie", join(plinth() + nest() + tower() + trough() + flowers() + banners()),
                     [mats["painted"]], col)
    cz = 0.2 + 1.0 + 3.2
    cr = to_object("SYL_dragonnerie_cristal", join(floating_crystal()), [mats["painted"]], col, parent=root,
                   loc=(NEST_C.x, NEST_C.y, cz))
    animate_crystal(cr, cz)
    empty("NID", col, parent=root, loc=(NEST_C.x, NEST_C.y, 0.2 + 1.08))
    empty("PERCHOIR_1", col, parent=root, loc=(TOWER_C.x, TOWER_C.y - 0.6, 0.2 + TOWER_H + 0.1))
    empty("PERCHOIR_2", col, parent=root, loc=(4.8, -3.4, 0.23))
    empty("ENVOL", col, parent=root, loc=(0, -12.0, 0.2))
    return root


def build_dragonnerie_chantier(col):
    mats = D.defense_materials()
    parts = plinth() + nest(done=False) + tower(done=False)
    x, y = TOWER_C
    # Échafaudage autour de la tour
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        px, py = x + (TOWER_R + 0.7) * math.cos(a), y + (TOWER_R + 0.7) * math.sin(a)
        parts.append(prism((px, py, 2.6), 0.09, 4.8, 6, WOOD_LIGHT, jitter=0.0))
    for zz in (1.8, 3.6):
        parts.append(prism((x, y, zz), TOWER_R + 0.75, 0.1, 4, WOOD, rot=math.pi / 4, jitter=0.0))
    parts.append(prism((x, y, zz + 0.05), TOWER_R + 0.85, 0.08, 4, WOOD_LIGHT, rot=math.pi / 4, jitter=0.0))
    # Grue de levage
    parts.append(prism((-4.5, 4.5, 2.6), 0.12, 4.8, 6, WOOD_LIGHT, jitter=0.0))
    parts.append(box((-3.0, 4.5, 4.9), (3.2, 0.14, 0.14), WOOD, jitter=0.0))
    parts.append(box((-1.6, 4.5, 3.9), (0.5, 0.5, 0.5), STONE, seed=50))
    # Pierres taillées, poutres, botte de paille pour le futur nid
    for k in range(3):
        parts.append(box((-5.5 + k * 0.05, -4.0, 0.45 + k * 0.4), (2.0 - k * 0.4, 1.0, 0.38), STONE, seed=51 + k))
    for k in range(4):
        parts.append(prism((4.0, -3.0 - k * 0.35, 0.4 + (k % 2) * 0.3), 0.15, 3.0, 6, WOOD, axis="X", jitter=0.0))
    parts.append(prism((-1.2, -1.6, 0.85), 0.5, 1.2, 8, STRAW, axis="X", jitter=0.1, seed=55))
    root = to_object("SYL_dragonnerie_chantier", join(parts), [mats["painted"]], col)
    return root


# ------------------------------------------------------------------ œufs
EGGS = {
    # ident : (coquille, taches, liseré)
    "oeuf-dragon-rouge": ("#E9D3B8", "#B23A2E", "gold"),
    "oeuf-dragon-vert": ("#DCE6C8", "#2E8A4E", "gold"),
}


def egg_parts(shell, spots, trim):
    """Œuf d'environ 1,3 m (posé debout, pivot au sol), taches colorées et bande d'or."""
    prof = [(0.0, 0.0), (0.06, 0.32), (0.22, 0.52), (0.5, 0.62), (0.8, 0.6), (1.05, 0.5), (1.24, 0.3), (1.34, 0.0)]
    cols = [shell, shell, shell, trim, shell, shell, shell]
    bm = lathe_y(prof, 12, cols)
    from mathutils import Matrix
    bmesh.ops.transform(bm, matrix=Matrix.Rotation(math.pi / 2, 4, "X"), verts=bm.verts)
    parts = [bm]
    # Taches (petites pastilles collées à la coquille)
    for k in range(9):
        a = 2.399 * k
        z = 0.35 + 0.08 * k
        r = 0.6 - abs(z - 0.65) * 0.25
        parts.append(sphere((r * 0.97 * math.cos(a), r * 0.97 * math.sin(a), z), 0.09 + 0.03 * (k % 3), spots, subdiv=1))
    return parts


def build_egg(col, ident):
    mats = D.defense_materials()
    shell, spots, trim = EGGS[ident]
    root = to_object(f"SYL_{ident.replace('-', '_')}", join(egg_parts(shell, spots, trim)), [mats["painted"]], col,
                     sharp_deg=70)
    return root

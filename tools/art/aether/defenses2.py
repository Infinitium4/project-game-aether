"""Défenses de Sylvaris, suite : tour d'archers et mortier (niveau 1) + leurs chantiers.

Modèles ORIGINAUX (aucun maillage ni texture importés). Même style que le canon (defenses.py) :
bas-poly peint en couleurs de sommet, pierre ivoire, bronze doré, émail émeraude, cristal turquoise.

Nœuds lus par le jeu (mêmes noms que le canon, le code de visée est commun) :
  TOURELLE      vide, lacet (axe vertical local)
  CANON_PIVOT   vide, hausse (axe X local)
  RECUL         vide, animé par le clip « tir »
  MUZZLE        vide, départ du projectile ; l'arme regarde -Y Blender (= +Z glTF) au repos
Tour d'archers : baliste (grande arbalète) sur la plate-forme ; BRAS_G / BRAS_D (arcs), CORDE et
CARREAU (le trait chargé, qui disparaît au tir puis se recharge) sont animés dans « tir ».
Mortier : gros fût court sur fourche ; SYL_mortier_flash jaillit dans « tir ».
"""
import math

import bmesh
from mathutils import Matrix, Vector

from .common import C, col_layer
from .defenses import (BRONZE, BRONZE_DARK, EMERALD, EMERALD_DARK, IRON, STONE, STONE_SHADE, WOOD,
                       WOOD_LIGHT, BORE, _paint_all, _push_clip, _set_interp, box, crystal, defense_materials,
                       empty, flash_mesh, join, lathe_y, ngon_slab, petal, prism, sphere, to_object)


def beam(p0, p1, w, h, col, jitter=0.0, seed=0):
    """Poutre de section w×h entre deux points (l'axe h reste aussi vertical que possible)."""
    a, b = Vector(p0), Vector(p1)
    d = b - a
    L = d.length
    y = d.normalized()
    x = y.cross(Vector((0, 0, 1)))
    if x.length < 1e-3:
        x = Vector((1, 0, 0))
    x.normalize()
    z = x.cross(y).normalized()
    rot = Matrix((x, y, z)).transposed().to_4x4()
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    m = Matrix.Translation((a + b) / 2) @ rot @ Matrix.Diagonal((w, L, h, 1.0))
    bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
    return _paint_all(bm, col, jitter, seed)


def scaffold(r, h, z0=0.45):
    """Échafaudage carré autour d'un chantier : poteaux, traverses, planchers."""
    parts = []
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(prism((sx * r, sy * r, z0 + h / 2), 0.08, h, 6, WOOD_LIGHT, jitter=0.0))
    for z in (z0 + h * 0.45, z0 + h * 0.95):
        for s in (-1, 1):
            parts.append(box((s * r, 0, z), (0.11, 2 * r + 0.2, 0.11), WOOD_LIGHT, jitter=0.0))
            parts.append(box((0, s * r, z), (2 * r + 0.2, 0.11, 0.11), WOOD_LIGHT, jitter=0.0))
        parts.append(box((r, 0, z - 0.08), (0.7, 2 * r, 0.06), WOOD, jitter=0.0))
    # Croisillon sur une face
    parts.append(beam((-r, -r, z0 + 0.1), (r, -r, z0 + h * 0.9), 0.07, 0.07, WOOD))
    return parts


# =================================================================== TOUR D'ARCHERS
T_FLOOR = 7.2       # plancher de la plate-forme
T_ROOF = 10.2       # bas du toit


def _shaft_r(z):
    """Rayon (au sommet de l'octogone) du fût de la tour à la hauteur z."""
    return 2.7 - (z - 0.45) / 6.15 * 0.45


def tower_body_parts(height=None):
    """Corps de la tour (sans la plate-forme si height < T_FLOOR, pour le chantier)."""
    top = 6.6 if height is None else height
    parts = []
    parts.append(ngon_slab(4.1, -0.5, 0.35, 8, STONE_SHADE, inset_top=0.15, seed=1))
    parts.append(ngon_slab(4.0, 0.35, 0.45, 8, "gold", jitter=0.0))
    r1 = _shaft_r(top)
    parts.append(prism((0, 0, (0.45 + top) / 2), 2.7, top - 0.45, 8, STONE, radius2=r1, seed=2, rot=math.pi / 8))
    # Assises saillantes
    for z0, z1, col in ((1.3, 1.42, STONE_SHADE), (2.4, 2.62, EMERALD), (4.9, 5.12, EMERALD)):
        if z1 <= top:
            parts.append(ngon_slab(_shaft_r(z0) + 0.08, z0, z1, 8, col, jitter=0.0 if col == EMERALD else 0.04))
    # Meurtrières (sauf face avant = bannière et face arrière = échelle)
    for k in range(8):
        a = k * math.pi / 4
        if k in (2, 6):        # +Y (échelle) et -Y (bannière)
            continue
        for z in (3.6, 5.9):
            if z + 0.5 > top:
                continue
            ap = _shaft_r(z) * math.cos(math.pi / 8)
            parts.append(box((ap * math.cos(a), ap * math.sin(a), z), (0.16, 0.9, 0.95), "#2A2228",
                             jitter=0.0, rot_z=a))
            parts.append(box(((ap + 0.03) * math.cos(a), (ap + 0.03) * math.sin(a), z + 0.55),
                             (0.14, 0.5, 0.12), "gold", jitter=0.0, rot_z=a))
    return parts


def tower_top_parts():
    parts = []
    # Encorbellement + plancher
    parts.append(prism((0, 0, 6.8), 2.32, 0.4, 8, STONE_SHADE, radius2=3.0, seed=5, rot=math.pi / 8))
    parts.append(ngon_slab(3.05, 7.0, T_FLOOR - 0.04, 8, EMERALD, jitter=0.0))
    parts.append(ngon_slab(2.95, T_FLOOR - 0.06, T_FLOOR, 8, STONE_SHADE, jitter=0.06, seed=6))
    parts.append(ngon_slab(1.35, T_FLOOR, T_FLOOR + 0.03, 16, "gold", jitter=0.0))
    # Merlons (face +Y ouverte : arrivée de l'échelle)
    for k in range(8):
        a = k * math.pi / 4
        if k == 2:
            continue
        x, y = 2.72 * math.cos(a), 2.72 * math.sin(a)
        parts.append(box((x, y, T_FLOOR + 0.33), (0.42, 1.25, 0.66), STONE, seed=10 + k, rot_z=a))
        parts.append(box((x, y, T_FLOOR + 0.69), (0.5, 1.35, 0.08), "gold", jitter=0.0, rot_z=a))
        if math.sin(a) < -0.5:
            parts.append(crystal((x * 1.03, y * 1.03, T_FLOOR + 0.72), 0.5, 0.12, lean=(x * 0.03, y * 0.03)))
    # Poteaux dorés du toit (sur les merlons diagonaux)
    for k in (1, 3, 5, 7):
        a = k * math.pi / 4
        x, y = 2.6 * math.cos(a), 2.6 * math.sin(a)
        parts.append(prism((x, y, (T_FLOOR + 0.73 + T_ROOF) / 2), 0.13, T_ROOF - T_FLOOR - 0.73, 6, BRONZE, jitter=0.0))
        parts.append(box((x, y, T_ROOF - 0.35), (0.3, 0.3, 0.3), "gold", jitter=0.0, rot_z=a))
    # Toit conique émeraude, liseré d'or, nervures en pétales d'or
    parts.append(ngon_slab(3.35, T_ROOF - 0.1, T_ROOF + 0.06, 8, "gold", jitter=0.0))
    parts.append(prism((0, 0, T_ROOF + 1.3), 3.25, 2.5, 8, EMERALD, radius2=0.08, jitter=0.05, seed=7, rot=math.pi / 8))
    parts.append(prism((0, 0, T_ROOF + 0.2), 3.2, 0.25, 8, EMERALD_DARK, radius2=2.9, jitter=0.0, rot=math.pi / 8))
    for k in range(8):
        a = k * math.pi / 4 + math.pi / 8
        b = Vector((3.2 * math.cos(a), 3.2 * math.sin(a), T_ROOF + 0.1))
        tip = Vector((0, 0, T_ROOF + 2.5))
        parts.append(petal(b, tip - b, (tip - b).length * 0.8, 0.13, "gold"))
    parts.append(ngon_slab(0.3, T_ROOF + 2.45, T_ROOF + 2.6, 8, "gold", jitter=0.0))
    # Bannière émeraude et or sur la face avant (-Y)
    ap = _shaft_r(5.0) * math.cos(math.pi / 8)
    parts.append(box((0, -ap - 0.05, 4.5), (1.15, 0.06, 2.3), EMERALD, jitter=0.0))
    parts.append(box((0, -ap - 0.07, 5.6), (1.3, 0.06, 0.12), "gold", jitter=0.0))
    for sx in (-1, 1):
        parts.append(box((sx * 0.55, -ap - 0.07, 4.5), (0.06, 0.06, 2.3), "gold", jitter=0.0))
    parts.append(petal((0, -ap - 0.09, 3.6), (0, 0, 1), 1.2, 0.3, "gold"))
    # Échelle arrière (+Y)
    for sx in (-1, 1):
        parts.append(beam((sx * 0.42, 3.35, 0.35), (sx * 0.42, 2.75, T_FLOOR + 0.55), 0.1, 0.1, WOOD_LIGHT))
    n = 15
    for i in range(1, n):
        t = i / n
        y = 3.35 + (2.75 - 3.35) * t
        z = 0.35 + (T_FLOOR + 0.55 - 0.35) * t
        parts.append(box((0, y, z), (0.84, 0.07, 0.07), WOOD, jitter=0.0))
    # Râtelier de carreaux sur la plate-forme
    for i in range(4):
        x = -1.9 + i * 0.16
        parts.append(beam((x, 1.55, T_FLOOR), (x + 0.05, 1.3, T_FLOOR + 1.1), 0.05, 0.05, WOOD_LIGHT))
        parts.append(sphere((x + 0.05, 1.3, T_FLOOR + 1.12), 0.06, "turq"))
    parts.append(box((-1.65, 1.5, T_FLOOR + 0.2), (0.75, 0.3, 0.4), WOOD, seed=40))
    return parts


def ballista_base_parts():
    """Pied tournant de la baliste, repère TOURELLE."""
    return [
        prism((0, 0, 0.05), 0.85, 0.1, 12, "gold", jitter=0.0),
        prism((0, 0, 0.45), 0.42, 0.8, 8, BRONZE_DARK, radius2=0.3, jitter=0.0),
        box((0, 0, 0.88), (0.7, 0.35, 0.16), BRONZE, jitter=0.0),
        prism((0, 0, 0.95), 0.12, 0.62, 8, "gold", axis="X", jitter=0.0),
    ]


def stock_parts():
    """Fût de la baliste, repère RECUL (origine = axe de hausse ; tire vers -Y)."""
    return [
        box((0, 0.1, 0), (0.3, 2.4, 0.22), WOOD, seed=50),
        box((0, 0.05, 0.13), (0.16, 2.3, 0.05), EMERALD, jitter=0.0),
        box((0, -1.08, 0), (0.36, 0.22, 0.28), "gold", jitter=0.0),
        box((0, -0.8, 0), (0.62, 0.26, 0.38), BRONZE, jitter=0.0),
        box((0, 1.2, -0.05), (0.42, 0.3, 0.3), BRONZE_DARK, jitter=0.0),       # treuil
        prism((0, 1.2, -0.05), 0.08, 0.7, 6, "gold", axis="X", jitter=0.0),
        box((0, 0.45, 0.12), (0.2, 0.12, 0.12), "gold", jitter=0.0),           # noix
        petal((0, -1.15, -0.12), (0, -1, -0.4), 0.5, 0.12, "gold"),
    ]


def limb_parts(side):
    """Bras d'arc, origine à sa racine ; side = -1 gauche, +1 droite."""
    pts = [Vector((0, 0, 0)), Vector((side * 0.7, 0.1, 0)), Vector((side * 1.25, 0.35, 0)), Vector((side * 1.55, 0.65, 0))]
    parts = []
    for i in range(3):
        w = 0.16 - i * 0.03
        parts.append(beam(pts[i], pts[i + 1], w, w, BRONZE if i != 1 else "gold"))
    parts.append(prism((side * 0.55, 0.07, 0), 0.11, 0.18, 6, EMERALD, axis="X", jitter=0.0))
    parts.append(sphere(pts[-1], 0.07, "gold"))
    return parts


LIMB_ROOT_X = 0.24
LIMB_ROOT_Y = -0.8
TIP = Vector((LIMB_ROOT_X + 1.55, LIMB_ROOT_Y + 0.65, 0.0))
NUT = Vector((0, 0.45, 0.12))


def string_parts():
    """Corde tendue en V (origine sur la ligne des pointes : on l'écrase en Y au tir)."""
    o = Vector((0, TIP.y, 0.06))
    l = Vector((-TIP.x, TIP.y, 0.06)) - o
    r = Vector((TIP.x, TIP.y, 0.06)) - o
    n = NUT - o
    return [beam(l, n, 0.035, 0.035, "#F1E6C8"), beam(r, n, 0.035, 0.035, "#F1E6C8")], o


def bolt_parts():
    """Carreau chargé, origine à son milieu ; pointe de cristal vers -Y."""
    return [
        beam((0, 0.95, 0), (0, -0.85, 0), 0.07, 0.07, WOOD_LIGHT),
        prism((0, -0.95, 0), 0.1, 0.25, 6, "gold", axis="Y", radius2=0.06, jitter=0.0),
        prism((0, -1.15, 0), 0.005, 0.3, 6, "turq", axis="Y", radius2=0.11, jitter=0.0),
        petal((0, 0.95, 0), (0, -1, 0.0001), 0.35, 0.12, EMERALD),
        petal((0, 0.95, 0), (0, -1, 0.6), 0.35, 0.1, EMERALD),
    ]


def animate_ballista_fire(rec, limbs, corde, bolt):
    """Clip « tir » (24 images = 0,8 s) : la corde claque, les bras se détendent, le fût recule,
    le carreau part (échelle 0) puis un nouveau carreau est glissé en place."""
    for f, dy, rx in [(0, 0, 0), (2, 0.2, -0.06), (5, 0.12, -0.02), (11, 0.0, 0.0), (24, 0, 0)]:
        rec.location = (0, dy, 0)
        rec.rotation_euler = (rx, 0, 0)
        rec.keyframe_insert("location", frame=f)
        rec.keyframe_insert("rotation_euler", frame=f)
    _push_clip(rec, "tir", 0, 24)
    rec.location = (0, 0, 0)
    rec.rotation_euler = (0, 0, 0)
    for lb, side in limbs:
        for f, a in [(0, 0.0), (1, -0.22), (3, 0.06), (6, -0.04), (12, 0.0), (24, 0.0)]:
            lb.rotation_euler = (0, 0, side * a)
            lb.keyframe_insert("rotation_euler", frame=f)
        _push_clip(lb, "tir", 0, 24)
        lb.rotation_euler = (0, 0, 0)
    base = corde.location.copy()
    for f, s in [(0, 1.0), (1, 0.08), (3, 0.2), (12, 0.25), (20, 1.0), (24, 1.0)]:
        corde.scale = (1, s, 1)
        corde.keyframe_insert("scale", frame=f)
    _set_interp(corde, "LINEAR")
    _push_clip(corde, "tir", 0, 24)
    corde.scale = (1, 1, 1)
    corde.location = base
    bl = bolt.location.copy()
    z = 0.001
    for f, s, dy in [(0, 1, 0.0), (1, z, 0.0), (13, z, 0.9), (14, 1, 0.9), (21, 1, 0.0), (24, 1, 0.0)]:
        bolt.scale = (s, s, s)
        bolt.location = (bl.x, bl.y + dy, bl.z)
        bolt.keyframe_insert("scale", frame=f)
        bolt.keyframe_insert("location", frame=f)
    _set_interp(bolt, "LINEAR")
    _push_clip(bolt, "tir", 0, 24)
    bolt.scale = (1, 1, 1)
    bolt.location = bl


def animate_spin(obj, z0, amp=0.06, frames=120):
    for f in range(0, frames + 1, 15):
        t = f / frames
        obj.rotation_euler = (0, 0, 2 * math.pi * t)
        obj.location = (obj.location.x, obj.location.y, z0 + amp * math.sin(2 * math.pi * t))
        obj.keyframe_insert("rotation_euler", frame=f)
        obj.keyframe_insert("location", frame=f)
    _set_interp(obj, "LINEAR")
    _push_clip(obj, "idle", 0, frames)
    obj.rotation_euler = (0, 0, 0)
    obj.location = (obj.location.x, obj.location.y, z0)


def build_tour_archers(col):
    mats = defense_materials()
    socle = to_object("SYL_tour_socle", join(tower_body_parts() + tower_top_parts()), [mats["painted"]], col)
    fin = to_object("SYL_tour_joyau", crystal((0, 0, 0), 1.1, 0.24), [mats["crystal"]], col,
                    parent=socle, loc=(0, 0, T_ROOF + 2.6))
    tour = empty("TOURELLE", col, parent=socle, loc=(0, 0, T_FLOOR))
    to_object("SYL_tour_baliste_pied", join(ballista_base_parts()), [mats["bronze"]], col, parent=tour)
    piv = empty("CANON_PIVOT", col, parent=tour, loc=(0, 0, 0.95))
    rec = empty("RECUL", col, parent=piv)
    to_object("SYL_tour_baliste", join(stock_parts()), [mats["painted"]], col, parent=rec)
    limbs = []
    for side, nm in ((-1, "BRAS_G"), (1, "BRAS_D")):
        lb = to_object(nm, join(limb_parts(side)), [mats["bronze"]], col, parent=rec,
                       loc=(side * LIMB_ROOT_X, LIMB_ROOT_Y, 0))
        limbs.append((lb, side))
    sp, o = string_parts()
    corde = to_object("CORDE", join(sp), [mats["painted"]], col, parent=rec, loc=o, sharp_deg=80)
    bolt = to_object("CARREAU", join(bolt_parts()), [mats["painted"]], col, parent=rec, loc=(0, -0.45, 0.2))
    empty("MUZZLE", col, parent=rec, loc=(0, -1.75, 0.2))
    animate_ballista_fire(rec, limbs, corde, bolt)
    animate_spin(fin, T_ROOF + 2.6)
    return socle


def build_tour_archers_chantier(col):
    mats = defense_materials()
    parts = tower_body_parts(height=3.4)
    parts += scaffold(3.45, 4.6)
    # Poulie de levage + pierre suspendue
    parts.append(beam((3.45, 3.45, 5.05), (1.2, 1.2, 5.6), 0.12, 0.12, WOOD_LIGHT))
    parts.append(beam((1.2, 1.2, 5.6), (1.2, 1.2, 4.3), 0.03, 0.03, "#E8DDC0"))
    parts.append(box((1.2, 1.2, 4.05), (0.6, 0.45, 0.45), STONE, seed=60))
    # Matériaux au sol : pierres taillées, poutres, toit en attente
    parts.append(box((-3.1, -2.2, 0.65), (1.0, 0.7, 0.6), STONE, seed=61, rot_z=0.4))
    parts.append(box((-2.7, -3.0, 0.6), (0.8, 0.6, 0.5), STONE, seed=62, rot_z=-0.3))
    for i in range(3):
        parts.append(box((2.9, -2.6 + i * 0.25, 0.55 + i * 0.1), (0.2, 2.2, 0.18), WOOD_LIGHT, seed=63 + i, rot_z=0.15))
    parts.append(prism((-2.8, 2.8, 0.95), 1.0, 0.9, 8, EMERALD, radius2=0.08, jitter=0.05, seed=7, rot=math.pi / 8))
    socle = to_object("SYL_tour_chantier", join(parts), [mats["painted"]], col)
    # Baliste démontée posée au sol
    stock = join(stock_parts())
    bmesh.ops.transform(stock, matrix=Matrix.Translation((2.6, 1.6, 0.62)) @ Matrix.Rotation(0.5, 4, "Z"), verts=stock.verts)
    to_object("SYL_tour_chantier_baliste", stock, [mats["painted"]], col, parent=socle)
    return socle


# =================================================================== MORTIER
M_FLOOR = 0.55
M_PIVOT_H = 1.5
M_MUZZLE_Y = -1.45


def mortar_base_parts(done=True):
    parts = []
    parts.append(ngon_slab(4.3, -0.5, 0.35, 10, STONE_SHADE, inset_top=0.12, seed=1))
    parts.append(ngon_slab(4.2, 0.35, 0.45, 10, "gold", jitter=0.0))
    parts.append(ngon_slab(3.75, 0.45, M_FLOOR, 10, STONE, jitter=0.05, seed=2))
    if not done:
        return parts
    parts.append(ngon_slab(2.15, M_FLOOR, M_FLOOR + 0.03, 16, "gold", jitter=0.0))
    parts.append(ngon_slab(1.5, M_FLOOR + 0.03, M_FLOOR + 0.05, 16, EMERALD, jitter=0.0))
    # Muret circulaire (ouvert à l'arrière, +Y)
    for k in range(10):
        a = 2 * math.pi * k / 10 + math.pi / 10
        if abs(math.sin(a) - 1.0) < 0.1:
            continue
        x, y = 3.82 * math.cos(a), 3.82 * math.sin(a)
        parts.append(box((x, y, M_FLOOR + 0.42), (0.6, 2.62, 0.85), STONE, seed=10 + k, rot_z=a))
        parts.append(box((x, y, M_FLOOR + 0.88), (0.72, 2.7, 0.1), EMERALD, jitter=0.0, rot_z=a))
        parts.append(box((x * 1.08, y * 1.08, M_FLOOR + 0.25), (0.08, 2.66, 0.1), "gold", jitter=0.0, rot_z=a))
        if math.sin(a) < -0.3:
            parts.append(crystal((x, y, M_FLOOR + 0.92), 0.6, 0.14, lean=(x * 0.03, y * 0.03)))
    # Obus empilés (gauche) et caisse (droite)
    for (dx, dy, dz) in [(-0.33, -0.3, 0), (0.33, -0.3, 0), (0, 0.27, 0), (0, -0.1, 0.5)]:
        parts.append(sphere((-2.4 + dx, 1.5 + dy, M_FLOOR + 0.32 + dz), 0.32, IRON, subdiv=1))
        parts.append(prism((-2.4 + dx, 1.5 + dy, M_FLOOR + 0.32 + dz), 0.33, 0.07, 8, "turq", jitter=0.0))
    parts.append(box((2.4, 1.5, M_FLOOR + 0.35), (0.9, 0.7, 0.7), WOOD, seed=30, rot_z=0.3))
    parts.append(box((2.4, 1.5, M_FLOOR + 0.71), (0.95, 0.75, 0.06), "gold", jitter=0.0, rot_z=0.3))
    return parts


def yoke_parts():
    """Plateau tournant + fourche, repère TOURELLE."""
    parts = [
        prism((0, 0, 0.15), 1.75, 0.3, 14, EMERALD, radius2=1.65, jitter=0.04, seed=40),
        prism((0, 0, 0.32), 1.8, 0.06, 14, "gold", jitter=0.0),
    ]
    for sx in (-1, 1):
        prof = [(-0.85, 0.35), (0.85, 0.35), (0.6, 1.25), (0.3, 1.8), (-0.3, 1.8), (-0.6, 1.25)]
        bm = bmesh.new()
        x0, x1 = sx * 0.98, sx * 1.22
        f0 = [bm.verts.new((x0, y, z)) for y, z in prof]
        f1 = [bm.verts.new((x1, y, z)) for y, z in prof]
        bm.faces.new(f0)
        bm.faces.new(list(reversed(f1)))
        for i in range(len(prof)):
            j = (i + 1) % len(prof)
            bm.faces.new((f0[i], f0[j], f1[j], f1[i]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        parts.append(_paint_all(bm, BRONZE_DARK, 0.06, 41 + sx))
        parts.append(prism((sx * 1.25, 0, M_PIVOT_H), 0.3, 0.08, 10, "gold", axis="X", jitter=0.0))
        parts.append(petal((sx * 1.24, 0.4, 0.55), (0, -0.2, 1), 0.7, 0.14, "gold"))
    return parts


def mortar_barrel_parts():
    """Fût du mortier, repère RECUL (tourillons à l'origine ; tire vers -Y)."""
    profile = [(1.05, 0.0), (1.0, 0.3), (0.85, 0.6), (0.6, 0.78), (0.3, 0.84), (0.05, 0.84),
               (-0.05, 0.9), (-0.25, 0.9), (-0.35, 0.8), (-1.0, 0.72), (-1.1, 0.84), (-1.3, 0.92),
               (-1.42, 0.88), (-1.42, 0.56), (-1.0, 0.52), (-1.0, 0.0)]
    cols = ["gold", BRONZE, BRONZE, BRONZE_DARK, BRONZE, EMERALD, EMERALD, EMERALD, BRONZE,
            "gold", "gold", "gold", BORE, BORE, BORE]
    parts = [lathe_y(profile, 16, cols)]
    parts.append(prism((0, 0, 0), 0.2, 2.2, 8, BRONZE_DARK, axis="X", jitter=0.0))
    for k in range(8):
        a = 2 * math.pi * k / 8 + 0.2
        d = Vector((math.cos(a) * 0.6, -1.0, math.sin(a) * 0.6))
        parts.append(petal((math.cos(a) * 0.85, -1.2, math.sin(a) * 0.85), d, 0.55, 0.16, "gold"))
    # Anneaux de levage et feuilles d'or sur le dos
    for sx in (-1, 1):
        parts.append(petal((sx * 0.3, 0.55, 0.62), (sx * 0.2, -1.0, 0.4), 0.8, 0.13, "gold"))
    parts.append(prism((0, 0.7, 0.62), 0.18, 0.12, 6, "gold", jitter=0.0))
    return parts


def animate_mortar_fire(rec, flash):
    """Clip « tir » (30 images = 1 s) : gros recul dans l'axe, rebond, flamme large."""
    for f, dy in [(0, 0.0), (2, 0.55), (4, 0.5), (10, 0.28), (18, 0.05), (24, -0.02), (30, 0.0)]:
        rec.location = (0, dy, 0)
        rec.keyframe_insert("location", frame=f)
    _push_clip(rec, "tir", 0, 30)
    rec.location = (0, 0, 0)
    z = 0.001
    for f, s, rot in [(0, z, 0.0), (1, 1.6, 0.0), (2, 1.35, 0.4), (5, 0.8, 0.8), (8, z, 1.0), (30, z, 1.0)]:
        flash.scale = (s * 1.3, s, s * 1.3)
        flash.rotation_euler = (0, rot, 0)
        flash.keyframe_insert("scale", frame=f)
        flash.keyframe_insert("rotation_euler", frame=f)
    _set_interp(flash, "LINEAR")
    _push_clip(flash, "tir", 0, 30)
    flash.scale = (z, z, z)
    flash.rotation_euler = (0, 0, 0)


def build_mortier(col):
    mats = defense_materials()
    socle = to_object("SYL_mortier_socle", join(mortar_base_parts()), [mats["painted"]], col)
    tour = empty("TOURELLE", col, parent=socle, loc=(0, 0, M_FLOOR))
    to_object("SYL_mortier_fourche", join(yoke_parts()), [mats["painted"]], col, parent=tour)
    piv = empty("CANON_PIVOT", col, parent=tour, loc=(0, 0, M_PIVOT_H))
    rec = empty("RECUL", col, parent=piv)
    to_object("SYL_mortier_fut", join(mortar_barrel_parts()), [mats["bronze"]], col, parent=rec, sharp_deg=40)
    jewel = to_object("SYL_mortier_joyau", crystal((0, 0, 0), 0.45, 0.14), [mats["crystal"]], col,
                      parent=rec, loc=(0, 0.7, 0.68))
    empty("MUZZLE", col, parent=rec, loc=(0, M_MUZZLE_Y - 0.05, 0))
    flash = to_object("SYL_mortier_flash", join(flash_mesh()), [mats["flash"]], col, parent=rec,
                      loc=(0, M_MUZZLE_Y - 0.02, 0), sharp_deg=80)
    flash.scale = (0.001, 0.001, 0.001)
    animate_mortar_fire(rec, flash)
    animate_spin(jewel, 0.68, amp=0.04, frames=90)
    return socle


def build_mortier_chantier(col):
    mats = defense_materials()
    parts = mortar_base_parts(done=False)
    for k in range(10):
        if k in (2, 5, 8):
            continue
        a = 2 * math.pi * k / 10 + math.pi / 10
        x, y = 3.82 * math.cos(a), 3.82 * math.sin(a)
        hh = 0.35 + 0.3 * ((k * 37) % 3) / 2
        parts.append(box((x, y, M_FLOOR + hh / 2), (0.6, 2.35, hh), STONE, seed=80 + k, rot_z=a))
    parts += scaffold(3.2, 2.6)
    parts.append(box((-0.6, 0.4, 0.75), (0.4, 1.4, 0.4), WOOD, seed=90))
    parts.append(box((0.9, 0.4, 0.75), (0.4, 1.4, 0.4), WOOD, seed=91))
    parts.append(box((-2.2, -1.6, 0.85), (0.9, 0.9, 0.6), WOOD_LIGHT, seed=92, rot_z=0.4))
    for (dx, dy) in [(-0.3, 0.0), (0.3, 0.0), (0.0, 0.45)]:
        parts.append(sphere((2.0 + dx, -1.8 + dy, 0.85), 0.3, IRON, subdiv=1))
    socle = to_object("SYL_mortier_chantier", join(parts), [mats["painted"]], col)
    barrel = join(mortar_barrel_parts())
    bmesh.ops.transform(barrel, matrix=Matrix.Translation((0.15, 0.4, 1.75)) @ Matrix.Rotation(math.pi / 2, 4, "Z"),
                        verts=barrel.verts)
    to_object("SYL_mortier_chantier_fut", barrel, [mats["bronze"]], col, parent=socle, sharp_deg=40)
    return socle

"""Défenses de Sylvaris : poste de canon (niveau 1) et son chantier.

Modèle ORIGINAL (aucun maillage ni texture importés). Style bas-poly peint en couleurs de
sommet, palette Sylvaris : pierre ivoire, bronze doré, émail émeraude, cristal turquoise.

Hiérarchie du poste (noms de nœuds lus par le code du jeu) :
  SYL_canon_socle                 plateforme fixe, pivot = centre de l'empreinte au sol
  TOURELLE                        vide, tourne autour de l'axe vertical (le code vise en lacet)
    SYL_canon_affut               couronne tournante + affût
    CANON_PIVOT                   vide, axe des tourillons (le code vise en hauteur)
      RECUL                       vide, animé par le clip « tir » (recul + coup de gueule)
        SYL_canon_fut             fût en bronze, gueule en fleur
        SYL_canon_joyau           cristal serti (clip « idle »)
        MUZZLE                    vide, bout de la gueule : départ du boulet et des effets
        SYL_canon_flash           flamme de bouche (échelle 0 au repos, clip « tir »)
Au repos le canon regarde -Y Blender (= +Z glTF), comme la façade des autres bâtiments.
"""
import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

from .common import C, mix, clamp, col_layer, merge_into, n3, _mat, collection

# Teintes propres aux défenses (dérivées de la palette, voir ART_BIBLE)
BRONZE = "#D19A45"
BRONZE_DARK = "#9A6A2E"
EMERALD = "#1E8C5C"
EMERALD_DARK = "#145E40"
IRON = "#3A3A44"
WOOD = "#6B4A3A"
WOOD_LIGHT = "#8E6648"
STONE = "#E4D6B0"
STONE_SHADE = "#B9A983"
BORE = "#1B1414"

FPS = 30


# ------------------------------------------------------------------ outils de maillage
def _paint_all(bm, col, jitter=0.0, seed=0):
    layer = col_layer(bm)
    base = C(col) if isinstance(col, str) else col
    for f in bm.faces:
        if jitter:
            c0 = f.calc_center_median()
            k = n3(c0.x * 0.7, c0.y * 0.7, c0.z * 0.7, seed) * jitter
            c = tuple(clamp(x * (1 + k)) for x in base)
        else:
            c = base
        for l in f.loops:
            l[layer] = (*c, 1.0)
    return bm


def box(center, size, col, jitter=0.06, seed=0, rot_z=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    m = Matrix.Translation(Vector(center)) @ Matrix.Rotation(rot_z, 4, "Z") @ Matrix.Diagonal((*size, 1.0))
    bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
    return _paint_all(bm, col, jitter, seed)


def prism(center, radius, depth, sides, col, axis="Z", radius2=None, jitter=0.05, seed=0, rot=0.0):
    """Cylindre / tronc de cône à n côtés (centre = milieu)."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=sides,
                          radius1=radius, radius2=radius if radius2 is None else radius2, depth=depth)
    m = Matrix.Rotation(rot, 4, "Z")
    if axis == "X":
        m = Matrix.Rotation(math.pi / 2, 4, "Y") @ m
    elif axis == "Y":
        m = Matrix.Rotation(-math.pi / 2, 4, "X") @ m
    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(center)) @ m, verts=bm.verts)
    return _paint_all(bm, col, jitter, seed)


def lathe_y(profile, sides, colors):
    """Solide de révolution autour de l'axe Y. profile = [(y, r)] ; colors[i] = couleur de la
    bande entre l'anneau i et i+1. r = 0 ferme sur l'axe."""
    bm = bmesh.new()
    layer = col_layer(bm)
    rings = []
    for y, r in profile:
        if r < 1e-4:
            rings.append([bm.verts.new((0, y, 0))])
        else:
            rings.append([bm.verts.new((r * math.cos(2 * math.pi * k / sides + math.pi / sides), y,
                                        r * math.sin(2 * math.pi * k / sides + math.pi / sides)))
                          for k in range(sides)])
    for i in range(len(rings) - 1):
        a, b = rings[i], rings[i + 1]
        cols = colors[i]
        c = C(cols) if isinstance(cols, str) else cols
        faces = []
        if len(a) == 1 and len(b) == 1:
            continue
        for k in range(sides):
            k2 = (k + 1) % sides
            if len(a) == 1:
                vs = (a[0], b[k], b[k2])
            elif len(b) == 1:
                vs = (a[k], b[0], a[k2])
            else:
                vs = (a[k], b[k], b[k2], a[k2])
            try:
                faces.append(bm.faces.new(vs))
            except ValueError:
                pass
        for f in faces:
            for l in f.loops:
                l[layer] = (*c, 1.0)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def ngon_slab(radius, z0, z1, sides, col, inset_top=0.0, jitter=0.05, seed=0, rot=None):
    """Dalle polygonale (bord légèrement penché si inset_top > 0)."""
    rot = math.pi / sides if rot is None else rot
    return prism((0, 0, (z0 + z1) / 2), radius, z1 - z0, sides, col, radius2=radius - inset_top,
                 jitter=jitter, seed=seed, rot=rot)


def sphere(center, r, col, subdiv=1, jitter=0.0):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=r)
    bmesh.ops.translate(bm, vec=Vector(center), verts=bm.verts)
    return _paint_all(bm, col, jitter)


def petal(base, direction, length, width, col):
    """Pétale plat et pointu (losange épais) orienté selon direction."""
    d = Vector(direction).normalized()
    side = d.cross(Vector((0, 0, 1)))
    if side.length < 1e-3:
        side = Vector((1, 0, 0))
    side.normalize()
    up = side.cross(d).normalized()
    b = Vector(base)
    pts = [b, b + d * length * 0.45 + side * width, b + d * length, b + d * length * 0.45 - side * width]
    th = up * width * 0.25
    bm = bmesh.new()
    top = [bm.verts.new(p + th) for p in pts]
    bot = [bm.verts.new(p - th) for p in pts]
    bm.faces.new(top)
    bm.faces.new(list(reversed(bot)))
    for i in range(4):
        j = (i + 1) % 4
        bm.faces.new((top[j], top[i], bot[i], bot[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _paint_all(bm, col)


def crystal(base, h, r, lean=(0.0, 0.0), sides=6):
    bm = bmesh.new()
    b = Vector(base)
    mid = b + Vector((lean[0] * 0.5, lean[1] * 0.5, h * 0.62))
    tip = b + Vector((lean[0], lean[1], h))
    r0 = [bm.verts.new(b + Vector((r * math.cos(a), r * math.sin(a), 0)))
          for a in [2 * math.pi * k / sides for k in range(sides)]]
    r1 = [bm.verts.new(mid + Vector((r * 0.92 * math.cos(a), r * 0.92 * math.sin(a), 0)))
          for a in [2 * math.pi * k / sides for k in range(sides)]]
    t = bm.verts.new(tip)
    for k in range(sides):
        k2 = (k + 1) % sides
        bm.faces.new((r0[k], r0[k2], r1[k2], r1[k]))
        bm.faces.new((r1[k], r1[k2], t))
    bm.faces.new(list(reversed(r0)))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _paint_all(bm, "turq")


def join(parts):
    dst = bmesh.new()
    col_layer(dst)
    for p in parts:
        merge_into(dst, p)
    return dst


def to_object(name, bm, mats, col, parent=None, loc=(0, 0, 0), sharp_deg=35):
    """bmesh -> objet ; arêtes vives au-delà de sharp_deg (rendu facetté peint)."""
    bm.normal_update()
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    col.objects.link(obj)
    for m in mats:
        obj.data.materials.append(m)
    # Normales : lissées sous l'angle, vives au-delà (Blender 4.1+).
    with bpy.context.temp_override(object=obj, active_object=obj, selected_objects=[obj]):
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(sharp_deg))
    if parent is not None:
        obj.parent = parent
    obj.location = loc
    return obj


def empty(name, col, parent=None, loc=(0, 0, 0)):
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = "PLAIN_AXES"
    e.empty_display_size = 0.4
    col.objects.link(e)
    if parent is not None:
        e.parent = parent
    e.location = loc
    return e


def defense_materials():
    return {
        "painted": _mat("MAT_syl_defense_painted", vcol=True, rough=0.78),
        "bronze": _mat("MAT_syl_defense_bronze", vcol=True, rough=0.42, metal=0.45),
        "crystal": _mat("MAT_syl_crystal", base=C("turq"), rough=0.25, emit=C("turq"), emit_strength=1.6),
        "flash": _mat("MAT_syl_defense_flash", base=C("#FFD27A"), rough=1.0, emit=C("#FFB040"), emit_strength=8.0),
    }


# ------------------------------------------------------------------ pièces
FLOOR = 1.6          # dessus de la plateforme (m)
PIVOT_H = 1.35       # hauteur des tourillons au-dessus du plancher
MUZZLE_Y = -2.95     # bout de la gueule (repère du fût)


def socle_parts(level_done=True):
    parts = []
    sides = 8
    # Assise enterrée + premier gradin
    parts.append(ngon_slab(4.45, -0.5, 0.45, sides, STONE_SHADE, inset_top=0.15, seed=1))
    parts.append(ngon_slab(4.35, 0.45, 0.55, sides, "gold", jitter=0.0))  # liseré
    if not level_done:
        return parts
    # Tour basse
    parts.append(ngon_slab(3.95, 0.55, FLOOR - 0.12, sides, STONE, inset_top=0.12, seed=2))
    parts.append(ngon_slab(4.05, FLOOR - 0.12, FLOOR - 0.02, sides, EMERALD, jitter=0.0))
    parts.append(ngon_slab(3.9, FLOOR - 0.04, FLOOR + 0.02, sides, STONE_SHADE, jitter=0.07, seed=4))
    # Assises de pierre (bandes horizontales légèrement saillantes)
    parts.append(ngon_slab(4.0, 0.95, 1.02, sides, STONE_SHADE, jitter=0.03, seed=3))
    # Merlons sur les 6 faces avant/côtés (l'arrière reste ouvert pour l'escalier)
    for i in range(sides):
        a = 2 * math.pi * i / sides
        if abs(math.sin(a) - 1.0) < 0.2:   # face +Y : escalier
            continue
        x, y = 3.62 * math.cos(a), 3.62 * math.sin(a)
        parts.append(box((x, y, FLOOR + 0.32), (1.3, 0.5, 0.64), STONE, seed=10 + i, rot_z=a + math.pi / 2))
        parts.append(box((x, y, FLOOR + 0.67), (1.4, 0.6, 0.08), "gold", jitter=0.0, rot_z=a + math.pi / 2))
        # Cristal de Sylvaris serti dans les merlons avant
        if math.sin(a) < -0.5:
            parts.append(crystal((x * 1.02, y * 1.02, FLOOR + 0.7), 0.55, 0.13, lean=(x * 0.02, y * 0.02)))
    # Escalier arrière (+Y)
    for s in range(3):
        parts.append(box((0, 4.05 + s * 0.42, 1.25 - s * 0.42), (1.8, 0.45, 0.32), STONE_SHADE, seed=20 + s))
    # Plancher : dalles + rosace dorée sous la tourelle
    parts.append(ngon_slab(2.35, FLOOR, FLOOR + 0.04, 16, "gold", jitter=0.0))
    # Pile de boulets (arrière gauche)
    for (dx, dy, dz) in [(-0.2, -0.2, 0), (0.2, -0.2, 0), (-0.2, 0.2, 0), (0.2, 0.2, 0), (0, 0, 0.3)]:
        parts.append(sphere((-2.45 + dx, 1.75 + dy, FLOOR + 0.22 + dz), 0.21, IRON, subdiv=1))
    # Tonneau de poudre (arrière droit)
    parts.append(prism((2.45, 1.75, FLOOR + 0.45), 0.36, 0.9, 8, WOOD, radius2=0.36, seed=30))
    parts.append(prism((2.45, 1.75, FLOOR + 0.25), 0.39, 0.08, 8, IRON, jitter=0.0))
    parts.append(prism((2.45, 1.75, FLOOR + 0.68), 0.39, 0.08, 8, IRON, jitter=0.0))
    # Mâts d'étendard aux coins arrière
    for sx in (-1, 1):
        parts.append(prism((sx * 3.05, 2.55, FLOOR + 1.5), 0.07, 3.0, 6, WOOD_LIGHT, jitter=0.0))
        parts.append(sphere((sx * 3.05, 2.55, FLOOR + 3.05), 0.13, "gold", subdiv=1))
    return parts


def flags(col, mats, parent):
    """Étendards émeraude et or (pièce à part, ondulent dans le clip idle)."""
    out = []
    for sx in (-1, 1):
        bm = bmesh.new()
        layer = col_layer(bm)
        w, h, nx = 1.3, 0.85, 5
        grid = []
        for i in range(nx + 1):
            t = i / nx
            row = []
            for j in range(3):
                z = -h * j / 2 * (1 - 0.35 * t)
                row.append(bm.verts.new((sx * t * w, 0, z)))
            grid.append(row)
        for i in range(nx):
            for j in range(2):
                f = bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))
                c = C("gold") if j == 0 and i % 2 == 0 else C(EMERALD)
                for l in f.loops:
                    l[layer] = (*c, 1.0)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        o = to_object(f"SYL_canon_etendard_{'g' if sx < 0 else 'd'}", bm, [mats["painted"]], col,
                      parent=parent, loc=(sx * 3.1, 2.55, FLOOR + 2.85), sharp_deg=80)
        out.append(o)
    return out


def affut_parts():
    """Couronne tournante + affût, en repère TOURELLE (origine = centre du plancher)."""
    parts = []
    parts.append(prism((0, 0, 0.2), 1.95, 0.4, 16, STONE, radius2=1.85, seed=40))
    parts.append(prism((0, 0, 0.42), 2.02, 0.1, 16, "gold", jitter=0.0))
    # Flasques de l'affût (profil en escalier, bois + arête dorée)
    prof = [(-1.15, 0.45), (1.45, 0.45), (1.45, 0.75), (0.85, 0.85), (0.6, 1.15), (0.1, 1.2),
            (-0.15, 1.55), (-0.75, 1.55), (-1.15, 1.2)]
    for sx in (-1, 1):
        bm = bmesh.new()
        x0, x1 = sx * 0.62, sx * 0.9
        f0 = [bm.verts.new((x0, y, z)) for y, z in prof]
        f1 = [bm.verts.new((x1, y, z)) for y, z in prof]
        bm.faces.new(f0)
        bm.faces.new(list(reversed(f1)))
        n = len(prof)
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((f0[i], f0[j], f1[j], f1[i]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        parts.append(_paint_all(bm, EMERALD, 0.08, 50 + sx))
        # Ferrures dorées
        parts.append(box((sx * 0.76, -0.45, 1.57), (0.34, 0.65, 0.07), "gold", jitter=0.0))
        parts.append(box((sx * 0.76, 0.85, 0.88), (0.34, 0.5, 0.07), "gold", jitter=0.0))
        # Feuille d'ornement (volute) sur la joue extérieure
        parts.append(petal((sx * 0.93, 0.6, 0.6), (0, -0.55, 0.8), 0.85, 0.16, EMERALD))
        # Roues pleines
        for wy in (-0.75, 0.95):
            parts.append(prism((sx * 1.05, wy, 0.66), 0.24, 0.16, 10, WOOD_LIGHT, axis="X", seed=60))
            parts.append(prism((sx * 1.15, wy, 0.66), 0.09, 0.05, 6, "gold", axis="X", jitter=0.0))
    # Entretoise arrière + coin de pointage
    parts.append(box((0, 1.1, 0.62), (1.3, 0.35, 0.3), WOOD_LIGHT, seed=70))
    parts.append(box((0, 0.55, 0.95), (0.8, 0.6, 0.18), WOOD, seed=71))
    return parts


def barrel_parts():
    """Fût en repère RECUL (origine = axe des tourillons ; le canon regarde -Y)."""
    profile = [
        (2.05, 0.0), (1.98, 0.12), (1.88, 0.17), (1.78, 0.12), (1.72, 0.08),   # bouton en bourgeon
        (1.64, 0.10), (1.58, 0.32), (1.48, 0.50), (1.40, 0.56),                 # culasse
        (1.25, 0.60), (1.10, 0.60), (1.04, 0.55),                               # renfort de culasse
        (0.55, 0.53), (0.48, 0.58), (0.36, 0.58), (0.30, 0.52),                 # bague émeraude
        (-0.55, 0.47), (-0.62, 0.52), (-0.74, 0.52), (-0.80, 0.46),             # bague volée
        (-2.05, 0.41), (-2.15, 0.47), (-2.30, 0.47), (-2.40, 0.43),             # bague de bouche
        (-2.62, 0.47), (-2.80, 0.62), (-2.90, 0.66), (-2.95, 0.6),              # gueule évasée
        (-2.95, 0.30), (-2.62, 0.28), (-2.62, 0.0),                             # âme
    ]
    cols = [
        "gold", "gold", "gold", BRONZE_DARK, BRONZE_DARK,
        BRONZE, BRONZE, BRONZE_DARK,
        "gold", "gold", BRONZE,
        BRONZE, EMERALD, EMERALD, EMERALD,
        BRONZE, EMERALD, EMERALD, EMERALD,
        BRONZE, "gold", "gold", "gold",
        BRONZE, "gold", "gold", "gold",
        BORE, BORE, BORE,
    ]
    parts = [lathe_y(profile, 14, cols)]
    # Couronne de pétales autour de la gueule (fleur de Sylvaris)
    for k in range(7):
        a = 2 * math.pi * k / 7 + 0.3
        d = Vector((math.cos(a) * 0.55, -1.0, math.sin(a) * 0.55))
        base = (math.cos(a) * 0.55, -2.55, math.sin(a) * 0.55)
        parts.append(petal(base, d, 0.62, 0.17, "gold"))
    # Tourillons + chapes dorées
    parts.append(prism((0, 0, 0), 0.17, 1.55, 8, BRONZE_DARK, axis="X", jitter=0.0))
    for sx in (-1, 1):
        parts.append(prism((sx * 0.8, 0, 0), 0.22, 0.12, 8, "gold", axis="X", jitter=0.0))
    # Anses en dauphin stylisées → ici deux feuilles d'or posées sur le dessus
    for sx in (-1, 1):
        parts.append(petal((sx * 0.18, 0.55, 0.5), (sx * 0.15, -0.9, 0.35), 0.75, 0.12, "gold"))
    # Sertissure du joyau
    parts.append(prism((0, 0.85, 0.6), 0.2, 0.14, 6, "gold", jitter=0.0))
    return parts


def flash_mesh():
    """Flamme de bouche : étoile de cônes croisés vers -Y, origine au bout de la gueule."""
    parts = []
    parts.append(prism((0, -1.3, 0), 0.8, 2.6, 7, "#FFE6A0", axis="Y", radius2=0.02, jitter=0.0))
    for k in range(5):
        a = 2 * math.pi * k / 5
        d = Vector((math.cos(a) * 0.9, -0.55, math.sin(a) * 0.9))
        parts.append(petal((0, 0, 0), d, 1.5, 0.42, "#FFB347"))
    return parts


# ------------------------------------------------------------------ animation
def _key(obj, path, frame, value, interp="BEZIER"):
    setattr(obj, path, value) if not isinstance(value, tuple) else setattr(obj, path, value)
    obj.keyframe_insert(data_path=path, frame=frame)


def _push_clip(obj, clip, start, end):
    """Range l'action active de l'objet dans une piste NLA nommée clip (export NLA_TRACKS)."""
    ad = obj.animation_data
    act = ad.action
    act.name = f"{clip}_{obj.name}"
    tr = ad.nla_tracks.new()
    tr.name = clip
    st = tr.strips.new(clip, int(start), act)
    st.frame_end = end
    ad.action = None


def _set_interp(obj, mode):
    ad = obj.animation_data
    if not ad or not ad.action:
        return
    act = ad.action
    curves = []
    if hasattr(act, "fcurves") and len(getattr(act, "fcurves", [])):
        curves = list(act.fcurves)
    else:
        for layer in getattr(act, "layers", []):
            for strip in layer.strips:
                for cb in strip.channelbags:
                    curves.extend(cb.fcurves)
    for fc in curves:
        for kp in fc.keyframe_points:
            kp.interpolation = mode


def animate_fire(recul, flash, flash_scale=1.0):
    """Clip « tir » : 0,8 s. Recul brutal (2 images), retour amorti, coup de gueule vers le haut,
    flamme qui jaillit puis s'éteint."""
    seq = [(0, 0.0, 0.0), (2, 0.78, -0.13), (4, 0.74, -0.10), (9, 0.5, -0.03), (15, 0.15, 0.015),
           (20, -0.02, 0.0), (24, 0.0, 0.0)]
    for f, dy, rx in seq:
        recul.location = (0, dy, 0)
        recul.rotation_euler = (rx, 0, 0)
        recul.keyframe_insert("location", frame=f)
        recul.keyframe_insert("rotation_euler", frame=f)
    _push_clip(recul, "tir", 0, 24)
    recul.location = (0, 0, 0)
    recul.rotation_euler = (0, 0, 0)

    z = 0.001
    for f, s, rot in [(0, z, 0.0), (1, 1.45 * flash_scale, 0.0), (2, 1.2 * flash_scale, 0.4),
                      (4, 0.7 * flash_scale, 0.8), (6, z, 1.0), (24, z, 1.0)]:
        flash.scale = (s, s * (1.25 if f in (1, 2) else 1.0), s)
        flash.rotation_euler = (0, rot, 0)
        flash.keyframe_insert("scale", frame=f)
        flash.keyframe_insert("rotation_euler", frame=f)
    _set_interp(flash, "LINEAR")
    _push_clip(flash, "tir", 0, 24)
    flash.scale = (z, z, z)
    flash.rotation_euler = (0, 0, 0)


def animate_idle(jewel, flags_):
    """Clip « idle » (3 s en boucle) : joyau qui tourne et pulse, étendards qui ondulent."""
    for f in range(0, 91, 15):
        t = f / 90
        jewel.rotation_euler = (0, 0, 2 * math.pi * t)
        jewel.location = (0, 0.85, 0.66 + 0.04 * math.sin(2 * math.pi * t))
        jewel.keyframe_insert("rotation_euler", frame=f)
        jewel.keyframe_insert("location", frame=f)
    _set_interp(jewel, "LINEAR")
    _push_clip(jewel, "idle", 0, 90)
    jewel.rotation_euler = (0, 0, 0)
    jewel.location = (0, 0.85, 0.66)
    for i, fl in enumerate(flags_):
        base = fl.rotation_euler.copy()
        for f in range(0, 91, 15):
            t = f / 90
            fl.rotation_euler = (base.x + 0.06 * math.sin(2 * math.pi * t * 2 + i),
                                 base.y, base.z + 0.22 * math.sin(2 * math.pi * t + i * 1.3))
            fl.keyframe_insert("rotation_euler", frame=f)
        _push_clip(fl, "idle", 0, 90)
        fl.rotation_euler = base


# ------------------------------------------------------------------ assemblages
def build_canon(col):
    mats = defense_materials()
    socle = to_object("SYL_canon_socle", join(socle_parts()), [mats["painted"]], col)
    fl = flags(col, mats, socle)
    tour = empty("TOURELLE", col, parent=socle, loc=(0, 0, FLOOR))
    to_object("SYL_canon_affut", join(affut_parts()), [mats["painted"]], col, parent=tour)
    piv = empty("CANON_PIVOT", col, parent=tour, loc=(0, -0.25, PIVOT_H))
    rec = empty("RECUL", col, parent=piv)
    to_object("SYL_canon_fut", join(barrel_parts()), [mats["bronze"]], col, parent=rec, sharp_deg=40)
    jewel = to_object("SYL_canon_joyau", crystal((0, 0, 0), 0.5, 0.15), [mats["crystal"]], col,
                      parent=rec, loc=(0, 0.85, 0.66))
    empty("MUZZLE", col, parent=rec, loc=(0, MUZZLE_Y - 0.05, 0))
    flash = to_object("SYL_canon_flash", join(flash_mesh()), [mats["flash"]], col, parent=rec,
                      loc=(0, MUZZLE_Y - 0.02, 0), sharp_deg=80)
    flash.scale = (0.001, 0.001, 0.001)
    animate_fire(rec, flash)
    animate_idle(jewel, fl)
    return socle


def build_canon_chantier(col):
    """Chantier : premier gradin posé, échafaudage, fût couché sur un berceau, caisses."""
    mats = defense_materials()
    parts = socle_parts(level_done=False)
    # Murs montés à mi-hauteur sur 5 côtés
    for i in range(8):
        if i in (2, 6):
            continue
        a = 2 * math.pi * i / 8 + math.pi / 8
        b = a + 2 * math.pi / 8
        mx, my = 3.75 * math.cos((a + b) / 2), 3.75 * math.sin((a + b) / 2)
        hh = 0.45 + 0.35 * ((i * 37) % 3) / 2
        parts.append(box((mx, my, 0.55 + hh / 2), (2.8, 0.5, hh), STONE, seed=80 + i, rot_z=(a + b) / 2 + math.pi / 2))
    # Échafaudage : 4 poteaux + traverses
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(prism((sx * 3.3, sy * 3.3, 1.9), 0.08, 2.8, 6, WOOD_LIGHT, jitter=0.0))
        parts.append(box((sx * 3.3, 0, 2.2), (0.12, 6.8, 0.12), WOOD_LIGHT, jitter=0.0))
        parts.append(box((sx * 3.3, 0, 1.2), (0.6, 6.8, 0.08), WOOD, jitter=0.0))
    parts.append(box((0, -3.3, 2.9), (6.8, 0.12, 0.12), WOOD_LIGHT, jitter=0.0))
    # Berceau du fût + caisses + pierres taillées
    parts.append(box((1.0, -0.2, 0.75), (0.4, 0.9, 0.4), WOOD, seed=90))
    parts.append(box((1.0, 2.2, 0.75), (0.4, 0.9, 0.4), WOOD, seed=91))
    parts.append(box((-2.0, 1.6, 0.9), (0.9, 0.9, 0.7), WOOD_LIGHT, seed=92, rot_z=0.3))
    parts.append(box((-2.4, -1.4, 0.8), (1.2, 0.6, 0.5), STONE, seed=93, rot_z=-0.2))
    parts.append(box((-1.4, -2.2, 0.75), (0.9, 0.6, 0.4), STONE, seed=94, rot_z=0.5))
    for (dx, dy) in [(-0.2, -0.2), (0.2, -0.2), (0.0, 0.15)]:
        parts.append(sphere((2.4 + dx, -2.0 + dy, 0.75), 0.21, IRON, subdiv=1))
    socle = to_object("SYL_canon_chantier", join(parts), [mats["painted"]], col)
    # Fût couché (sans gueule fleurie complète : pétales posés à côté)
    barrel = join(barrel_parts())
    bmesh.ops.translate(barrel, vec=Vector((1.0, 0.6, 1.45)), verts=barrel.verts)
    to_object("SYL_canon_chantier_fut", barrel, [mats["bronze"]], col, parent=socle, sharp_deg=40)
    return socle

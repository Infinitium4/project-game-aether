"""PROJECT AETHER - bibliothèque commune (Blender 4.2+/5.x, bpy).

Convention : unité = mètre, Blender Z haut, export glTF Y haut (PROVISOIRE, à confirmer
avec ASSET_CONTRACT.md). Les couleurs de la palette Sylvaris sont stockées en sRGB hex et
converties en linéaire pour les couleurs de sommet.
"""
import math
import random

import bmesh
import bpy
from mathutils import Vector, noise

# ---------------------------------------------------------------- palette
PAL = {
    "deep": "#254D36",      # vert profond
    "green": "#6AA950",     # vert végétal
    "turq": "#42C9D0",      # turquoise magique
    "ivory": "#EDE1BF",     # pierre ivoire
    "gold": "#D4A64E",      # or ancien
    "violet": "#BA82C4",    # violet floral
    # teintes dérivées (documentées dans ART_BIBLE §3)
    "rock_shadow": "#7C6F7E",
    "rock_light": "#B7A68F",
    "rock_dark": "#6A5A72",
    "moss": "#4E8A44",
    "water_deep": "#2B9DB0",
    "bark": "#6B4A3A",
    "bark_light": "#9A7455",
}


def srgb_to_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hexc(h):
    h = h.lstrip("#")
    return tuple(srgb_to_lin(int(h[i:i + 2], 16) / 255.0) for i in (0, 2, 4))


def C(name):
    return hexc(PAL[name]) if name in PAL else hexc(name)


def lerp(a, b, t):
    return a + (b - a) * t


def clamp(x, a=0.0, b=1.0):
    return a if x < a else b if x > b else x


def smooth(a, b, x):
    t = clamp((x - a) / (b - a)) if b != a else 0.0
    return t * t * (3 - 2 * t)


def mix(c1, c2, t):
    t = clamp(t)
    return tuple(lerp(c1[i], c2[i], t) for i in range(3))


def mix_multi(stops, t):
    """stops: [(pos, color)] triés."""
    if t <= stops[0][0]:
        return stops[0][1]
    for (p0, c0), (p1, c1) in zip(stops, stops[1:]):
        if t <= p1:
            return mix(c0, c1, (t - p0) / (p1 - p0))
    return stops[-1][1]


# ---------------------------------------------------------------- bruit
def n3(x, y, z, seed=0):
    return noise.noise(Vector((x + seed * 13.17, y + seed * 7.71, z + seed * 3.37)))


def fbm(x, y, z, seed=0, octaves=4, lac=2.0, gain=0.5):
    s, a, f = 0.0, 1.0, 1.0
    for _ in range(octaves):
        s += a * n3(x * f, y * f, z * f, seed)
        a *= gain
        f *= lac
    return s


def ridge(x, y, z, seed=0, octaves=3):
    s, a, f = 0.0, 1.0, 1.0
    for _ in range(octaves):
        s += a * (1.0 - abs(n3(x * f, y * f, z * f, seed)))
        a *= 0.5
        f *= 2.0
    return s / 1.75


# ---------------------------------------------------------------- scène / matériaux
def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = "METRIC"
    sc.unit_settings.scale_length = 1.0
    return sc


def collection(name, parent=None):
    col = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    par = parent or bpy.context.scene.collection
    if col.name not in par.children:
        par.children.link(col)
    return col


def _mat(name, base=(0.8, 0.8, 0.8), rough=0.85, metal=0.0, vcol=False, emit=None,
         emit_strength=0.0, alpha=None):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    bsdf.inputs["Base Color"].default_value = (*base, 1.0)
    if vcol:
        node = nt.nodes.new("ShaderNodeVertexColor")
        node.layer_name = "Col"
        nt.links.new(node.outputs["Color"], bsdf.inputs["Base Color"])
    if emit is not None:
        bsdf.inputs["Emission Color"].default_value = (*emit, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emit_strength
    if alpha is not None:
        bsdf.inputs["Alpha"].default_value = alpha
        if hasattr(m, "surface_render_method"):
            m.surface_render_method = "BLENDED"
    return m


def materials():
    return {
        "painted": _mat("MAT_syl_painted", vcol=True, rough=0.88),
        "crystal": _mat("MAT_syl_crystal", base=C("turq"), rough=0.25, emit=C("turq"),
                        emit_strength=1.6),
        "water": _mat("MAT_syl_water", base=C("turq"), rough=0.12, vcol=True, alpha=0.8),
        "gold": _mat("MAT_syl_gold", base=C("gold"), rough=0.4, metal=0.8),
    }


# ---------------------------------------------------------------- création de mesh
def make_object(name, bm, mat, col, smooth_angle=None, vcol_fn=None):
    """Convertit un bmesh en objet. vcol_fn(vert)->rgb remplit la couche 'Col'."""
    bm.normal_update()
    layer = col_layer(bm)
    if vcol_fn:
        paint(bm, vcol_fn)
    if smooth_angle is not None:
        for e in bm.edges:
            if len(e.link_faces) == 2:
                e.smooth = e.calc_face_angle(0) < smooth_angle
        for f in bm.faces:
            f.smooth = True
    bmesh.ops.dissolve_degenerate(bm, dist=1e-4, edges=bm.edges)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if smooth_angle is None:
        for p in mesh.polygons:
            p.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    col.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    return obj


def tube(path, radii, sides=8, caps=(True, True), twist=0.0, wobble=0.0, seed=0,
         rad_fn=None):
    """Tube le long d'une polyligne avec repère à transport parallèle.
    rad_fn(i, a)->facteur de rayon par sommet (a = angle autour) pour sculpter."""
    bm = bmesh.new()
    pts = [Vector(p) for p in path]
    n = len(pts)
    tang = []
    for i in range(n):
        a = pts[max(i - 1, 0)]
        b = pts[min(i + 1, n - 1)]
        tang.append((b - a).normalized())
    ref = Vector((0, 0, 1)) if abs(tang[0].z) < 0.9 else Vector((1, 0, 0))
    nrm = tang[0].cross(ref).normalized()
    rings = []
    for i in range(n):
        t = tang[i]
        nrm = (nrm - t * nrm.dot(t)).normalized()
        bn = t.cross(nrm).normalized()
        ring = []
        for k in range(sides):
            a = 2 * math.pi * k / sides + twist * i
            f = rad_fn(i, a) if rad_fn else 1.0
            r = radii[i] * f
            p = pts[i] + (nrm * math.cos(a) + bn * math.sin(a)) * r
            ring.append(bm.verts.new(p))
        rings.append(ring)
    for i in range(n - 1):
        for k in range(sides):
            k2 = (k + 1) % sides
            try:
                bm.faces.new((rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]))
            except ValueError:
                pass
    if caps[0]:
        c = bm.verts.new(pts[0])
        for k in range(sides):
            bm.faces.new((c, rings[0][(k + 1) % sides], rings[0][k]))
    if caps[1]:
        c = bm.verts.new(pts[-1])
        for k in range(sides):
            bm.faces.new((c, rings[-1][k], rings[-1][(k + 1) % sides]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def blob(center, radii, subdiv=2, amp=0.18, seed=0, flat_bottom=0.0):
    """Masse organique (canopée, buisson) : icosphère déformée par bruit."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
    cx, cy, cz = center
    for v in bm.verts:
        d = v.co.normalized()
        k = 1.0 + amp * fbm(d.x * 1.7, d.y * 1.7, d.z * 1.7, seed, 3)
        z = d.z
        if z < 0:
            z *= (1.0 - flat_bottom)
        v.co = Vector((cx + d.x * radii[0] * k, cy + d.y * radii[1] * k,
                       cz + z * radii[2] * k))
    return bm


def col_layer(bm):
    return bm.loops.layers.color.get("Col") or bm.loops.layers.color.new("Col")


def paint(bm, fn):
    """fn(vert)->rgb linéaire ; écrit la couche de couleur 'Col'."""
    bm.normal_update()
    layer = col_layer(bm)
    for v in bm.verts:
        c = fn(v)
        for l in v.link_loops:
            l[layer] = (c[0], c[1], c[2], 1.0)


def paint_rings(bm, nrings, sides, fn, cap_color=None):
    """Pour les mesh issus de tube() : fn(i, k)->rgb (i = anneau, k = côté)."""
    layer = col_layer(bm)
    bm.verts.ensure_lookup_table()
    for idx, v in enumerate(bm.verts):
        if idx < nrings * sides:
            c = fn(idx // sides, idx % sides)
        else:
            c = cap_color or fn(0 if idx == nrings * sides else nrings - 1, 0)
        for l in v.link_loops:
            l[layer] = (c[0], c[1], c[2], 1.0)


def merge_into(dst, src):
    """Fusionne un bmesh dans un autre en copiant les couleurs de boucle."""
    dl = col_layer(dst)
    sl = src.loops.layers.color.get("Col")
    mp = {}
    for v in src.verts:
        mp[v] = dst.verts.new(v.co)
    for f in src.faces:
        try:
            nf = dst.faces.new([mp[v] for v in f.verts])
        except ValueError:
            continue
        if sl:
            for ls, ld in zip(f.loops, nf.loops):
                ld[dl] = ls[sl]
    src.free()


def crystal_bm(base, height, radius, lean=(0, 0), sides=6, seed=0):
    path = [Vector(base),
            Vector(base) + Vector((lean[0] * 0.5, lean[1] * 0.5, height * 0.62)),
            Vector(base) + Vector((lean[0], lean[1], height))]
    radii = [radius, radius * 0.92, 0.0001]
    bm = tube(path, radii, sides=sides, caps=(True, False), twist=0.0)
    # pointe : on resserre le dernier anneau en un seul sommet
    return bm


def tri_count(obj):
    dg = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(dg)
    me = ev.to_mesh()
    me.calc_loop_triangles()
    n = len(me.loop_triangles)
    ev.to_mesh_clear()
    return n

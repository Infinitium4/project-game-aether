"""Props de Sylvaris : arbres, cristaux, flèches rocheuses, ruines, fleurs, cascades."""
import math
import random

import bmesh
from mathutils import Vector

from .common import (C, blob, clamp, fbm, lerp, merge_into, mix, mix_multi, n3, paint,
                     paint_rings, smooth, tube, col_layer)

LEAF_STOPS = [(0.0, C("deep")), (0.5, C("green")), (1.0, mix(C("green"), C("ivory"), 0.35))]


def leaf_blob(center, radii, seed, subdiv=2, bloom=0.0, amp=0.26):
    bm = blob(center, radii, subdiv=subdiv, amp=amp, seed=seed, flat_bottom=0.35)
    cx, cy, cz = center

    def fn(v):
        h = clamp((v.co.z - (cz - radii[2])) / (2 * radii[2]))
        c = mix_multi(LEAF_STOPS, 0.15 + 0.85 * h * (0.65 + 0.35 * clamp(v.normal.z * 0.5 + 0.5)))
        fl = smooth(0.35, 0.55, fbm(v.co.x * 0.3, v.co.y * 0.3, v.co.z * 0.3, seed + 7, 2))
        return mix(c, C("violet"), fl * bloom)

    paint(bm, fn)
    return bm


def tilted_blob(center, radii, tilt_axis, tilt, seed, bloom, subdiv=2, amp=0.3):
    bm = leaf_blob(center, radii, seed, subdiv=subdiv, bloom=bloom, amp=amp)
    import mathutils
    rot = mathutils.Matrix.Rotation(tilt, 3, tilt_axis)
    c = Vector(center)
    for v in bm.verts:
        v.co = c + rot @ (v.co - c)
    return bm


def small_tree(pos, h, seed, bloom=0.25):
    """Arbre de Sylvaris : tronc en S évasé à la base, deux branches, canopée asymétrique
    en lobes inclinés qui balaient vers la lumière (silhouette de vent)."""
    x, y, z = pos
    r = random.Random(seed)
    wind = r.uniform(0, 6.28)
    wx, wy = math.cos(wind), math.sin(wind)
    n = 7
    path = []
    for i in range(n):
        t = i / (n - 1)
        s_ = 0.12 * h * math.sin(t * 3.4 + seed) * t
        path.append((x + wx * h * 0.22 * t ** 2 - wy * s_, y + wy * h * 0.22 * t ** 2 + wx * s_, z - 0.6 + h * 0.66 * t))
    rad = [h * 0.07 * (1 - 0.7 * (i / (n - 1))) + h * 0.012 for i in range(n)]
    bm = tube(path, rad, sides=7, caps=(False, False),
              rad_fn=lambda i, a: 1 + (0.9 * (1 - i / 2.0) ** 2 * (0.4 + 0.6 * abs(math.cos(2.5 * a + seed))) if i < 2 else 0)
              + 0.05 * math.sin(5 * a + i))
    paint_rings(bm, n, 7, lambda i, k: mix(mix(C("bark"), C("moss"), 0.35 * (1 - i / 3) if i < 3 else 0.0), C("bark_light"),
                                           0.15 + 0.5 * (i / (n - 1)) * (0.5 + 0.5 * (k % 2))))
    top = Vector(path[-1])
    # branche latérale
    ba = wind + r.choice([-1.2, 1.2])
    bp = [(path[3][0] + math.cos(ba) * h * 0.2 * q, path[3][1] + math.sin(ba) * h * 0.2 * q, path[3][2] + h * (0.1 * q + 0.08 * q * q)) for q in (0, 0.5, 1)]
    br = tube(bp, [h * 0.028, h * 0.022, h * 0.014], sides=5, caps=(False, True))
    paint_rings(br, 3, 5, lambda i, k: mix(C("bark"), C("bark_light"), 0.3 + 0.2 * i), cap_color=C("bark_light"))
    merge_into(bm, br)
    lobes = [(top, h * 0.34, 0.0), (top + Vector((wx, wy, 0)) * h * 0.2 + Vector((0, 0, h * 0.12)), h * 0.27, 0.8),
             (Vector(bp[-1]) + Vector((0, 0, h * 0.1)), h * 0.24, 0.5)]
    if r.random() > 0.4:
        lobes.append((top - Vector((wx, wy, 0)) * h * 0.18 + Vector((0, 0, h * 0.08)), h * 0.2, 0.3))
    for j, (c, w, tl) in enumerate(lobes):
        merge_into(bm, tilted_blob((c.x, c.y, c.z), (w * 1.15, w * 1.15, w * 0.62), Vector((-wy, wx, 0)), -0.45 + 0.2 * j,
                                   seed * 3 + j, bloom + 0.3 * (j == 1), amp=0.34))
    return bm


def crystal_cluster(pos, scale, seed, n=5, lean_out=(0.0, 0.0), flip=False):
    """Grappe de cristaux (hex. facettés, pointe nette) – ≈ 30 tri chacun."""
    x, y, z = pos
    r = random.Random(seed)
    bm = bmesh.new()
    for i in range(n):
        ang = r.uniform(0, 6.28)
        d = r.uniform(0, 0.9) * scale
        base = Vector((x + math.cos(ang) * d, y + math.sin(ang) * d, z - 0.3))
        hgt = scale * r.uniform(1.2, 3.4) * (1.6 if i == 0 else 1.0)
        rad = scale * r.uniform(0.28, 0.5)
        lean = (r.uniform(-0.5, 0.5) * hgt * 0.35 + lean_out[0] * hgt * 0.3,
                r.uniform(-0.5, 0.5) * hgt * 0.35 + lean_out[1] * hgt * 0.3)
        path = [base, base + Vector((lean[0] * 0.5, lean[1] * 0.5, hgt * 0.64)),
                base + Vector((lean[0], lean[1], hgt))]
        b = tube(path, [rad, rad * 0.95, rad * 0.01], sides=6, caps=(True, False))
        paint_rings(b, 3, 6, lambda ii, k: mix_multi(
            [(0.0, mix(C("turq"), C("deep"), 0.35)), (0.5, C("turq")),
             (1.0, mix(C("turq"), C("ivory"), 0.6))], ii / 2))
        merge_into(bm, b)
    if flip:
        for v in bm.verts:
            v.co.z = 2 * z - v.co.z
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return bm


def spire(base, height, radius, lean_dir, lean, seed, sides=12, n=15):
    """Flèche rocheuse sculptée (strates, cannelures, courbe ascendante)."""
    bx, by, bz = base
    path, radii = [], []
    for i in range(n):
        t = i / (n - 1)
        off = lean * (t ** 2) * height
        sway = 0.06 * height * math.sin(t * 5.0 + seed)
        path.append((bx + lean_dir[0] * off - lean_dir[1] * sway,
                     by + lean_dir[1] * off + lean_dir[0] * sway, bz + height * t - 1.5))
        saw = (t * 9 + seed * 0.37) % 1.0
        stepped = 1.0 + 0.10 * (-saw + 1.6 * smooth(0.82, 1.0, saw))
        radii.append(max(0.45, radius * (1 - t) ** 0.78 * stepped + radius * 0.1 * (1 - t)))
    bm = tube(path, radii, sides=sides, caps=(False, True),
              rad_fn=lambda i, a: 1 + 0.10 * math.sin(5 * a + i * 0.15 + seed) + 0.10 * n3(a, i * 0.3, 0, seed)
              + 0.55 * max(0.0, math.cos(3 * a + seed)) ** 2 * (1 - i / (n - 1)) ** 1.6)

    def col(i, k):
        t = i / (n - 1)
        saw = (t * 9 + seed * 0.37) % 1.0
        c = mix_multi([(0.0, C("rock_shadow")), (0.35, C("rock_light")),
                       (0.8, mix(C("ivory"), C("rock_light"), 0.35)), (1.0, C("ivory"))], t)
        c = mix(c, C("ivory"), 0.15 * (1 - saw))
        c = mix(c, C("moss"), smooth(0.35, 0.0, t) * (0.5 + 0.5 * n3(k, i * 0.2, 0, seed)))
        return c

    paint_rings(bm, n, sides, col, cap_color=C("ivory"))
    return bm, Vector(path[-1])


def band(center, radius, thickness=0.45, z_axis_tilt=0.0, sides=5, seg=18):
    """Bague décorative (or) – tube en cercle."""
    path = [(center[0] + radius * math.cos(2 * math.pi * i / seg),
             center[1] + radius * math.sin(2 * math.pi * i / seg), center[2]) for i in range(seg + 1)]
    bm = tube(path, [thickness] * (seg + 1), sides=sides, caps=(False, False))
    paint(bm, lambda v: mix(C("gold"), C("ivory"), 0.3))
    return bm


def arch(p0, p1, rise, thick0, thick1, seed, seg=18, sides=8, colors=("ivory", "rock_light")):
    """Arche naturelle/ruine : tube le long d'un arc de cercle aplati."""
    a, b = Vector(p0), Vector(p1)
    path, radii = [], []
    for i in range(seg + 1):
        t = i / seg
        p = a.lerp(b, t)
        p.z += rise * math.sin(math.pi * t) ** 0.85
        path.append(p)
        radii.append(lerp(thick0, thick1, math.sin(math.pi * t)) * (1 + 0.1 * n3(t * 4, 0, 0, seed)))
    bm = tube(path, radii, sides=sides, caps=(True, True),
              rad_fn=lambda i, ang: 1 + 0.15 * n3(ang * 1.5, i * 0.4, 0, seed + 3))
    paint_rings(bm, seg + 1, sides, lambda i, k: mix(
        C(colors[1]), C(colors[0]), clamp(math.sin(math.pi * i / seg) * 1.1)),
        cap_color=C(colors[1]))
    return bm


def broken_column(pos, h, r, seed):
    x, y, z = pos
    path = [(x, y, z - 0.2 + h * i / 5) for i in range(6)]
    radii = [r * 1.25, r, r * 0.92, r * 0.92, r * 0.98, r * 0.85]
    bm = tube(path, radii, sides=9, caps=(False, True),
              rad_fn=lambda i, a: 1 + 0.07 * math.cos(9 * a) + (0.15 * n3(a, i, 0, seed) if i == 5 else 0))
    paint_rings(bm, 6, 9, lambda i, k: mix(C("rock_light"), C("ivory"), i / 5 * 0.8 + 0.1),
                cap_color=C("ivory"))
    return bm


def flowers_and_tufts(points, seed, tuft_h=1.7, flower_s=1.0):
    """Fleurs violettes/or/ivoire + touffes d'herbe croisées, fusionnées en un seul mesh."""
    r = random.Random(seed)
    bm = bmesh.new()
    col_layer(bm)
    lay = bm.loops.layers.color["Col"]
    for (x, y, z) in points:
        if r.random() < 0.6:
            # fleur : tige + 5 pétales (≈ 7 tri)
            hh = r.uniform(1.0, 2.0) * flower_s
            cen = Vector((x, y, z + hh))
            pc = r.choice([C("violet"), C("violet"), C("ivory"), C("gold")])
            ctr = bm.verts.new(cen + Vector((0, 0, 0.1)))
            ring = []
            for k in range(5):
                a = 2 * math.pi * k / 5 + r.uniform(0, 1)
                ring.append(bm.verts.new(cen + Vector((math.cos(a) * 0.95 * flower_s, math.sin(a) * 0.95 * flower_s, -0.2))))
            stem = bm.verts.new((x, y, z))
            for k in range(5):
                f = bm.faces.new((ctr, ring[k], ring[(k + 1) % 5]))
                for l in f.loops:
                    l[lay] = (*pc, 1.0)
            f = bm.faces.new((stem, ring[1], ring[0]))
            for l in f.loops:
                l[lay] = (*C("green"), 1.0)
        else:
            # touffe : 3 lames
            for k in range(3):
                a = r.uniform(0, 6.28)
                h = tuft_h * r.uniform(0.7, 1.4)
                b0 = bm.verts.new((x + math.cos(a) * 0.1, y + math.sin(a) * 0.1, z - 0.05))
                b1 = bm.verts.new((x - math.cos(a) * 0.1, y - math.sin(a) * 0.1, z - 0.05))
                tp = bm.verts.new((x + math.cos(a + 1.0) * 0.35, y + math.sin(a + 1.0) * 0.35, z + h))
                f = bm.faces.new((b0, b1, tp))
                f.loops[0][lay] = (*C("deep"), 1.0)
                f.loops[1][lay] = (*C("deep"), 1.0)
                f.loops[2][lay] = (*mix(C("green"), C("ivory"), 0.3), 1.0)
    return bm


def ribbon(path, widths, seed=0, fall_taper=True):
    """Bande de cascade avec UV (u = largeur 0..1, v = longueur 0..1) pour l'animation Babylon."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    lay = col_layer(bm)
    pts = [Vector(p) for p in path]
    n = len(pts)
    rows = []
    total = sum((pts[i + 1] - pts[i]).length for i in range(n - 1))
    acc = 0.0
    for i, p in enumerate(pts):
        if i:
            acc += (pts[i] - pts[i - 1]).length
        t = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)])
        side = t.cross(Vector((0, 0, 1)))
        if side.length < 1e-4:
            side = Vector((1, 0, 0))
        side.normalize()
        w = widths[i]
        wob = 0.12 * n3(i * 0.7, seed, 0, 3)
        rows.append((bm.verts.new(p - side * w * (0.5 + wob)), bm.verts.new(p + side * w * (0.5 - wob)),
                     acc / total))
    for i in range(n - 1):
        a0, a1, v0 = rows[i]
        b0, b1, v1 = rows[i + 1]
        f = bm.faces.new((a0, a1, b1, b0))
        for l in f.loops:
            vv = l.vert
            u = 0.0 if vv in (a0, b0) else 1.0
            v = v0 if vv in (a0, a1) else v1
            l[uv].uv = (u, v)
            fade = 1.0 - 0.0 * v
            col = mix(C("turq"), C("ivory"), 0.55 * (1 - smooth(0.0, 0.2, v)) + 0.25 * smooth(0.7, 1.0, v))
            l[lay] = (*col, 1.0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def tower(pos, h, r, seed):
    """Petite tour de Sylvaris : fût d'ivoire évasé, couronne dorée, toit turquoise relevé en pointes."""
    x, y, z = pos
    n = 9
    path = [(x + 0.7 * math.sin(i * 0.5 + seed) * (i / n), y + 0.5 * math.cos(i * 0.4) * (i / n), z - 0.8 + h * i / (n - 1)) for i in range(n)]
    rad = [r * (1.25 - 0.62 * (i / (n - 1)) ** 0.8) for i in range(n)]
    bm = tube(path, rad, sides=10, caps=(False, False),
              rad_fn=lambda i, a: 1 + 0.06 * math.sin(5 * a + i * 0.8) + (0.22 * max(0, math.cos(2.5 * a)) ** 2 * (1 - i / n) if i < 4 else 0))
    paint_rings(bm, n, 10, lambda i, k: mix(mix(C("ivory"), C("rock_light"), 0.25 + 0.15 * ((i + k) % 2)), C("moss"), 0.5 * (1 - smooth(0, 3, i))))
    top = Vector(path[-1])
    # balcon doré
    merge_into(bm, band((top.x, top.y, top.z - 0.4), rad[-1] * 1.3, 0.35, sides=5, seg=20))
    # toit : cône évasé relevé (profil concave) turquoise
    qs = [i / 11 for i in range(12)]
    rp = [(top.x, top.y, top.z + h * 0.46 * q) for q in qs]
    rr = [rad[-1] * 2.1 * ((1 - q) ** 1.9 + 0.16 * math.exp(-((q - 0.06) / 0.07) ** 2)) + 0.1 for q in qs]
    roof = tube(rp, rr, sides=10, caps=(False, True),
                rad_fn=lambda i, a: 1 + (0.22 * max(0, math.cos(5 * a)) * (1 - i / 11) ** 0.6))
    paint_rings(roof, 12, 10, lambda i, k: mix(mix(C("turq"), C("deep"), 0.3), C("turq"), i / 11) if i < 10 else mix(C("gold"), C("ivory"), 0.3), cap_color=mix(C("gold"), C("ivory"), 0.3))
    merge_into(bm, roof)
    return bm

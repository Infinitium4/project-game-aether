"""Trois propositions d'îles de Sylvaris. Tous les paramètres sont ici : reproductible."""
import math
import random

import bmesh
import bpy
from mathutils import Vector

from . import props
from .common import (hexc, C, clamp, collection, fbm, lerp, make_object, materials, merge_into, mix,
                     mix_multi, n3, paint, paint_rings, reset_scene, smooth, tube, col_layer)
from .terrain import Terrain, default_color

TAU = 2 * math.pi
PLAZA_STONE = mix(hexc("#D8CFB6"), hexc("#B5A9AE"), 0.45)


def th_of(x, y):
    return math.atan2(y, x) % TAU


def ang_diff(a, b):
    return (a - b + math.pi) % TAU - math.pi


def empty(name, loc, col, size=2.0, kind="ARROWS", **props_):
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = kind
    e.empty_display_size = size
    e.location = loc
    for k, v in props_.items():
        e[k] = v
    col.objects.link(e)
    return e


def add_mesh(name, bm, mat, col, flat=False, smooth_angle=None):
    return make_object(name, bm, mat, col, smooth_angle=math.radians(1) if flat else smooth_angle)


# ---------------------------------------------------------------- géométrie de sol
def polyline_dist(x, y, pts):
    best = 1e9
    for (ax, ay), (bx, by) in zip(pts, pts[1:]):
        dx, dy = bx - ax, by - ay
        L = dx * dx + dy * dy
        t = clamp(((x - ax) * dx + (y - ay) * dy) / L) if L else 0.0
        best = min(best, math.hypot(x - (ax + t * dx), y - (ay + t * dy)))
    return best


def catmull(pts, per=8):
    out = []
    P = [pts[0]] + list(pts) + [pts[-1]]
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        for k in range(per):
            t = k / per
            out.append(tuple(0.5 * ((2 * p1[j]) + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t * t
                                    + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t ** 3) for j in range(2)))
    out.append(tuple(pts[-1]))
    return out


def resample(pts, step):
    out = [pts[0]]
    acc = 0.0
    for a, b in zip(pts, pts[1:]):
        seg = math.hypot(b[0] - a[0], b[1] - a[1])
        while acc + seg >= step:
            t = (step - acc) / seg
            a = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
            out.append(a)
            seg = math.hypot(b[0] - a[0], b[1] - a[1])
            acc = 0.0
        acc += seg
    out.append(pts[-1])
    return out


def disc_bm(cx, cy, r, z_fn, off, color_fn, rings=3, segs=28, seed=0, wob=0.0):
    """Disque posé sur le terrain (z = z_fn + off) avec bord irrégulier."""
    bm = bmesh.new()
    lay = col_layer(bm)
    cen = bm.verts.new((cx, cy, z_fn(cx, cy) + off))
    prev = None
    rows = []
    for k in range(1, rings + 1):
        rr = r * k / rings
        row = []
        for i in range(segs):
            a = TAU * i / segs
            w = 1 + wob * n3(math.cos(a) * 2, math.sin(a) * 2, seed, 5)
            x, y = cx + math.cos(a) * rr * w, cy + math.sin(a) * rr * w
            row.append(bm.verts.new((x, y, z_fn(x, y) + off + (0.12 if k == rings else 0.0))))
        rows.append(row)
    for i in range(segs):
        j = (i + 1) % segs
        bm.faces.new((cen, rows[0][j], rows[0][i]))
        for k in range(rings - 1):
            bm.faces.new((rows[k][i], rows[k][j], rows[k + 1][j], rows[k + 1][i]))
    for f in bm.faces:
        for l in f.loops:
            v = l.vert.co
            l[lay] = (*color_fn(math.hypot(v.x - cx, v.y - cy) / r, v.x, v.y), 1.0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def strip_bm(z_fn, pts, width_fn, off, color_fn, with_uv=False):
    """Bande posée sur le terrain le long d'une polyligne 2D."""
    bm = bmesh.new()
    lay = col_layer(bm)
    uv = bm.loops.layers.uv.new("UVMap") if with_uv else None
    n = len(pts)
    total = sum(math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) for i in range(n - 1)) or 1.0
    rows, acc = [], 0.0
    for i, (x, y) in enumerate(pts):
        a, b = pts[max(i - 1, 0)], pts[min(i + 1, n - 1)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        L = math.hypot(dx, dy) or 1.0
        nx, ny = -dy / L, dx / L
        if i:
            acc += math.hypot(x - pts[i - 1][0], y - pts[i - 1][1])
        w = width_fn(i / (n - 1)) * 0.5
        p0 = (x - nx * w, y - ny * w)
        p1 = (x + nx * w, y + ny * w)
        rows.append((bm.verts.new((p0[0], p0[1], z_fn(*p0) + off)),
                     bm.verts.new((p1[0], p1[1], z_fn(*p1) + off)), acc / total))
    for i in range(n - 1):
        a0, a1, v0 = rows[i]
        b0, b1, v1 = rows[i + 1]
        f = bm.faces.new((a0, a1, b1, b0))
        for l in f.loops:
            vv = l.vert
            if uv:
                l[uv].uv = (0.0 if vv in (a0, b0) else 1.0, v0 if vv in (a0, a1) else v1)
            l[lay] = (*color_fn(v0 if vv in (a0, a1) else v1, vv in (a0, b0)), 1.0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def village(T, ctx, center, pads, river=None, plaza_r=13.0):
    """Place centrale, sols des emplacements et chemins : lisibilité du plan de village."""
    zf = T.top_fn
    bm = bmesh.new()

    def plaza_col(rr, x, y):
        c = mix(PLAZA_STONE, hexc("#E4DAC0"), 0.5 * (1 - rr))
        c = mix(c, C("turq"), smooth(0.58, 0.6, rr) * (1 - smooth(0.63, 0.65, rr)) * 0.8)
        c = mix(c, C("turq"), smooth(0.95, 0.985, rr) * 0.5)
        return mix(c, C("rock_shadow"), 0.07 * n3(x * 0.5, y * 0.5, 0, 4))

    merge_into(bm, disc_bm(center[0], center[1], plaza_r, zf, 0.22, plaza_col, rings=4, segs=36, seed=1, wob=0.03))
    for i, (x, y, z) in enumerate(pads):
        # chemin du centre vers l'emplacement
        d = Vector((x - center[0], y - center[1]))
        L = d.length
        mid_off = Vector((-d.y, d.x)).normalized() * (0.07 * L * math.sin(i * 1.7))
        pts = catmull([(center[0] + d.x / L * (plaza_r - 2), center[1] + d.y / L * (plaza_r - 2)),
                       (center[0] + d.x * 0.5 + mid_off.x, center[1] + d.y * 0.5 + mid_off.y),
                       (x, y)], per=6)
        pts = resample(pts, 2.2)
        merge_into(bm, strip_bm(zf, pts, lambda t: 2.6, 0.2,
                                lambda v, left: mix(PLAZA_STONE, C("rock_light"), 0.35 + 0.2 * (v > 0.9))))
    for (x, y, z) in pads:
        def padcol(rr, px, py):
            c = mix(hexc("#E4DAC0"), PLAZA_STONE, 0.3 + 0.5 * rr)
            return mix(c, C("rock_shadow"), smooth(0.9, 0.97, rr) * 0.45)
        merge_into(bm, disc_bm(x, y, 5.6, zf, 0.24, padcol, rings=2, segs=20, seed=2, wob=0.02))
    add_mesh("SYL_village_ground", bm, ctx["mats"]["painted"], ctx["col_main"], flat=True)


def ring_pads(T, rng, center, radii_counts, ok_fn, plaza_r=13.0):
    pads = []
    for ring_i, (rad, cnt) in enumerate(radii_counts):
        a0 = rng.uniform(0, TAU)
        for k in range(cnt):
            for attempt in range(40):
                a = a0 + TAU * k / cnt + rng.uniform(-0.18, 0.18) * (attempt > 0 or ring_i > 0)
                rr = rad + rng.uniform(-3, 3) * (attempt > 0) + 1.5 * attempt * rng.choice([-1, 1])
                x, y = center[0] + rr * math.cos(a), center[1] + rr * math.sin(a)
                if not T.inside(x, y, 0.84) or not ok_fn(x, y):
                    continue
                h0 = T.top_fn(x, y)
                if max(abs(T.top_fn(x + dx, y + dy) - h0) for dx in (-6, 6) for dy in (-6, 6)) > 0.7:
                    continue
                if math.hypot(x - center[0], y - center[1]) < plaza_r + 8.5:
                    continue
                if any(math.hypot(x - p[0], y - p[1]) < 12.5 for p in pads):
                    continue
                pads.append((x, y, h0))
                break
    return pads


def scatter(T, rng, n, pred, min_d, z_off=0.0, tries=6000, k_max=0.92):
    pts = []
    for _ in range(tries):
        if len(pts) >= n:
            break
        th = rng.uniform(0, TAU)
        rho = k_max * math.sqrt(rng.uniform(0.02, 1.0))
        r = T.R_fn(th) * rho
        x, y = r * math.cos(th), r * math.sin(th)
        if not pred(x, y) or T.slope(x, y) > 0.4:
            continue
        if any(math.hypot(x - p[0], y - p[1]) < min_d for p in pts):
            continue
        pts.append((x, y, T.top_fn(x, y) + z_off))
    return pts


def buildable_area(T, zone_fn=None, step=2.0):
    cnt, R, x = 0, 140, -140
    while x < R:
        y = -R
        while y < R:
            if T.inside(x, y, 0.88) and T.slope(x, y, 1.5) < 0.2 and (zone_fn is None or zone_fn(x, y)):
                cnt += 1
            y += step
        x += step
    return cnt * step * step


def flora(T, ctx, rng, n_clumps, n_tufts, avoid, seed):
    """Bouquets de fleurs (plus lisibles que des fleurs isolées) + touffes d'herbe."""
    pts = []
    centers = scatter(T, rng, n_clumps, lambda x, y: not avoid(x, y), 8.0, tries=8000, k_max=0.9)
    for (cx, cy, _) in centers:
        for _ in range(rng.randint(7, 12)):
            a, d = rng.uniform(0, TAU), rng.uniform(0.3, 3.4)
            x, y = cx + math.cos(a) * d, cy + math.sin(a) * d
            if T.inside(x, y, 0.93):
                pts.append((x, y, T.top_fn(x, y)))
    tufts = scatter(T, rng, n_tufts, lambda x, y: not avoid(x, y), 3.0, tries=30000)
    bm = props.flowers_and_tufts(pts + tufts, seed + 99)
    add_mesh("SYL_flora", bm, ctx["mats"]["painted"], ctx["col_main"], flat=True)
    return len(centers)


def trees(T, ctx, rng, n, h, pred, seed, bloom=0.3):
    pts = scatter(T, rng, n, pred, 10.0)
    bm = bmesh.new()
    for i, p in enumerate(pts):
        merge_into(bm, props.small_tree(p, h * rng.uniform(0.85, 1.4), seed + i, bloom=bloom))
    if pts:
        add_mesh("SYL_trees", bm, ctx["mats"]["painted"], ctx["col_main"])
    else:
        bm.free()
    return len(pts)


def crystals(ctx, spots, seed, rng, flip=False, name="SYL_crystals"):
    bm = bmesh.new()
    for i, (x, y, z, sc, lean) in enumerate(spots):
        merge_into(bm, props.crystal_cluster((x, y, z), sc, seed + 300 + i, n=rng.randint(4, 6),
                                             lean_out=lean, flip=flip))
    make_object(name, bm, ctx["mats"]["crystal"], ctx["col_main"], smooth_angle=math.radians(1))


def water_disc(ctx, name, cx, cy, r, level_z, T=None):
    bm = disc_bm(cx, cy, r, lambda x, y: level_z, 0.0,
                 lambda rr, x, y: mix(mix(C("water_deep"), C("turq"), smooth(0.0, 0.8, rr)), C("ivory"), smooth(0.86, 1.0, rr) * 0.55), rings=3, segs=28)
    add_mesh(name, bm, ctx["mats"]["water"], ctx["col_main"], flat=True)


def stream(T, ctx, name, pts2d, w0, w1, off=0.5):
    pts = resample(catmull(pts2d, 8), 2.4)
    bm = strip_bm(T.top_fn, pts, lambda t: lerp(w0, w1, t), off,
                  lambda v, left: mix(C("water_deep"), C("turq"), 0.5 + 0.4 * v),
                  with_uv=True)
    add_mesh(name, bm, ctx["mats"]["water"], ctx["col_main"], flat=True)
    return pts


def waterfall(ctx, name, start, out_dir, drop, width, seed=1, apron=3.6):
    """Cascade : bande verticale avec UV (u = largeur, v = longueur) + ancre pour Babylon."""
    sx, sy, sz = start
    dx, dy = out_dir
    pts, ws = [(sx - dx * 1.0, sy - dy * 1.0, sz)], [width * 0.9]
    n_fall = 28
    for i in range(1, n_fall + 1):
        t = i / n_fall
        out = apron * math.sin(min(t * 5.0, 1.0) * math.pi / 2)
        pts.append((sx + dx * out, sy + dy * out, sz - drop * (t ** 1.08)))
        ws.append(width * (1.0 + 0.55 * t))
    bm = props.ribbon(pts, ws, seed)
    add_mesh(f"SYL_{name}", bm, ctx["mats"]["water"], ctx["col_main"], flat=True)
    empty(f"ANCHOR_{name}", (sx, sy, sz), ctx["col_anchor"], size=3.0, kind="SINGLE_ARROW",
          flow_dir=[dx, dy, -1.0], width=width, drop=drop)


def setup(seed):
    reset_scene()
    col = collection("EXPORT")
    return {"mats": materials(), "col": col, "col_main": collection("MESH", col),
            "col_anchor": collection("ANCHORS", col), "rng": random.Random(seed), "seed": seed}


def river_carve(x, y, pts, depth=1.1, width=6.0):
    d = polyline_dist(x, y, pts)
    return -depth * (1 - smooth(0.0, width, d))


# ============================================================ A : COURONNE
def build_a(seed=11):
    ctx = setup(seed)
    mats, col_main, col_anchor, rng = ctx["mats"], ctx["col_main"], ctx["col_anchor"], ctx["rng"]
    back = math.radians(130)
    river = resample(catmull([(-30, 36), (-12, 24), (6, 8), (26, -2), (50, -10), (66, -22), (78, -27)], 8), 2.4)
    spring = (-30, 36)

    def R_fn(th):
        return 80 * (1 + 0.07 * fbm(math.cos(th) * 1.2, math.sin(th) * 1.2, 0.3, seed, 3) + 0.05 * math.cos(3 * th + 0.7))

    def backness(x, y):
        return smooth(-0.1, 0.9, math.cos(ang_diff(th_of(x, y), back)))

    def top_fn(x, y):
        r, th = math.hypot(x, y), th_of(x, y)
        rho = r / R_fn(th)
        hills = 1.4 * fbm(x * 0.03, y * 0.03, 0.0, seed + 1, 3) * smooth(0.25, 0.85, rho)
        ramp = 11.0 * backness(x, y) * smooth(0.52, 0.95, rho) * (0.7 + 0.5 * fbm(x * 0.05, y * 0.05, 2.0, seed + 2, 3))
        h = hills + ramp
        h += river_carve(x, y, river)
        h -= 1.3 * (1 - smooth(0, 9.0, math.hypot(x - spring[0], y - spring[1])))
        return h

    def cliff_fn(th):
        return 28 + 9 * fbm(math.cos(th) * 1.4, math.sin(th) * 1.4, 1.7, seed + 3, 3) + 5 * math.cos(th - back)

    T = Terrain("SYL_island_terrain", col_main, mats["painted"], R_fn, top_fn, cliff_fn, apex_z=-90,
                seed=seed, NA=112, color_fn=default_color, under_amp=0.9)
    T.build()

    # couronne de flèches rocheuses, inclinées vers le centre
    spires, gold = bmesh.new(), bmesh.new()
    tips, n_sp = [], 9
    for i in range(n_sp):
        a = back + math.radians(-108 + 216 * i / (n_sp - 1)) + rng.uniform(-0.04, 0.04)
        r = R_fn(a) * rng.uniform(0.80, 0.88)
        x, y = r * math.cos(a), r * math.sin(a)
        z = top_fn(x, y)
        cen = 1.0 - abs(i - (n_sp - 1) / 2) / ((n_sp - 1) / 2)
        height = 22 + 28 * cen ** 1.3 + rng.uniform(-3, 4)
        rad = 5.0 + 4.0 * cen + rng.uniform(-0.4, 0.8)
        b, tip = props.spire((x, y, z), height, rad, (-math.cos(a), -math.sin(a)), 0.2 + 0.08 * rng.random(), seed + i)
        merge_into(spires, b)
        tips.append((tip, rad, height, (x, y, z)))
        if height > 32:
            merge_into(gold, props.band((tip.x * 0.5 + x * 0.5, tip.y * 0.5 + y * 0.5, z - 1.5 + height * 0.56), rad * 0.46, 0.45))
            merge_into(gold, props.band((tip.x * 0.3 + x * 0.7, tip.y * 0.3 + y * 0.7, z - 1.5 + height * 0.34), rad * 0.7, 0.4))
    # arche reliant les deux flèches centrales
    t3, t5 = tips[3], tips[5]
    p0 = Vector((t3[0].x * 0.78 + t3[3][0] * 0.22, t3[0].y * 0.78 + t3[3][1] * 0.22, t3[3][2] + t3[2] * 0.6))
    p1 = Vector((t5[0].x * 0.78 + t5[3][0] * 0.22, t5[0].y * 0.78 + t5[3][1] * 0.22, t5[3][2] + t5[2] * 0.6))
    merge_into(spires, props.arch(p0, p1, 7.0, 3.4, 2.6, seed + 5, seg=22, sides=10, colors=("ivory", "rock_light")))
    merge_into(spires, gold)
    make_object("SYL_crown_spires", spires, mats["painted"], col_main, smooth_angle=math.radians(60))
    cry = bmesh.new()
    for i, (tip, rad, height, _) in enumerate(tips):
        merge_into(cry, props.crystal_cluster((tip.x, tip.y, tip.z - 1.5), 2.2 + rad * 0.32, seed + 70 + i, n=4))
    make_object("SYL_crown_crystals", cry, mats["crystal"], col_main, smooth_angle=math.radians(1))

    # village
    vc = (-16.0, -22.0)
    zone = lambda x, y: math.hypot(x - vc[0], y - vc[1]) < 44 and backness(x, y) < 0.3 and polyline_dist(x, y, river) > 11
    pads = ring_pads(T, rng, vc, [(25, 6), (40, 8), (55, 6)], zone)
    village(T, ctx, vc, pads)
    for i, (x, y, z) in enumerate(pads):
        empty(f"BUILD_{i + 1:02d}", (x, y, z + 0.25), col_anchor, size=5.0, kind="CIRCLE", radius=5.6)
    avoid = lambda x, y: math.hypot(x - vc[0], y - vc[1]) < 16 or polyline_dist(x, y, river) < 6
    n_tr = trees(T, ctx, rng, 14, 11.0, lambda x, y: (not zone(x, y)) and not avoid(x, y) and math.hypot(x, y) > 20, seed)
    n_cl = flora(T, ctx, rng, 26, 300, avoid, seed)
    spots = []
    for ang in (back - 0.5, back + 0.4, back + 1.25, back - 1.35, back + 2.05, back - 2.15):
        rr = R_fn(ang) * 0.74
        x, y = rr * math.cos(ang), rr * math.sin(ang)
        spots.append((x, y, top_fn(x, y), 2.4, (math.cos(ang) * 0.4, math.sin(ang) * 0.4)))
    crystals(ctx, spots, seed, rng)

    # petite tour (repère du relief, cf. direction artistique)
    best = None
    for _ in range(400):
        tx, ty = -34 + rng.uniform(-16, 16), 4 + rng.uniform(-16, 16)
        if not T.inside(tx, ty, 0.8) or polyline_dist(tx, ty, river) < 14 or math.hypot(tx - vc[0], ty - vc[1]) < 30:
            continue
        sl = T.slope(tx, ty, 3.0)
        if best is None or sl < best[0]:
            best = (sl, tx, ty)
    tb = props.tower((best[1], best[2], top_fn(best[1], best[2])), 30.0, 2.7, seed)
    make_object("SYL_tower", tb, mats["painted"], col_main, smooth_angle=math.radians(60))
    empty("ANCHOR_tower", (best[1], best[2], top_fn(best[1], best[2])), col_anchor, size=3.0, kind="PLAIN_AXES")

    # cristaux sous l'île : lueur turquoise dans la partie basse
    under = []
    for k in range(7):
        ang = TAU * (k + rng.uniform(-0.3, 0.3)) / 7
        prof = T.profile_at(ang)
        r_, z_, tag = prof[T.NT + T.NC + int(T.NU * rng.uniform(0.28, 0.5))]
        under.append((r_ * 0.9 * math.cos(ang), r_ * 0.9 * math.sin(ang), z_ - 0.5, 2.8, (math.cos(ang) * 0.5, math.sin(ang) * 0.5)))
    crystals(ctx, under, seed + 5, rng, flip=True, name="SYL_under_crystals")

    # ruines ivoire, bord avant-gauche
    ruin = bmesh.new()
    ra = math.radians(200)
    rx, ry = R_fn(ra) * 0.76 * math.cos(ra), R_fn(ra) * 0.76 * math.sin(ra)
    for i in range(5):
        px, py = rx + (i - 2) * 4.4, ry + rng.uniform(-1.6, 1.6)
        merge_into(ruin, props.broken_column((px, py, top_fn(px, py)), rng.uniform(4, 12), 1.3, seed + i))
    merge_into(ruin, props.arch((rx - 9.5, ry + 6, top_fn(rx - 9.5, ry + 6) - 0.3),
                                (rx + 9.5, ry + 6, top_fn(rx + 9.5, ry + 6) - 0.3), 10.0, 1.5, 1.2, seed + 9))
    make_object("SYL_ruins", ruin, mats["painted"], col_main, smooth_angle=math.radians(60))

    # eau : source, rivière, cascade au bord avant-droit
    water_disc(ctx, "SYL_spring", spring[0], spring[1], 8.5, top_fn(*spring) + 0.5)
    rv = stream(T, ctx, "SYL_river", [river[0]] + river[4::6][:-1] + [river[-1]], 4.2, 6.5)
    end = rv[-1]
    th_end = th_of(*end)
    wr = R_fn(th_end) * 0.96
    ex, ey = wr * math.cos(th_end), wr * math.sin(th_end)
    waterfall(ctx, "waterfall_crown", (ex, ey, top_fn(ex, ey) + 0.5), (math.cos(th_end), math.sin(th_end)),
              90.0, 7.0, seed=seed)
    empty("ANCHOR_waterfall_spring", (spring[0], spring[1], top_fn(*spring) + 0.5), col_anchor, size=3.0,
          kind="SPHERE", note="source de la rivière")
    return {"terrain": T, "zone": zone, "village_center": vc, "ctx": ctx, "col": ctx["col"],
            "name": "island_a_crown",
            "stats": {"trees": n_tr, "flower_clumps": n_cl, "pads": len(pads), "spires": n_sp}}


# ============================================================ B : ARBRE-MONDE
def build_b(seed=23):
    ctx = setup(seed)
    mats, col_main, col_anchor, rng = ctx["mats"], ctx["col_main"], ctx["col_anchor"], ctx["rng"]
    tp = (-24.0, 24.0)
    river = resample(catmull([(-14, 14), (-6, 0), (-4, -20), (-12, -38), (-24, -56), (-27, -62)], 8), 2.4)

    def R_fn(th):
        return 78 * (1 + 0.07 * fbm(math.cos(th) * 1.1, math.sin(th) * 1.1, 0.9, seed, 3) + 0.06 * math.cos(2 * th + 1.1))

    def top_fn(x, y):
        r, th = math.hypot(x, y), th_of(x, y)
        rho = r / R_fn(th)
        d = math.hypot(x - tp[0], y - tp[1])
        hills = 1.5 * fbm(x * 0.028, y * 0.028, 0.0, seed + 1, 3) * smooth(0.2, 0.85, rho)
        mound = 5.0 * math.exp(-(d / 17.0) ** 2)
        h = hills + mound + river_carve(x, y, river, 1.0, 5.5)
        h -= 1.2 * (1 - smooth(0, 7.5, math.hypot(x + 14, y - 14)))
        return h

    def cliff_fn(th):
        return 17 + 6 * fbm(math.cos(th) * 1.4, math.sin(th) * 1.4, 1.7, seed + 3, 3)

    T = Terrain("SYL_island_terrain", col_main, mats["painted"], R_fn, top_fn, cliff_fn, apex_z=-60,
                seed=seed, NA=112, NT=32, NC=34, NU=28, color_fn=default_color, under_amp=0.7, bands=6)
    T.build()
    tz = top_fn(*tp)

    # --- l'arbre ancestral
    def sway(t):
        return (math.sin(t * 3.1 + 0.6) * 4.0 * t, math.cos(t * 2.3) * 3.0 * t)

    H = 66.0
    n = 30
    path = [(tp[0] + sway(i / (n - 1))[0], tp[1] + sway(i / (n - 1))[1], tz - 3 + H * i / (n - 1)) for i in range(n)]
    rad = [10.5 * (1 - 0.62 * (i / (n - 1)) ** 0.7) for i in range(n)]
    sides = 20
    trunk = tube(path, rad, sides=sides, caps=(False, False),
                 rad_fn=lambda i, a: 1 + 0.55 * (1 - i / 7.0) ** 2 * (0.4 + 0.6 * abs(math.cos(2.5 * a + 0.4))) * (i < 7)
                 + 0.07 * math.sin(7 * a) + 0.08 * n3(a * 1.3, i * 0.25, 0, seed))

    def trunk_col(i, k):
        t = i / (n - 1)
        a = TAU * k / sides
        c = mix(C("bark"), C("bark_light"), 0.35 + 0.5 * (0.5 + 0.5 * math.sin(7 * a)) * (1 - 0.4 * t))
        vein = smooth(0.80, 0.93, ridge_v(a, t))
        c = mix(c, C("turq"), vein * 0.9)
        c = mix(c, C("moss"), (1 - smooth(0.0, 0.3, t)) * 0.7 * (0.5 + 0.5 * n3(a, t * 4, 0, seed)))
        return c

    def ridge_v(a, t):
        return 1.0 - abs(n3(a * 1.6, t * 2.2, 3.0, seed + 8))

    paint_rings(trunk, n, sides, trunk_col, cap_color=C("bark"))
    gold = bmesh.new()
    for t_ in (0.28, 0.46):
        i = int(t_ * (n - 1))
        gold_c = path[i]
        merge_into(gold, props.band(gold_c, rad[i] * 1.02, 0.5, sides=5, seg=26))
    make_object("SYL_worldtree_gold", gold, mats["gold"], col_main)

    # branches et canopée
    canopy = bmesh.new()
    tips = []
    for j in range(8):
        a = TAU * j / 8 + rng.uniform(-0.2, 0.2)
        ti = rng.uniform(0.50, 0.78)
        k = int(ti * (n - 1))
        sx, sy, sz = path[k]
        L = rng.uniform(16, 26)
        pth = []
        for m in range(9):
            q = m / 8
            pth.append((sx + math.cos(a) * L * q, sy + math.sin(a) * L * q, sz + 2 + 11 * q ** 1.4 * rng.uniform(0.8, 1.2) + 4 * q))
        br = tube(pth, [3.0 * (1 - 0.8 * m / 8) + 0.5 for m in range(9)], sides=7, caps=(False, True))
        paint_rings(br, 9, 7, lambda i, k_: mix(C("bark"), C("bark_light"), 0.3 + 0.4 * i / 8), cap_color=C("bark"))
        merge_into(trunk, br)
        tips.append(pth[-1])
    top = path[-1]
    centers = []
    for j in range(10):
        a = TAU * j / 10 + rng.uniform(-0.3, 0.3)
        d = rng.uniform(14, 34) if j else 0
        centers.append((top[0] + math.cos(a) * d, top[1] + math.sin(a) * d, top[2] + rng.uniform(-6, 9),
                        rng.uniform(21, 31)))
    for tpx in tips:
        centers.append((tpx[0], tpx[1], tpx[2] + 4, rng.uniform(13, 19)))
    for i, (cx, cy, cz, rr) in enumerate(centers):
        merge_into(canopy, props.leaf_blob((cx, cy, cz), (rr, rr, rr * 0.55), seed + i * 5, subdiv=3 if i < 6 else 2, bloom=0.8, amp=0.3))
    # lianes pendantes
    for j in range(12):
        cx, cy, cz, rr = centers[rng.randrange(len(centers))]
        a, d = rng.uniform(0, TAU), rr * rng.uniform(0.3, 0.8)
        x0, y0, z0 = cx + math.cos(a) * d, cy + math.sin(a) * d, cz - rr * 0.35
        Lh = rng.uniform(12, 26)
        pth = [(x0 + 0.6 * math.sin(m * 0.7 + j), y0 + 0.6 * math.cos(m * 0.6), z0 - Lh * m / 7) for m in range(8)]
        vn = tube(pth, [0.45 * (1 - m / 9) for m in range(8)], sides=4, caps=(False, True))
        paint_rings(vn, 8, 4, lambda i, k_: mix(C("deep"), C("green"), i / 7), cap_color=C("green"))
        merge_into(canopy, vn)
    make_object("SYL_worldtree_trunk", trunk, mats["painted"], col_main, smooth_angle=math.radians(70))
    make_object("SYL_worldtree_canopy", canopy, mats["painted"], col_main, smooth_angle=math.radians(80))
    # fruits cristallins suspendus
    fr = bmesh.new()
    for j in range(14):
        cx, cy, cz, rr = centers[rng.randrange(len(centers))]
        a, d = rng.uniform(0, TAU), rr * rng.uniform(0.2, 0.85)
        merge_into(fr, props.crystal_cluster((cx + math.cos(a) * d, cy + math.sin(a) * d, cz - rr * 0.45), 1.3, seed + 500 + j,
                                             n=2, flip=True))
    make_object("SYL_worldtree_fruit", fr, mats["crystal"], col_main, smooth_angle=math.radians(1))

    # --- racines qui portent l'île
    roots = bmesh.new()
    n_roots = 10
    vphi = math.atan2(-14.0 - tp[1], 22.0 - tp[0]) % TAU
    for j in range(n_roots):
        phi = TAU * j / n_roots + rng.uniform(-0.15, 0.15)
        ground = abs(ang_diff(phi, vphi)) > 0.7
        Rr = R_fn(phi)
        rim = (Rr * math.cos(phi), Rr * math.sin(phi))
        pts, rr_ = [], []
        g = 15 if ground else 0
        for m in range(g):
            q = m / (g - 1)
            x = lerp(tp[0], rim[0], q) + 4.0 * math.sin(q * 6 + j) * (1 - q)
            y = lerp(tp[1], rim[1], q) + 4.0 * math.cos(q * 5 + j) * (1 - q)
            pts.append((x, y, top_fn(x, y) + 0.6 + 4.2 * math.sin(q * math.pi * 3) * (1 - q * 0.4)))
            rr_.append(lerp(3.4, 1.7, q))
        if not ground:
            pts.append((rim[0] * 0.97, rim[1] * 0.97, top_fn(rim[0] * 0.97, rim[1] * 0.97) + 0.5))
            rr_.append(2.6)
        prof = T.profile_at(phi)
        c_, s_ = math.cos(phi), math.sin(phi)
        step_c = prof[T.NT:T.NT + T.NC]
        for (r_, z_, tag) in step_c[1::2]:
            pts.append(((r_ + 1.3) * c_, (r_ + 1.3) * s_, z_))
            rr_.append(lerp(2.6, 1.8, tag[1]))
        under = prof[T.NT + T.NC:]
        for idx, (r_, z_, tag) in enumerate(under[::3]):
            pts.append(((r_ + 0.9) * c_, (r_ + 0.9) * s_, z_ - 0.9))
            rr_.append(lerp(1.8, 1.0, tag[1]))
        ex, ey, ez = pts[-1]
        L = rng.uniform(22, 46)
        for m in range(1, 5):
            q = m / 4
            pts.append((ex * (1 - 0.7 * q) + 1.5 * math.sin(m + j), ey * (1 - 0.7 * q), ez - L * q))
            rr_.append(lerp(0.7, 0.12, q))
        rb = tube(pts, rr_, sides=6, caps=(False, True),
                  rad_fn=lambda i, a, j=j: 1 + 0.18 * math.sin(3 * a + i * 0.3 + j) + 0.12 * n3(a, i * 0.2, j, seed))
        m_ = len(pts)
        paint_rings(rb, m_, 6, lambda i, k_, m_=m_: mix(mix(C("bark"), C("moss"), 0.45 * (1 - i / m_)), C("bark_light"),
                                                          0.25 + 0.4 * ((k_ % 3) / 2)), cap_color=C("bark"))
        merge_into(roots, rb)
    make_object("SYL_worldtree_roots", roots, mats["painted"], col_main, smooth_angle=math.radians(75))

    # --- village (face à la caméra de jeu)
    vc = (22.0, -14.0)
    tree_dist = lambda x, y: math.hypot(x - tp[0], y - tp[1])
    zone = lambda x, y: math.hypot(x - vc[0], y - vc[1]) < 46 and tree_dist(x, y) > 30 and polyline_dist(x, y, river) > 10
    pads = ring_pads(T, rng, vc, [(25, 6), (40, 8), (54, 5)], zone)
    village(T, ctx, vc, pads)
    for i, (x, y, z) in enumerate(pads):
        empty(f"BUILD_{i + 1:02d}", (x, y, z + 0.25), col_anchor, size=5.0, kind="CIRCLE", radius=5.6)
    avoid = lambda x, y: math.hypot(x - vc[0], y - vc[1]) < 16 or polyline_dist(x, y, river) < 6 or tree_dist(x, y) < 15
    n_tr = trees(T, ctx, rng, 9, 11.0, lambda x, y: (not zone(x, y)) and not avoid(x, y), seed, bloom=0.4)
    n_cl = flora(T, ctx, rng, 24, 280, avoid, seed)
    spots = []
    for ang in (math.radians(20), math.radians(200), math.radians(260), math.radians(330), math.radians(95)):
        rr = R_fn(ang) * 0.8
        x, y = rr * math.cos(ang), rr * math.sin(ang)
        spots.append((x, y, top_fn(x, y), 2.3, (math.cos(ang) * 0.4, math.sin(ang) * 0.4)))
    crystals(ctx, spots, seed, rng)
    # source au pied de l'arbre, rivière, cascade
    sp = (-14.0, 14.0)
    water_disc(ctx, "SYL_spring", sp[0], sp[1], 7.5, top_fn(*sp) + 0.5)
    rv = stream(T, ctx, "SYL_river", [river[0]] + river[4::6][:-1] + [river[-1]], 3.8, 6.0)
    th_end = th_of(*rv[-1])
    wr = R_fn(th_end) * 0.96
    ex, ey = wr * math.cos(th_end), wr * math.sin(th_end)
    waterfall(ctx, "waterfall_roots", (ex, ey, top_fn(ex, ey) + 0.5), (math.cos(th_end), math.sin(th_end)), 70.0, 6.0, seed)
    empty("ANCHOR_waterfall_spring", (sp[0], sp[1], top_fn(*sp) + 0.5), col_anchor, size=3.0, kind="SPHERE")
    # ruine ivoire contre les racines
    ruin = bmesh.new()
    ra = math.radians(40)
    rx, ry = R_fn(ra) * 0.62 * math.cos(ra), R_fn(ra) * 0.62 * math.sin(ra)
    merge_into(ruin, props.arch((rx - 8, ry, top_fn(rx - 8, ry) - 0.3), (rx + 8, ry, top_fn(rx + 8, ry) - 0.3), 9.5, 1.5, 1.2, seed + 2))
    for i in range(3):
        px = rx + (i - 1) * 5.0 + 12
        merge_into(ruin, props.broken_column((px, ry + 3, top_fn(px, ry + 3)), rng.uniform(4, 9), 1.2, seed + i))
    make_object("SYL_ruins", ruin, mats["painted"], col_main, smooth_angle=math.radians(60))
    return {"terrain": T, "zone": zone, "village_center": vc, "ctx": ctx, "col": ctx["col"],
            "name": "island_b_worldtree",
            "stats": {"trees": n_tr, "flower_clumps": n_cl, "pads": len(pads), "roots": n_roots}}


# ============================================================ C : CASCADES
def build_c(seed=37):
    ctx = setup(seed)
    mats, col_main, col_anchor, rng = ctx["mats"], ctx["col_main"], ctx["col_anchor"], ctx["rng"]
    d = (-0.62, 0.78)
    pp = (0.78, 0.62)

    def P(s, l):
        return (d[0] * s + pp[0] * l, d[1] * s + pp[1] * l)

    def S(x, y):
        return x * d[0] + y * d[1]

    def Lc(x, y):
        return x * pp[0] + y * pp[1]

    def R_fn(th):
        return 74 * (1 + 0.17 * math.cos(2 * th - 0.5) + 0.06 * fbm(math.cos(th), math.sin(th), 0.4, seed, 3))

    basins = [  # (nom, s, l, rayon, niveau)
        ("top", 50, 8, 11.0, 22.0), ("mid", 16, 15, 13.0, 11.0), ("lagoon", -30, 36, 15.0, 0.0), ("mid2", 14, -36, 10.0, 11.0)]

    def level(x, y):
        s = S(x, y) + 7 * fbm(x * 0.02, y * 0.02, 5.0, seed + 4, 2)
        return 11.0 * smooth(-8, -2.5, s) + 11.0 * smooth(30, 35.5, s)

    def top_fn(x, y):
        r, th = math.hypot(x, y), th_of(x, y)
        rho = r / R_fn(th)
        h = level(x, y) + 0.9 * fbm(x * 0.035, y * 0.035, 0.0, seed + 1, 3) * smooth(0.2, 0.9, rho)
        for (_, s, l, rad, lev) in basins:
            bx, by = P(s, l)
            h -= 2.2 * (1 - smooth(0.45 * rad, 1.15 * rad, math.hypot(x - bx, y - by)))
        return h

    def cliff_fn(th):
        return 20 + 7 * fbm(math.cos(th) * 1.4, math.sin(th) * 1.4, 1.7, seed + 3, 3)

    T = Terrain("SYL_island_terrain", col_main, mats["painted"], R_fn, top_fn, cliff_fn, apex_z=-66,
                seed=seed, NA=112, NT=40, NC=32, NU=26, color_fn=default_color, under_amp=0.8, bands=7)
    T.build()

    vc = P(-34, -10)
    low_zone = lambda x, y: S(x, y) < -16 and Lc(x, y) < 16
    mid_zone = lambda x, y: 4 < S(x, y) < 27 and Lc(x, y) < -2
    zone = lambda x, y: low_zone(x, y) or mid_zone(x, y)
    pads = ring_pads(T, rng, vc, [(24, 6), (40, 8)], low_zone)
    mid_c = P(14, -18)
    pads += ring_pads(T, rng, mid_c, [(16, 3)], mid_zone)
    village(T, ctx, vc, [p for p in pads if low_zone(p[0], p[1])])
    for i, (x, y, z) in enumerate(pads):
        empty(f"BUILD_{i + 1:02d}", (x, y, z + 0.25), col_anchor, size=5.0, kind="CIRCLE", radius=5.6)

    # bassins, ruisseaux et cascades
    for (nm, s, l, rad, lev) in basins:
        bx, by = P(s, l)
        water_disc(ctx, f"SYL_pool_{nm}", bx, by, rad * 0.92, lev - 0.55)
    def run(name, pts, w0, w1):
        stream(T, ctx, name, pts, w0, w1, off=1.0)
    # chute top -> mid (sur la face de terrasse), mid -> bas, puis ruisseau vers le lagon
    run("SYL_fall_top", [P(46, 8), P(36, 9), P(29, 10), P(24, 11)], 4.5, 6.0)
    run("SYL_fall_mid", [P(14, 15), P(5, 17), P(-3, 18), P(-12, 20)], 5.0, 6.5)
    run("SYL_stream_low", [P(-12, 20), P(-18, 26), P(-24, 33)], 5.0, 6.0)
    # chutes dans les nuages : lagon (avant-droit) et terrasse intermédiaire (gauche)
    for (nm, s, l, rad, lev, drop) in (("cascade_lagoon", -30, 36, 15.0, 0.0, 70.0), ("cascade_terrace", 14, -36, 10.0, 11.0, 70.0)):
        bx, by = P(s, l)
        th = th_of(bx, by)
        wr = R_fn(th) * 0.95
        ex, ey = wr * math.cos(th), wr * math.sin(th)
        sp = stream(T, ctx, f"SYL_{nm}_stream", [(bx, by), (bx + (ex - bx) * 0.55, by + (ey - by) * 0.55), (ex, ey)], rad * 0.45, 8.0, off=0.8)
        waterfall(ctx, nm, (ex, ey, top_fn(ex, ey) + 0.8), (math.cos(th), math.sin(th)), drop, 8.0, seed)
    for nm, (s, l) in (("top_to_mid", (30, 10)), ("mid_to_low", (-3, 18))):
        x, y = P(s, l)
        empty(f"ANCHOR_waterfall_{nm}", (x, y, top_fn(x, y) + 1.0), col_anchor, size=3.0, kind="SINGLE_ARROW",
              flow_dir=[-d[0], -d[1], -0.5], width=6.0, drop=11.0)

    avoid = lambda x, y: math.hypot(x - vc[0], y - vc[1]) < 16 or any(
        math.hypot(x - P(s, l)[0], y - P(s, l)[1]) < rad + 2 for (_, s, l, rad, _) in basins)
    n_tr = trees(T, ctx, rng, 12, 11.0, lambda x, y: (not low_zone(x, y)) and not avoid(x, y), seed, bloom=0.4)
    n_cl = flora(T, ctx, rng, 26, 260, avoid, seed)
    spots = []
    for (nm, s, l, rad, lev) in basins:
        for k in range(2):
            a = rng.uniform(0, TAU)
            bx, by = P(s, l)
            x, y = bx + math.cos(a) * rad * 1.15, by + math.sin(a) * rad * 1.15
            if T.inside(x, y, 0.9):
                spots.append((x, y, top_fn(x, y), 2.3, (math.cos(a) * 0.3, math.sin(a) * 0.3)))
    crystals(ctx, spots, seed, rng)
    # grandes fleurs autour des bassins
    gf = bmesh.new()
    for (nm, s, l, rad, lev) in basins[:3]:
        bx, by = P(s, l)
        for k in range(3):
            a = rng.uniform(0, TAU)
            x, y = bx + math.cos(a) * rad * 1.35, by + math.sin(a) * rad * 1.35
            if T.inside(x, y, 0.9):
                merge_into(gf, giant_flower((x, y, top_fn(x, y)), rng.uniform(7, 11), seed + k))
    make_object("SYL_giant_flowers", gf, mats["painted"], col_main, smooth_angle=math.radians(60))
    # ruine sur la terrasse intermédiaire
    ruin = bmesh.new()
    rx, ry = P(20, -22)
    merge_into(ruin, props.arch((rx - 8, ry - 6, top_fn(rx - 8, ry - 6) - 0.3), (rx + 4, ry + 8, top_fn(rx + 4, ry + 8) - 0.3), 9.5, 1.5, 1.2, seed + 2))
    for i in range(3):
        px, py = rx + 8 + i * 4, ry - 4 + i
        merge_into(ruin, props.broken_column((px, py, top_fn(px, py)), rng.uniform(4, 9), 1.2, seed + i))
    make_object("SYL_ruins", ruin, mats["painted"], col_main, smooth_angle=math.radians(60))
    return {"terrain": T, "zone": zone, "village_center": vc, "ctx": ctx, "col": ctx["col"],
            "name": "island_c_cascades",
            "stats": {"trees": n_tr, "flower_clumps": n_cl, "pads": len(pads), "terraces": 3, "pools": len(basins)}}


def giant_flower(pos, h, seed):
    x, y, z = pos
    r = random.Random(seed)
    path = [(x + 0.8 * math.sin(i * 0.8 + seed), y + 0.8 * math.cos(i * 0.6), z - 0.3 + h * i / 5) for i in range(6)]
    bm = tube(path, [0.55, 0.45, 0.4, 0.38, 0.36, 0.4], sides=5, caps=(False, False))
    paint_rings(bm, 6, 5, lambda i, k: mix(C("deep"), C("green"), i / 5))
    top = Vector(path[-1])
    lay = col_layer(bm)
    n = 8
    ctr = bm.verts.new(top + Vector((0, 0, 0.9)))
    for k in range(n):
        a0, a1 = TAU * k / n, TAU * (k + 1) / n
        am = (a0 + a1) / 2
        L = h * 0.33
        tipv = bm.verts.new(top + Vector((math.cos(am) * L, math.sin(am) * L, 0.9 + L * 0.35)))
        b0 = bm.verts.new(top + Vector((math.cos(a0) * L * 0.4, math.sin(a0) * L * 0.4, 0.2)))
        b1 = bm.verts.new(top + Vector((math.cos(a1) * L * 0.4, math.sin(a1) * L * 0.4, 0.2)))
        f = bm.faces.new((b0, tipv, b1))
        for l in f.loops:
            l[lay] = (*(mix(C("violet"), C("ivory"), 0.55) if l.vert is tipv else C("violet")), 1.0)
        f2 = bm.faces.new((ctr, b1, b0))
        for l in f2.loops:
            l[lay] = (*C("gold"), 1.0)
    return bm

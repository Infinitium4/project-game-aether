"""Constructeur d'île flottante : plateau + falaise stratifiée + partie inférieure.

Le maillage est une grille polaire fermée (centre -> bord -> falaise -> pointe basse) :
la densité suit la courbure (anneaux serrés sur la falaise), pas une grille régulière.
"""
import math

import bmesh
from mathutils import Vector

from .common import (C, clamp, fbm, lerp, merge_into, mix, mix_multi, n3, ridge, smooth,
                     make_object, paint)


class Terrain:
    def __init__(self, name, col, mat, R_fn, top_fn, cliff_fn, apex_z, seed=1,
                 NA=112, NT=34, NC=40, NU=32, bands=8, color_fn=None, under_amp=0.25):
        self.name, self.R_fn, self.top_fn, self.cliff_fn = name, R_fn, top_fn, cliff_fn
        self.apex_z, self.seed = apex_z, seed
        self.NA, self.NT, self.NC, self.NU, self.bands = NA, NT, NC, NU, bands
        self.under_amp = under_amp
        self.color_fn = color_fn
        self.col, self.mat = col, mat
        self.rim_roll = 1.6
        self.profiles = []   # par angle : liste (r, z, tag)
        self.obj = None

    # -------------------------------------------------------- profil radial
    def cliff_r(self, th, t, R):
        """Rayon de la falaise à la profondeur normalisée t (0 = bord)."""
        s = self.seed
        c, sn = math.cos(th), math.sin(th)
        phase = 0.7 * n3(c * 1.3, sn * 1.3, 0.5, s + 5)
        b = t * self.bands + phase
        f = b - math.floor(b)
        ledge = -1.3 * f + 2.3 * smooth(0.78, 1.0, f)
        taper = -0.12 * (t ** 1.25) * R
        lip = 1.4 * (1.0 - smooth(0.0, 0.12, t))
        flute = 5.2 * fbm(c * 5.5, sn * 5.5, t * 2.2, s + 9, 3) * smooth(0.0, 0.3, t)
        col_ = 2.8 * (ridge(c * 4.0, sn * 4.0, t * 1.2, s + 21) - 0.55) * smooth(0.05, 0.4, t)
        return R + taper + ledge + lip + flute + col_, f

    def build(self):
        NA, NT, NC, NU = self.NA, self.NT, self.NC, self.NU
        s = self.seed
        bm = bmesh.new()
        tags = {}
        z_center = self.top_fn(0.0, 0.0)
        center = bm.verts.new((0, 0, z_center))
        tags[center] = ("top", 0.0, 0.0, 0.0, 0.0)
        ring_idx = []
        self.profiles = []
        for a in range(NA):
            th = 2 * math.pi * a / NA
            c, sn = math.cos(th), math.sin(th)
            R = self.R_fn(th)
            H = self.cliff_fn(th)
            pts = []
            # plateau
            for k in range(1, NT + 1):
                rho = (k / NT) ** 0.92
                r = R * rho
                x, y = r * c, r * sn
                z = self.top_fn(x, y) - self.rim_roll * smooth(0.88, 1.0, rho) ** 1.5
                pts.append((r, z, ("top", rho, x, y, th)))
            z0 = pts[-1][1]
            # falaise
            last = (R, z0)
            for j in range(1, NC + 1):
                t = j / NC
                r, f = self.cliff_r(th, t, R)
                z = z0 - H * (t ** 0.95)
                pts.append((r, z, ("cliff", t, f, th, 0.0)))
                last = (r, z)
            rc, zc = last
            # partie inférieure
            for m in range(1, NU + 1):
                u = m / NU
                if m == NU:
                    break
                sp = ridge(c * 3.0, sn * 3.0, 0.7 + u * 0.8, s + 31, 2)
                lobe = clamp((sp - 0.35) / 0.5)
                r = rc * ((1 - u) ** 0.9) * (0.60 + 0.75 * lobe)
                zt = lerp(zc, self.apex_z, u ** 1.15)
                z = zt - self.under_amp * abs(self.apex_z) * 0.55 * (lobe ** 2.2) * (u * (1 - u)) * 4.0
                pts.append((r, z, ("under", u, sp, th, 0.0)))
            self.profiles.append(pts)
            row = []
            for r, z, tag in pts:
                # petit bruit de surface
                nz = 0.35 * fbm(r * c * 0.12, r * sn * 0.12, z * 0.12, s + 41, 3)
                v = bm.verts.new((r * c + nz * c, r * sn + nz * sn, z + 0.5 * nz))
                tags[v] = tag
                row.append(v)
            ring_idx.append(row)
        apex = bm.verts.new((0, 0, self.apex_z))
        tags[apex] = ("under", 1.0, 0.0, 0.0, 0.0)
        L = len(ring_idx[0])
        for a in range(NA):
            a2 = (a + 1) % NA
            bm.faces.new((center, ring_idx[a][0], ring_idx[a2][0]))
            for i in range(L - 1):
                bm.faces.new((ring_idx[a][i], ring_idx[a][i + 1],
                              ring_idx[a2][i + 1], ring_idx[a2][i]))
            bm.faces.new((apex, ring_idx[a2][L - 1], ring_idx[a][L - 1]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        self.tags = tags

        def vc(v):
            return self.color_fn(self, tags[v], v)

        bm.normal_update()
        paint(bm, vc)
        self.obj = make_object(self.name, bm, self.mat, self.col, smooth_angle=math.radians(62))
        return self.obj

    # -------------------------------------------------------- requêtes
    def inside(self, x, y, k=1.0):
        th = math.atan2(y, x) % (2 * math.pi)
        return math.hypot(x, y) < self.R_fn(th) * k

    def slope(self, x, y, d=2.0):
        h = self.top_fn
        gx = (h(x + d, y) - h(x - d, y)) / (2 * d)
        gy = (h(x, y + d) - h(x, y - d)) / (2 * d)
        return math.hypot(gx, gy)

    def profile_at(self, th):
        a = int(round((th % (2 * math.pi)) / (2 * math.pi) * self.NA)) % self.NA
        return self.profiles[a]


def default_color(self, tag, v):
    """Peinture générique : herbe/mousse sur le plateau, roche stratifiée, dessous sombre."""
    kind = tag[0]
    s = self.seed
    n = v.normal
    if kind == "top":
        _, rho, x, y, th = tag
        patch = fbm(x * 0.045, y * 0.045, 0.0, s + 50, 3)
        fine = fbm(x * 0.21, y * 0.21, 1.0, s + 51, 2)
        g = mix(mix(C("green"), C("ivory"), 0.10), C("deep"), clamp(0.12 + 0.34 * patch + 0.08 * fine))
        g = mix(g, mix(C("green"), C("ivory"), 0.35), smooth(0.35, 0.8, fine) * 0.35)
        bloom = smooth(0.50, 0.66, fbm(x * 0.11, y * 0.11, 3.0, s + 52, 3))
        g = mix(g, mix(C("violet"), C("green"), 0.55), bloom * 0.35)
        g = mix(g, C("deep"), smooth(0.86, 0.99, rho) * 0.35)
        rock = mix(C("rock_light"), C("rock_shadow"), clamp(0.5 - 0.5 * patch))
        rock = mix(rock, C("ivory"), 0.3)
        return mix(g, rock, smooth(0.88, 0.62, n.z) if n.z < 0.88 else 0.0)
    if kind == "cliff":
        _, t, f, th, _ = tag
        c, sn = math.cos(th), math.sin(th)
        base = mix_multi([(0.0, mix(C("ivory"), C("rock_light"), 0.45)), (0.35, C("rock_light")),
                          (0.72, C("rock_shadow")), (1.0, C("rock_dark"))], t)
        base = mix(base, C("ivory"), 0.16 * (1 - f))
        base = mix(base, C("rock_dark"), 0.16 * f)
        m = fbm(c * 6.0, sn * 6.0, t * 3.0, s + 60, 3) - 1.1 * t + 0.25
        base = mix(base, C("moss"), smooth(0.05, 0.38, m) * 0.7)
        base = mix(base, C("green"), smooth(0.80, 1.0, f) * 0.22 * (1 - t))
        return base
    _, u, sp, th, _ = tag
    z = v.co.z
    strata = 0.5 + 0.5 * math.sin(z * 0.9 + 3.0 * n3(math.cos(th) * 2, math.sin(th) * 2, z * 0.05, s + 70))
    base = mix_multi([(0.0, mix(C("rock_light"), C("rock_shadow"), 0.3)), (0.55, mix(C("rock_shadow"), C("rock_dark"), 0.5)),
                      (1.0, mix(C("rock_dark"), C("violet"), 0.12))], u)
    base = mix(base, mix(C("ivory"), C("rock_light"), 0.4), 0.22 * strata * (1 - u))
    base = mix(base, C("moss"), smooth(0.0, 0.14, 0.14 - u) * 0.3)
    glow = smooth(0.58, 0.88, sp) * smooth(0.2, 0.9, u)
    return mix(base, C("turq"), glow * 0.75)

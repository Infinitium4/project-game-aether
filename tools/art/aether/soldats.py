"""Troupes de Sylvaris : équipement et gestes ajoutés au villageois (extension de villageois_anims.py).

Usage (Blender 5.3 ou module bpy 5.3) :
    blender -b -P tools/art/aether/villageois_anims.py -- ENTREE.glb SORTIE.glb \
        --extra tools/art/aether/soldats.py --troupe terre|ciel|police

Le script est exécuté dans l'espace de noms de villageois_anims.py (après la définition des clips) :
il réutilise le rig de contrôle, les poses et la cuisson. Il ajoute :
  - des clips propres aux troupes : garde, marcher_arme, guetter, pointer, mettre_feu, recharger ;
  - avant l'export, l'équipement de la troupe (armure, coiffe, arme, bouclier…), en maillages bas
    poly peints en couleurs de sommet, rattachés aux os (ils suivent l'animation sans être skinnés).

Troupes (modèles ORIGINAUX, palette Sylvaris) :
  terre  : Garde d'émeraude, cuirasse d'acier clair, tabard émeraude, casque à crête dorée,
           lance à pennon et écu en amande.
  ciel   : Aéronaute (soldat de mer et d'air), veste de cuir, plastron de bronze, bonnet d'aviateur
           à lunettes turquoise, cape courte, sabre courbe et arbalète dans le dos.
  police : Garde du village, tabard violet floral, gorgerin ivoire, chapeau à large bord et
           insigne-fleur doré, matraque à bouts de bronze, lanterne à la ceinture.

Repère Blender : le personnage regarde vers -Y, haut = +Z. Une arme tenue en main droite est
modélisée « au repos » : poignée dans le creux de la main, lame / pointe vers -Y. Les clips de
troupe tournent la main pour que l'arme soit verticale (port d'arme).
Noms de nœuds lus par le jeu : ARME_* (cachée quand le soldat sert un canon).
"""
import bmesh as _bmesh
import os as _os
import sys as _sys

_sys.path.insert(0, _os.path.dirname(_os.path.dirname(_os.path.abspath(EXTRA_SCRIPT))))
from aether import defenses as _D  # noqa: E402
from aether.common import C as _C, col_layer as _col_layer  # noqa: E402

TROUPE = argv[argv.index("--troupe") + 1] if "--troupe" in argv else "terre"

# --------------------------------------------------------------------------------------------
# Gestes
# --------------------------------------------------------------------------------------------
# Main droite en « port d'arme » : coude plié, poing devant la hanche, arme verticale.
ARM_GRIP = Vector((0.27, -0.16, 1.0))


def armed_hand(P, grip=None, tilt=0.0):
    g = Vector(grip if grip is not None else ARM_GRIP)
    P.arm_ik = 1.0
    # doigts vers l'avant (un peu vers l'extérieur), paume vers l'intérieur : -Z local = haut
    P.hands["R"] = hand_target(g, fingers=(0.12, -1.0, -0.08 + tilt), palm=(-1, 0, 0), side="R")


def clip_garde(n):
    poses = []
    for f in range(n + 1):
        t = (f % n) / n
        P = Pose()
        idle_pose(P, t, breathe=0.8)
        P.rots.pop("upper_arm.R", None)
        P.rots.pop("forearm.R", None)
        b = math.sin(TAU * t * 2)
        armed_hand(P, ARM_GRIP + Vector((0, 0, 0.006 * b)))
        P.r("chest", x=-2)  # poitrine bombée, tenue droite
        P.r("upper_arm.L", y=-4)
        poses.append(P)
    return poses


def walk_armed(P, p):
    walk_upper(P, p, amp=24, lean=3)
    a = math.cos(TAU * (p - 0.06))
    armed_hand(P, ARM_GRIP + Vector((0.0, 0.015 * a, 0.012 * math.cos(2 * TAU * p))) + Vector((0, 0, P.pel.z)))


def clip_marcher_arme(n):
    return make_walk(n, 1.1, walk_armed)


def clip_guetter(n):
    """Reconnaissance : main gauche en visière, il balaie l'horizon du regard, arme au pied."""
    poses = []
    for f in range(n + 1):
        t = (f % n) / n
        P = Pose()
        idle_pose(P, t, breathe=0.6)
        P.rots.pop("upper_arm.R", None)
        P.rots.pop("forearm.R", None)
        P.rots.pop("upper_arm.L", None)
        P.rots.pop("forearm.L", None)
        P.rots.pop("head", None)
        up = seg(t, 0.05, 0.18) * (1 - seg(t, 0.82, 0.95))
        look = math.sin(TAU * t) * up
        P.r("head", x=-4 * up, z=32 * look)
        P.r("chest", z=10 * look, x=-3 * up)
        P.r("spine", z=5 * look)
        armed_hand(P)
        brow = Vector((-0.06, -0.22, 1.74))
        hang = HANG["L"].translation
        g = Vector(hang).lerp(brow, up)
        P.hands["L"] = hand_target(g, fingers=(0.75, -0.3, 0.2 * up - 0.9 * (1 - up)), palm=(0, 0.3 * up, -1 * up + 0.01) if up > 0.05 else (1, 0, 0), side="L")
        poses.append(P)
    return poses


# Servants du canon : debout sur la plateforme derrière la culasse, mains sur les poignées.
BREECH = Vector((0.0, -0.5, 1.12))


def gun_stance(P, k=0.0, lean=8):
    stance(P, width=0.16, out=10, front=0.1)
    P.pel = Vector((0, -0.02 - 0.05 * k, -0.06 - 0.04 * k))
    P.pel_rot = [lean * 0.5 + 6 * k, 0, 0]
    P.r("spine", x=lean * 0.6 + 6 * k)
    P.r("chest", x=lean * 0.4 + 4 * k)
    P.r("head", x=-lean * 0.8)


def two_hands(P, c, spread=0.2):
    P.arm_ik = 1.0
    P.hands["R"] = hand_target(c + Vector((spread, 0, 0)), fingers=(0.15, -0.6, -0.78), palm=(-0.6, 0, -0.4), side="R")
    P.hands["L"] = hand_target(c + Vector((-spread, 0, 0)), fingers=(-0.15, -0.6, -0.78), palm=(0.6, 0, -0.4), side="L")


def clip_pointer(n):
    """Au canon, mains sur les poignées : petits ajustements de visée, regard sur la cible."""
    poses = []
    for f in range(n + 1):
        t = (f % n) / n
        P = Pose()
        gun_stance(P)
        s = math.sin(TAU * t)
        P.pel.x += 0.02 * s
        P.r("chest", z=5 * s)
        P.r("head", z=-4 * s, x=-2 * math.sin(2 * TAU * t))
        two_hands(P, BREECH + Vector((0.03 * s, 0.01 * math.sin(2 * TAU * t), 0.015 * math.sin(2 * TAU * t))))
        poses.append(P)
    return poses


def clip_mettre_feu(n):
    """Mise à feu : il tire le cordon d'un coup sec de la main droite et se protège du souffle."""
    poses = []
    for f in range(n + 1):
        t = f / n
        P = Pose()
        yank = seg(t, 0.05, 0.22) * (1 - seg(t, 0.6, 1.0))
        flinch = seg(t, 0.18, 0.3) * (1 - seg(t, 0.55, 0.95))
        gun_stance(P, k=-0.6 * flinch, lean=8 - 10 * flinch)
        P.r("head", x=6 * flinch, z=-18 * flinch)
        P.r("chest", z=-10 * yank)
        P.arm_ik = 1.0
        rest_r = BREECH + Vector((0.2, 0, 0))
        pulled = Vector((0.4, 0.05, 1.18))
        P.hands["R"] = hand_target(rest_r.lerp(pulled, yank), fingers=(0.2, -0.6 + 0.9 * yank, -0.78 + 0.6 * yank), palm=(-0.6, 0, -0.4), side="R")
        P.hands["L"] = hand_target(BREECH + Vector((-0.2, 0.05 * flinch, 0.12 * flinch)), fingers=(-0.15, -0.6, -0.78), palm=(0.6, 0, -0.4), side="L")
        poses.append(P)
    return poses


def clip_recharger(n):
    """Rechargement : il prend un boulet au pied du canon, le glisse dans la culasse, le refoule."""
    poses = []
    for f in range(n + 1):
        t = f / n
        P = Pose()
        down = seg(t, 0.05, 0.3) * (1 - seg(t, 0.38, 0.6))
        gun_stance(P, k=0.0, lean=8)
        P.pel += Vector((0, 0.1 * down, -0.32 * down))
        P.pel_rot[0] += 22 * down
        P.r("spine", x=16 * down)
        P.r("chest", x=10 * down)
        P.r("head", x=-12 * down)
        ground = Vector((0.0, -0.42, 0.42))
        c = BREECH.lerp(ground, down)
        push = seg(t, 0.62, 0.72) * (1 - seg(t, 0.74, 0.84)) + seg(t, 0.84, 0.9) * (1 - seg(t, 0.92, 1.0))
        c = c + Vector((0, -0.16 * push, 0.02 * push))
        two_hands(P, c, spread=0.14 + 0.06 * (1 - down))
        poses.append(P)
    return poses


CLIPS.update({
    "garde": (clip_garde, 120, True, None),
    "marcher_arme": (clip_marcher_arme, 30, True, 1.1),
    "guetter": (clip_guetter, 150, True, None),
    "pointer": (clip_pointer, 90, True, None),
    "mettre_feu": (clip_mettre_feu, 24, False, None),
    "recharger": (clip_recharger, 66, False, None),
})

# --------------------------------------------------------------------------------------------
# Équipement
# --------------------------------------------------------------------------------------------
STEEL = "#C9D0D8"
STEEL_DARK = "#7D8794"
LEATHER = "#7A4E30"
LEATHER_DARK = "#4E3020"
SKY = "#2F8FB8"
VIOLET = "#8E5FB0"
VIOLET_DARK = "#5E3C7E"
IVORY = "#EDE1BF"


def _ell(center, rx, ry, z0, z1, sides, col, top=1.0, rot=None, jitter=0.0, open_top=False):
    """Tronc de cône elliptique vertical (cuirasse, jupe, coiffe)."""
    bm = _D.prism((0, 0, 0), 1.0, z1 - z0, sides, col, radius2=top, jitter=jitter, rot=rot if rot is not None else math.pi / sides)
    _bmesh.ops.scale(bm, vec=(rx, ry, 1.0), verts=bm.verts)
    _bmesh.ops.translate(bm, vec=Vector((center[0], center[1], (z0 + z1) / 2)), verts=bm.verts)
    if open_top:
        tops = [f for f in bm.faces if f.normal.z > 0.9]
        _bmesh.ops.delete(bm, geom=tops, context="FACES")
    return bm


def _dome(center, rx, ry, rz, col, rings=3, sides=10, base=0.0):
    """Calotte (demi-ellipsoïde) posée à la hauteur center.z."""
    bm = _bmesh.new()
    lay = _col_layer(bm)
    c = Vector(center)
    rows = []
    for i in range(rings + 1):
        a = (math.pi / 2) * i / rings
        r, z = math.cos(a), math.sin(a)
        if i == rings:
            rows.append([bm.verts.new(c + Vector((0, 0, rz)))])
        else:
            rows.append([bm.verts.new(c + Vector((rx * r * math.cos(2 * math.pi * k / sides), ry * r * math.sin(2 * math.pi * k / sides), rz * z + base)))
                         for k in range(sides)])
    for i in range(rings):
        a, b = rows[i], rows[i + 1]
        for k in range(sides):
            k2 = (k + 1) % sides
            vs = (a[k], a[k2], b[0]) if len(b) == 1 else (a[k], a[k2], b[k2], b[k])
            bm.faces.new(vs)
    bm.faces.new(list(reversed(rows[0])))
    _bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _D._paint_all(bm, col)


def _quad_plate(pts, th, col):
    """Plaque épaisse à partir d'un contour plan (liste de points)."""
    bm = _bmesh.new()
    n = len(pts)
    ctr = sum((Vector(p) for p in pts), Vector()) / n
    nrm = (Vector(pts[1]) - Vector(pts[0])).cross(Vector(pts[2]) - Vector(pts[0])).normalized()
    top = [bm.verts.new(Vector(p) + nrm * th / 2) for p in pts]
    bot = [bm.verts.new(Vector(p) - nrm * th / 2) for p in pts]
    bm.faces.new(top)
    bm.faces.new(list(reversed(bot)))
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((top[j], top[i], bot[i], bot[j]))
    _bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _D._paint_all(bm, col)


def _rot_about(bm, origin, axis, ang):
    o = Vector(origin)
    M = Matrix.Translation(o) @ Matrix.Rotation(ang, 4, axis) @ Matrix.Translation(-o)
    _bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
    return bm


# Creux de la main droite au repos (os hand.R, 7 cm le long de l'os) : point de prise de l'arme.
GRIP = Vector(GRIP_R)


def spear():
    """Lance : hampe de frêne, fer en feuille d'acier, bague dorée, pennon émeraude. Pointe vers -Y."""
    g = GRIP
    parts = [
        _D.prism(g + Vector((0, -0.12, 0)), 0.022, 2.2, 6, "#8E6648", axis="Y", jitter=0.0),
        _D.prism(g + Vector((0, 0.96, 0)), 0.03, 0.06, 6, _D.BRONZE, axis="Y", jitter=0.0),
        _D.prism(g + Vector((0, -1.2, 0)), 0.035, 0.06, 6, "gold", axis="Y", jitter=0.0),
    ]
    tip = _D.petal(g + Vector((0, -1.22, 0)), (0, -1, 0), 0.32, 0.06, STEEL)
    parts.append(tip)
    flag = _quad_plate([g + Vector((0, -1.16, 0)), g + Vector((0, -0.92, 0)), g + Vector((0, -1.0, 0.26)), g + Vector((0, -1.1, 0.2))], 0.01, _D.EMERALD)
    parts.append(flag)
    return parts


def kite_shield():
    """Écu en amande sur l'avant-bras gauche, face vers l'extérieur (-X) : champ émeraude, bord doré,
    cristal turquoise au centre."""
    c = Vector((-0.475, 0.04, 1.02))
    outline = [(0.0, 0.33), (0.17, 0.24), (0.19, 0.02), (0.1, -0.22), (0.0, -0.33), (-0.1, -0.22), (-0.19, 0.02), (-0.17, 0.24)]
    pts = [c + Vector((0, u, v)) for u, v in outline]
    field = _quad_plate(pts, 0.035, _D.EMERALD)
    rim = _quad_plate([c + Vector((0.004, u * 1.08, v * 1.06)) for u, v in outline], 0.022, "gold")
    boss = _D.crystal((0, 0, 0), 0.12, 0.05)
    _bmesh.ops.transform(boss, matrix=Matrix.Translation(c + Vector((-0.02, 0, 0))) @ Matrix.Rotation(math.pi / 2, 4, "Y"), verts=boss.verts)
    _bmesh.ops.scale(boss, vec=(1, 1, 1), verts=boss.verts)
    parts = [field, rim, boss]
    for bm in parts:
        _rot_about(bm, c, "X", math.radians(8))
    return parts


def sabre():
    """Sabre d'abordage : garde en coquille de bronze, lame courbe vers -Y."""
    g = GRIP
    parts = [
        _D.prism(g, 0.024, 0.16, 6, LEATHER_DARK, axis="Y", jitter=0.0),
        _D.sphere(g + Vector((0, 0.1, 0)), 0.035, _D.BRONZE, subdiv=1),
        _D.prism(g + Vector((0, -0.1, 0)), 0.07, 0.03, 8, _D.BRONZE, axis="Y", jitter=0.0),
    ]
    blade = []
    n = 6
    for i in range(n):
        y0, y1 = -0.12 - 0.13 * i, -0.12 - 0.13 * (i + 1)
        z0, z1 = 0.0 + 0.004 * i * i, 0.004 * (i + 1) * (i + 1)
        w0, w1 = 0.04 - 0.004 * i, 0.04 - 0.004 * (i + 1) if i < n - 1 else 0.004
        blade.append(_quad_plate([g + Vector((0, y0, z0 + w0)), g + Vector((0, y1, z1 + w1)), g + Vector((0, y1, z1 - w1 * 0.4)), g + Vector((0, y0, z0 - w0 * 0.4))], 0.012, STEEL))
    return parts + blade


def baton():
    """Matraque de garde : bois sombre, bouts de bronze, dragonne."""
    g = GRIP
    return [
        _D.prism(g + Vector((0, -0.2, 0)), 0.03, 0.62, 8, "#5A3A28", axis="Y", radius2=0.024, jitter=0.0),
        _D.prism(g + Vector((0, 0.11, 0)), 0.034, 0.05, 8, _D.BRONZE, axis="Y", jitter=0.0),
        _D.prism(g + Vector((0, -0.5, 0)), 0.038, 0.06, 8, _D.BRONZE, axis="Y", jitter=0.0),
        _D.sphere(g + Vector((0, -0.54, 0)), 0.03, "gold", subdiv=1),
    ]


def pauldron(side, col, trim):
    sx = 1 if side == "R" else -1
    c = Vector((sx * 0.235, 0.06, 1.38))
    d = _dome(c, 0.12, 0.13, 0.1, col, rings=2, sides=8)
    t = _ell((c.x, c.y), 0.125, 0.135, c.z - 0.015, c.z + 0.01, 8, trim)
    for bm in (d, t):
        _rot_about(bm, c, "Y", math.radians(-sx * 28))
    return [d, t]


def build_terre():
    torso = [
        _ell((0, 0.045), 0.225, 0.15, 1.1, 1.45, 10, STEEL, top=1.1, jitter=0.03, open_top=True),
        _ell((0, 0.045), 0.232, 0.157, 1.1, 1.14, 10, "gold"),
        _ell((0, 0.045), 0.205, 0.15, 1.44, 1.47, 10, "gold", top=0.7),
        _quad_plate([(0, -0.112, 1.38), (0.07, -0.112, 1.28), (0, -0.112, 1.16), (-0.07, -0.112, 1.28)], 0.02, _D.EMERALD),
        _D.crystal((0, 0, 0), 0.08, 0.03),
    ]
    _bmesh.ops.transform(torso[-1], matrix=Matrix.Translation((0, -0.12, 1.24)) @ Matrix.Rotation(math.pi / 2, 4, "X"), verts=torso[-1].verts)
    hips = [
        _quad_plate([(-0.17, -0.105, 1.12), (0.17, -0.105, 1.12), (0.13, -0.13, 0.86), (-0.13, -0.13, 0.86)], 0.025, _D.EMERALD),
        _quad_plate([(-0.17, -0.11, 0.9), (0.17, -0.11, 0.9), (0.13, -0.135, 0.86), (-0.13, -0.135, 0.86)], 0.03, "gold"),
        _quad_plate([(-0.18, 0.21, 1.12), (0.18, 0.21, 1.12), (0.15, 0.23, 0.84), (-0.15, 0.23, 0.84)], 0.025, _D.EMERALD),
    ]
    helm = [
        _dome((0, 0.075, 1.68), 0.178, 0.19, 0.22, STEEL, rings=3, sides=10),
        _ell((0, 0.075), 0.188, 0.2, 1.665, 1.7, 10, "gold"),
        _quad_plate([(0, -0.06, 1.88), (0, 0.06, 1.96), (0, 0.24, 1.92), (0, 0.27, 1.8)], 0.03, "gold"),
        _D.box((0, -0.115, 1.6), (0.035, 0.02, 0.12), STEEL, jitter=0.0),
        _D.petal((0, 0.2, 1.9), (0, 0.6, 0.3), 0.3, 0.07, _D.EMERALD),
    ]
    return {
        "chest": torso + pauldron("R", STEEL, "gold")[:0],
        "pelvis": hips,
        "head": helm,
        "upper_arm.R": pauldron("R", STEEL, "gold"),
        "upper_arm.L": pauldron("L", STEEL, "gold"),
        "forearm.L": kite_shield(),
        "hand.R": spear(),
    }, {"hand.R": "ARME_lance", "forearm.L": "BOUCLIER"}


def build_ciel():
    torso = [
        _ell((0, 0.045), 0.245, 0.16, 1.08, 1.45, 10, LEATHER, top=1.1, jitter=0.04, open_top=True),
        _ell((0, 0.04), 0.25, 0.165, 1.2, 1.42, 8, _D.BRONZE, top=1.08, open_top=True),
        _ell((0, 0.045), 0.255, 0.17, 1.06, 1.11, 10, "turq"),
        # bandoulière turquoise
        _quad_plate([(0.2, -0.16, 1.44), (0.26, -0.15, 1.38), (-0.2, -0.16, 1.06), (-0.26, -0.15, 1.12)], 0.02, "turq"),
        # cape courte dans le dos
        _quad_plate([(-0.24, 0.2, 1.46), (0.24, 0.2, 1.46), (0.3, 0.27, 0.92), (-0.3, 0.27, 0.92)], 0.02, SKY),
        _quad_plate([(-0.3, 0.272, 0.95), (0.3, 0.272, 0.95), (0.3, 0.275, 0.92), (-0.3, 0.275, 0.92)], 0.024, "gold"),
        # arbalète dans le dos (arc + fût), sous la cape
        _D.box((0, 0.3, 1.2), (0.06, 0.05, 0.5), "#6B4A3A", jitter=0.0, rot_z=0.0),
        _D.prism((0, 0.31, 1.38), 0.025, 0.62, 6, _D.BRONZE, axis="X", jitter=0.0),
    ]
    hat = [
        _dome((0, 0.075, 1.66), 0.165, 0.178, 0.18, LEATHER, rings=3, sides=10),
        _ell((0, 0.075), 0.172, 0.186, 1.64, 1.68, 10, LEATHER_DARK),
        # rabats d'oreilles
        _quad_plate([(0.165, 0.02, 1.68), (0.165, 0.14, 1.68), (0.16, 0.12, 1.55), (0.16, 0.04, 1.55)], 0.02, LEATHER_DARK),
        _quad_plate([(-0.165, 0.02, 1.68), (-0.165, 0.14, 1.68), (-0.16, 0.12, 1.55), (-0.16, 0.04, 1.55)], 0.02, LEATHER_DARK),
        # lunettes relevées sur le front
        _D.prism((0.06, -0.095, 1.76), 0.045, 0.04, 8, _D.BRONZE, axis="Y", jitter=0.0),
        _D.prism((-0.06, -0.095, 1.76), 0.045, 0.04, 8, _D.BRONZE, axis="Y", jitter=0.0),
        _D.prism((0.06, -0.118, 1.76), 0.033, 0.012, 8, "turq", axis="Y", jitter=0.0),
        _D.prism((-0.06, -0.118, 1.76), 0.033, 0.012, 8, "turq", axis="Y", jitter=0.0),
        _ell((0, 0.075), 0.172, 0.187, 1.745, 1.77, 10, LEATHER_DARK),
        _D.petal((0.12, 0.12, 1.8), (0.4, 0.6, 0.5), 0.26, 0.05, "turq"),
    ]
    bracer = lambda sx: [_ell((0, 0), 0.055, 0.055, 0.0, 0.14, 8, _D.BRONZE, top=0.9)]
    out = {
        "chest": torso,
        "head": hat,
        "hand.R": sabre(),
        "upper_arm.R": [_dome((0.225, 0.06, 1.37), 0.1, 0.11, 0.08, LEATHER_DARK, rings=2, sides=8)],
        "upper_arm.L": [_dome((-0.225, 0.06, 1.37), 0.1, 0.11, 0.08, LEATHER_DARK, rings=2, sides=8)],
    }
    for s, sx in (("R", 1), ("L", -1)):
        b = bracer(sx)[0]
        _bmesh.ops.transform(b, matrix=Matrix.Translation((sx * 0.4, 0.075, 1.0)) @ Matrix.Rotation(math.radians(sx * 25), 4, "Y"), verts=b.verts)
        out.setdefault("forearm." + s, []).append(b)
    _rot_about(out["upper_arm.R"][0], (0.225, 0.06, 1.37), "Y", math.radians(-25))
    _rot_about(out["upper_arm.L"][0], (-0.225, 0.06, 1.37), "Y", math.radians(25))
    return out, {"hand.R": "ARME_sabre"}


def build_police():
    torso = [
        # tabard violet ouvert sur les côtés, bordé d'or, fleur dorée sur la poitrine
        _quad_plate([(-0.14, -0.09, 1.44), (0.14, -0.09, 1.44), (0.17, -0.13, 0.9), (-0.17, -0.13, 0.9)], 0.02, VIOLET),
        _quad_plate([(-0.15, 0.19, 1.44), (0.15, 0.19, 1.44), (0.17, 0.22, 0.9), (-0.17, 0.22, 0.9)], 0.02, VIOLET),
        _quad_plate([(-0.17, -0.132, 0.93), (0.17, -0.132, 0.93), (0.17, -0.134, 0.9), (-0.17, -0.134, 0.9)], 0.024, "gold"),
        _quad_plate([(-0.17, 0.223, 0.93), (0.17, 0.223, 0.93), (0.17, 0.225, 0.9), (-0.17, 0.225, 0.9)], 0.024, "gold"),
        _ell((0, 0.05), 0.15, 0.13, 1.42, 1.5, 10, IVORY, top=0.8),  # gorgerin
        _ell((0, 0.045), 0.245, 0.165, 1.07, 1.11, 10, VIOLET_DARK),  # ceinturon
    ]
    for k in range(5):
        a = 2 * math.pi * k / 5
        torso.append(_D.petal((0, -0.115, 1.3), (math.cos(a) * 0.9, -0.15, math.sin(a) * 0.9), 0.07, 0.03, "gold"))
    hat = [
        _ell((0, 0.075), 0.29, 0.3, 1.68, 1.705, 12, VIOLET_DARK),  # large bord
        _ell((0, 0.075), 0.165, 0.175, 1.7, 1.86, 10, VIOLET, top=0.85),
        _ell((0, 0.075), 0.172, 0.182, 1.7, 1.74, 10, "gold"),
        _D.petal((0.1, 0.16, 1.82), (0.3, 0.5, 0.7), 0.3, 0.06, IVORY),
    ]
    for k in range(5):
        a = 2 * math.pi * k / 5
        hat.append(_D.petal((0, -0.11, 1.78), (math.cos(a), -0.2, math.sin(a)), 0.05, 0.022, "gold"))
    lantern = [
        _D.prism((-0.24, -0.02, 0.86), 0.05, 0.12, 6, "#FFD27A", jitter=0.0),
        _D.prism((-0.24, -0.02, 0.93), 0.06, 0.025, 6, _D.BRONZE, jitter=0.0),
        _D.prism((-0.24, -0.02, 0.795), 0.06, 0.025, 6, _D.BRONZE, jitter=0.0),
        _D.prism((-0.24, -0.02, 0.97), 0.012, 0.07, 4, _D.BRONZE, jitter=0.0),
    ]
    return {
        "chest": torso,
        "head": hat,
        "pelvis": lantern,
        "hand.R": baton(),
        "forearm.R": [_ell((0.395, 0.075), 0.055, 0.055, 0.96, 1.08, 8, VIOLET_DARK)],
        "forearm.L": [_ell((-0.395, 0.075), 0.055, 0.055, 0.96, 1.08, 8, VIOLET_DARK)],
    }, {"hand.R": "ARME_matraque"}


TROUPES = {"terre": build_terre, "ciel": build_ciel, "police": build_police}


def before_export():
    """Crée l'équipement et le rattache aux os (repos), juste avant l'export glTF."""
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = arm
    if arm.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    col = bpy.context.scene.collection
    mats = _D.defense_materials()
    paint = mats["painted"]
    crystal = mats["crystal"]
    pieces, names = TROUPES[TROUPE]()
    made = []
    for bone, parts in pieces.items():
        if not parts:
            continue
        bm = _D.join(parts)
        name = names.get(bone, f"EQUIP_{TROUPE}_{bone.replace('.', '_')}")
        obj = _D.to_object(name, bm, [paint], col, sharp_deg=40)
        b = arm.data.bones[bone]
        obj.parent = arm
        obj.parent_type = "BONE"
        obj.parent_bone = bone
        # Le parent d'os part de la queue de l'os : on compense pour garder la position de repos.
        Mb = arm.matrix_world @ b.matrix_local @ Matrix.Translation((0, b.length, 0))
        obj.matrix_parent_inverse = Mb.inverted()
        made.append(obj)
    update()
    n = 0
    for o in made:
        o.data.calc_loop_triangles()
        n += len(o.data.loop_triangles)
    print("EQUIPEMENT", TROUPE, len(made), "objets", n, "triangles")

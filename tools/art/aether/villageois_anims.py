"""Villageois AEDROMA : rig amélioré + animations par os.

Usage (Blender 5.3 ou module bpy 5.3) :
    blender --background --python villageois_anims.py -- ENTREE.glb SORTIE.glb [--preview DOSSIER]

- Reprend le villageois riggé (18 os) et corrige le rig : cuisses rattachées au bassin, os « prop »
  (point d'attache de l'objet porté), suppression de l'icosphère parasite.
- Construit un rig de contrôle temporaire (IK jambes + bras, pôles) pour animer proprement,
  puis cuit le résultat en rotations par os (FK) et supprime les contrôles avant export.
- Exporte un GLB autonome avec un clip par geste (noms en français, voir CLIPS).

Repère Blender : le villageois regarde vers -Y, haut = +Z, pieds au sol (z = 0).
"""
import bpy, math, sys, os, json
from mathutils import Vector, Matrix, Quaternion, Euler

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
SRC = argv[0] if len(argv) > 0 else "/tmp/w/villageois-base-jeu.glb"
DST = argv[1] if len(argv) > 1 else "/tmp/w/villageois-anim.glb"
PREVIEW = argv[argv.index("--preview") + 1] if "--preview" in argv else None
ONLY = argv[argv.index("--only") + 1].split(",") if "--only" in argv else None

FPS = 30
TAU = 2 * math.pi
rad = math.radians


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def seg(t, a, b):
    """0 avant a, 1 après b, lissé entre les deux."""
    return smooth((t - a) / (b - a)) if b > a else float(t >= a)


def lerp(a, b, t):
    return a + (b - a) * t


def vlerp(a, b, t):
    return Vector(a).lerp(Vector(b), t)


# --------------------------------------------------------------------------------------------
# Chargement et rig
# --------------------------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.render.fps = FPS
bpy.ops.import_scene.gltf(filepath=SRC)
for o in list(bpy.data.objects):
    if o.type == "MESH" and o.name.startswith("Icosphere"):
        bpy.data.objects.remove(o)  # sphère parasite restée dans l'ancien export
for a in list(bpy.data.actions):
    bpy.data.actions.remove(a)
arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
mesh = next(o for o in bpy.data.objects if o.type == "MESH")
arm.animation_data_clear()
bpy.context.view_layer.objects.active = arm
arm.select_set(True)

DEFORM = [b.name for b in arm.data.bones]
CONTROLS = []

bpy.ops.object.mode_set(mode="EDIT")
eb = arm.data.edit_bones
for s in "LR":
    eb["thigh." + s].use_connect = False
    eb["thigh." + s].parent = eb["pelvis"]  # le bassin entraîne les jambes


def new_bone(name, head, tail, roll=0.0, parent=None, deform=False, like=None):
    b = eb.new(name)
    if like is not None:
        b.head, b.tail, b.roll = like.head.copy(), like.tail.copy(), like.roll
    else:
        b.head, b.tail, b.roll = Vector(head), Vector(tail), roll
    b.parent = parent
    b.use_deform = deform
    return b


new_bone("prop", (0, -0.33, 1.0), (0, -0.33, 1.2), parent=eb["root"])
for s, sx in (("L", -1), ("R", 1)):
    new_bone("ik_foot." + s, None, None, like=eb["foot." + s])
    new_bone("ik_hand." + s, None, None, like=eb["hand." + s])
    new_bone("pole_knee." + s, (sx * 0.1, -0.7, 0.5), (sx * 0.1, -0.7, 0.6))
    new_bone("pole_elbow." + s, (sx * 0.5, 0.5, 1.1), (sx * 0.5, 0.5, 1.2))
    CONTROLS += ["ik_foot." + s, "ik_hand." + s, "pole_knee." + s, "pole_elbow." + s]
bpy.ops.object.mode_set(mode="POSE")

pb = arm.pose.bones
REST = {b.name: b.matrix_local.copy() for b in arm.data.bones}
for p in pb:
    p.rotation_mode = "QUATERNION"

for s in "LR":
    c = pb["shin." + s].constraints.new("IK")
    c.name = "IK"
    c.target, c.subtarget = arm, "ik_foot." + s
    c.pole_target, c.pole_subtarget = arm, "pole_knee." + s
    c.chain_count = 2
    c = pb["foot." + s].constraints.new("COPY_ROTATION")
    c.name = "ROT"
    c.target, c.subtarget = arm, "ik_foot." + s
    c = pb["forearm." + s].constraints.new("IK")
    c.name = "IK"
    c.target, c.subtarget = arm, "ik_hand." + s
    c.pole_target, c.pole_subtarget = arm, "pole_elbow." + s
    c.chain_count = 2
    c = pb["hand." + s].constraints.new("COPY_ROTATION")
    c.name = "ROT"
    c.target, c.subtarget = arm, "ik_hand." + s

# Le maillage n'est pas utile pendant le calcul des poses.
for m in mesh.modifiers:
    m.show_viewport = False


def update():
    bpy.context.view_layer.update()


# --- poses : angles en degrés autour des axes de l'armature (X = gauche-droite, Y = avant-arrière,
#     Z = vertical) appliqués dans le repère de repos du parent.
def qarm(x=0.0, y=0.0, z=0.0):
    return Euler((rad(x), rad(y), rad(z)), "XYZ").to_quaternion()


def rot(name, x=0.0, y=0.0, z=0.0):
    M = REST[name].to_3x3().normalized().to_quaternion()
    pb[name].rotation_quaternion = M.inverted() @ qarm(x, y, z) @ M


def setm(name, loc, x=0.0, y=0.0, z=0.0, q=None):
    """Place un os sans parent (contrôle) en repère armature."""
    R = (q if q is not None else qarm(x, y, z)).to_matrix() @ REST[name].to_3x3().normalized()
    M = R.to_4x4()
    M.translation = Vector(loc)
    pb[name].matrix = M


def pelvis(d=(0, 0, 0), x=0.0, y=0.0, z=0.0):
    M = REST["pelvis"].to_3x3().normalized()
    pb["pelvis"].location = M.inverted() @ Vector(d)
    rot("pelvis", x, y, z)


def reset():
    for p in pb:
        p.location = (0, 0, 0)
        p.rotation_quaternion = (1, 0, 0, 0)
        p.scale = (1, 1, 1)


def arm_ik(w):
    for s in "LR":
        pb["forearm." + s].constraints["IK"].influence = w
        pb["hand." + s].constraints["ROT"].influence = w


# Pôles : on cherche l'angle qui ne tord pas les membres au repos.
def calibrate_pole(bone, ctrl, pole, pole_pos):
    best = None
    reset()
    for a in range(-180, 181, 5):
        pb[bone].constraints["IK"].pole_angle = rad(a)
        setm(ctrl, REST[ctrl].translation)
        setm(pole, pole_pos)
        update()
        err = sum((pb[n].matrix.to_3x3() - REST[n].to_3x3()).to_quaternion().angle if False else
                  (pb[n].matrix.col[0].xyz - REST[n].col[0].xyz).length for n in (bone, pb[bone].parent.name))
        if best is None or err < best[0]:
            best = (err, a)
    pb[bone].constraints["IK"].pole_angle = rad(best[1])
    return best


arm_ik(1)
for s, sx in (("L", -1), ("R", 1)):
    print("pôle genou", s, calibrate_pole("shin." + s, "ik_foot." + s, "pole_knee." + s, (sx * 0.1, -0.7, 0.5)))
    print("pôle coude", s, calibrate_pole("forearm." + s, "ik_hand." + s, "pole_elbow." + s, (sx * 0.5, 0.5, 1.1)))

ANKLE = {s: REST["foot." + s].translation.copy() for s in "LR"}   # (±0.095, 0.07, 0.1)
HIP = {s: REST["thigh." + s].translation.copy() for s in "LR"}
SHOULDER = {s: REST["upper_arm." + s].translation.copy() for s in "LR"}
LEG = 0.795
PROP_ROT = REST["prop"].to_3x3().normalized()
HAND_REST = {s: REST["hand." + s].copy() for s in "LR"}
GRIP_R = REST["hand.R"] @ Vector((0, 0.07, 0))  # creux de la main droite


# --------------------------------------------------------------------------------------------
# Briques de pose
# --------------------------------------------------------------------------------------------
class Pose:
    """Ce qu'une image d'un clip demande ; appliqué par apply()."""

    def __init__(self):
        self.off = Vector((0, 0, 0))  # déplacement global (entrer / sortir)
        self.pel = Vector((0, 0, 0))
        self.pel_rot = [0, 0, 0]
        self.rots = {}
        self.feet = {}  # s -> (pos, pitch, yaw)
        self.hands = {}  # s -> Matrix (IK)
        self.arm_ik = 0.0
        self.prop = None  # Matrix (mode « objet tenu à deux mains ») ; None = suit la main droite

    def r(self, name, x=0.0, y=0.0, z=0.0):
        o = self.rots.get(name, [0, 0, 0])
        self.rots[name] = [o[0] + x, o[1] + y, o[2] + z]


def stance(P, width=0.11, out=7, front=0.0):
    P.feet["L"] = (Vector((-width, 0.07 - front, 0.1)), 0, -out)
    P.feet["R"] = (Vector((width, 0.07 + front, 0.1)), 0, out)


def relaxed_arms(P, add=16, flex=12, swing=0.0, sideL=0.0, sideR=0.0):
    P.r("upper_arm.R", x=-swing, y=add + sideR)
    P.r("upper_arm.L", x=swing, y=-add - sideL)
    P.r("forearm.R", x=-flex)
    P.r("forearm.L", x=-flex)


def hand_target(grip, fingers=(0, 0, -1), palm=None, side="R"):
    """Matrice de la main (au poignet) pour que le creux de la main soit en `grip`,
    doigts vers `fingers`, paume tournée vers `palm` (par défaut vers l'intérieur)."""
    sx = 1 if side == "R" else -1
    Y = Vector(fingers).normalized()
    pal = Vector(palm if palm is not None else (-sx, 0, 0))
    pal = (pal - Y * pal.dot(Y)).normalized()
    X = -pal if side == "R" else pal
    Z = X.cross(Y).normalized()
    X = Y.cross(Z).normalized()
    R = Matrix((X, Y, Z)).transposed()
    M = R.to_4x4()
    M.translation = Vector(grip) - Y * 0.075
    return M


def mlerp(A, B, t):
    la, ra, _ = A.decompose()
    lb, rb, _ = B.decompose()
    return Matrix.LocRotScale(la.lerp(lb, t), ra.slerp(rb, t), None)


def prop_at(pos, x=0.0, y=0.0, z=0.0):
    M = (qarm(x, y, z).to_matrix() @ PROP_ROT).to_4x4()
    M.translation = Vector(pos)
    return M


# Mains « pendantes » de la pose d'attente (calculées une fois en FK).
def fk_hands(fill):
    reset()
    arm_ik(0)
    P = Pose()
    fill(P)
    apply(P, record=False)
    out = {}
    for s in "LR":
        M = pb["hand." + s].matrix.copy()
        out[s] = M
    return out


def apply(P, record=True):
    reset()
    for s_ in "LR":
        w = P.arm_ik if (s_ in P.hands or not P.hands) else 0.0
        pb["forearm." + s_].constraints["IK"].influence = w
        pb["hand." + s_].constraints["ROT"].influence = w
    O = P.off
    pelvis(P.pel + O, *P.pel_rot)
    for n, (x, y, z) in P.rots.items():
        rot(n, x, y, z)
    for s in "LR":
        pos, pitch, yaw = P.feet[s]
        setm("ik_foot." + s, pos + O, x=pitch, z=yaw)
        # genou dans l'axe du pied, vers l'avant
        hip = HIP[s] + P.pel + O
        fwd = Quaternion((0, 0, 1), rad(yaw)) @ Vector((0, -1, 0))
        setm("pole_knee." + s, (hip + pos + O) / 2 + fwd * 0.8)
        if s in P.hands:
            M = P.hands[s].copy()
            M.translation += O
            pb["ik_hand." + s].matrix = M
        sx = -1 if s == "L" else 1
        setm("pole_elbow." + s, Vector((sx * 0.55, 0.55, 1.0)) + P.pel + O)
    update()
    if P.prop is not None:
        M = P.prop.copy()
        M.translation += O
        pb["prop"].matrix = M
    else:
        # Suit le creux de la main droite ; l'objet reste vertical (il pend, comme un arrosoir).
        grip = pb["hand.R"].matrix @ HAND_REST["R"].inverted() @ GRIP_R
        G = PROP_ROT.to_4x4()
        G.translation = grip
        pb["prop"].matrix = G
    update()


# --------------------------------------------------------------------------------------------
# Marche (pieds en IK, hauteur du bassin déduite de la longueur des jambes)
# --------------------------------------------------------------------------------------------
def foot_contact(y, pitch):
    """Position de la cheville pour un pied posé dont la base est en y, avec bascule talon/pointe."""
    a = rad(pitch)
    if pitch > 0:  # sur la pointe (appui sur le métatarse 0,2 m devant la cheville)
        ry, rz = 0.2, 0.1
        ball = y - 0.2
        return Vector((0, ball + ry * math.cos(a) - rz * math.sin(a), ry * math.sin(a) + rz * math.cos(a)))
    ry, rz = -0.06, 0.1  # sur le talon
    heel = y + 0.06
    return Vector((0, heel + ry * math.cos(a) - rz * math.sin(a), ry * math.sin(a) + rz * math.cos(a)))


def foot_cycle(q, D, c, lift, toe=28, heel=12):
    q %= 1.0

    def contact(s):
        y = -D / 2 + D * s + 0.07
        if s < 0.15:
            p = -heel * (1 - smooth(s / 0.15))
        elif s > 0.55:
            p = toe * ((s - 0.55) / 0.45) ** 1.6
        else:
            p = 0.0
        return foot_contact(y, p), p

    if q < c:
        pos, p = contact(q / c)
        return pos, p, True
    s = (q - c) / (1 - c)
    e = smooth(s)
    a, pa = contact(1.0)
    b, pb_ = contact(0.0)
    pos = a.lerp(b, e)
    pos.z += lift * math.sin(math.pi * s) ** 0.8
    p = lerp(pa, pb_, smooth(min(1, s * 1.3)))
    if 0.2 < s < 0.8:
        p -= 6 * math.sin(math.pi * (s - 0.2) / 0.6)
    return pos, p, False


def gait_feet(P, p, D, c=0.6, lift=0.09, width=0.1, out=5):
    for s, sx, ph in (("L", -1, 0.0), ("R", 1, 0.5)):
        pos, pitch, _ = foot_cycle(p + ph, D, c, lift)
        pos.x = sx * width
        P.feet[s] = (pos, pitch, sx * out)


def hip_limit(P):
    """Hauteur max du bassin pour que chaque cheville reste atteignable."""
    lim = 1.0
    for s in "LR":
        pos = P.feet[s][0]
        h = HIP[s] + P.pel
        dx, dy = pos.x - h.x, pos.y - h.y
        r = LEG * LEG - dx * dx - dy * dy
        top = pos.z + math.sqrt(max(r, 0.0)) - HIP[s].z
        lim = min(lim, top)
    return lim


def settle_hips(poses, base=-0.01, smooth_n=2):
    """Abaisse le bassin là où une jambe serait trop tendue, puis lisse (boucle)."""
    n = len(poses)
    z = [min(base + P.pel.z, hip_limit(P) - 0.005) for P in poses]
    for _ in range(smooth_n):
        z = [min(z[i], (z[i - 1] + 2 * z[i] + z[(i + 1) % n]) / 4) for i in range(n)]
        z = [(z[i - 1] + 2 * z[i] + z[(i + 1) % n]) / 4 for i in range(n)]
    lim = [hip_limit(P) for P in poses]
    for P, zi, li in zip(poses, z, lim):
        P.pel.z = min(zi, li - 0.003 + P.pel.z)


def walk_upper(P, p, amp=22, lean=4, yaw=6, roll=3, sway=0.018, arms=True):
    c2 = math.cos(TAU * p)
    s2 = math.sin(TAU * p)
    P.pel_rot = [lean * 0.5, roll * s2, yaw * c2]
    P.pel.x += -sway * s2
    P.r("spine", x=lean * 0.5, z=-yaw * 0.6, y=-roll * 0.5 * s2)
    P.r("chest", x=1.5 + 1.5 * math.cos(2 * TAU * p), z=-yaw * 0.9)
    P.r("neck", z=yaw * 0.25)
    P.r("head", x=-lean * 0.6 - 1.2 * math.cos(2 * TAU * p), z=yaw * 0.2)
    if arms:
        a = math.cos(TAU * (p - 0.06))
        P.r("upper_arm.R", x=-amp * a, y=14 + 2 * abs(a))
        P.r("upper_arm.L", x=amp * a, y=-14 - 2 * abs(a))
        P.r("forearm.R", x=-(14 + 14 * max(0.0, a)))
        P.r("forearm.L", x=-(14 + 14 * max(0.0, -a)))
        P.r("hand.R", x=-6 * a)
        P.r("hand.L", x=6 * a)


def make_walk(n, speed, upper, c=0.6, lift=0.09, base=-0.01, bob=0.012, width=0.1, out=5):
    T = n / FPS
    D = speed * T * c
    poses = []
    for f in range(n):
        p = f / n
        P = Pose()
        gait_feet(P, p, D, c, lift, width, out)
        P.pel.z = bob * math.cos(2 * TAU * (p - 0.12))
        upper(P, p)
        poses.append(P)
    settle_hips(poses, base)
    poses.append(poses[0])
    return poses


# --------------------------------------------------------------------------------------------
# Clips
# --------------------------------------------------------------------------------------------
def idle_pose(P, t, breathe=1.0):
    """Pose d'attente debout ; t dans [0,1) sur 4 s."""
    stance(P)
    b = math.sin(TAU * t * 2)  # deux respirations
    shift = math.sin(TAU * t)
    P.pel = Vector((0.012 * shift, 0, -0.018 + 0.004 * b * breathe))
    P.pel_rot = [1, -1.2 * shift, 2 * shift]
    P.r("spine", x=-0.5 * b * breathe, y=0.8 * shift)
    P.r("chest", x=-1.4 * b * breathe, z=-1.5 * shift)
    P.r("neck", x=0.6 * b)
    P.r("head", x=2 + 0.6 * b, z=7 * math.sin(TAU * t + 0.6) + 2.5 * math.sin(2 * TAU * t + 1.3), y=1.5 * shift)
    relaxed_arms(P, add=17 + 1.2 * b * breathe, flex=12 + 2 * b)
    P.r("hand.R", x=-4)
    P.r("hand.L", x=-4)


HANG = fk_hands(lambda P: idle_pose(P, 0.0))

# Objet tenu à deux mains (caisse, panier, cristal) : centre devant le ventre.
CARRY_C = Vector((0, -0.34, 0.97))


def carry_hands(P, c, lift=0.0):
    """Mains de chaque côté de l'objet centré en c (repère armature)."""
    c = Vector(c)
    P.arm_ik = 1.0
    P.prop = prop_at(c)
    for s, sx in (("R", 1), ("L", -1)):
        P.hands[s] = hand_target(c + Vector((sx * 0.235, 0.03, 0.02)), fingers=(sx * 0.1, -0.55, -0.83), side=s)


def clip_attendre(n):
    poses = []
    for f in range(n + 1):
        P = Pose()
        idle_pose(P, (f % n) / n)
        poses.append(P)
    return poses


def clip_marcher(n):
    return make_walk(n, 1.1, lambda P, p: walk_upper(P, p))


def carry_upper(P, p, amp=0.0):
    walk_upper(P, p, amp=0, lean=-2, yaw=3, roll=2.5, sway=0.02, arms=False)
    P.r("chest", x=-2)
    c = CARRY_C + Vector((0, 0, 0.012 * math.cos(2 * TAU * (p - 0.2))))
    carry_hands(P, c)
    # l'objet suit le haut du corps
    P.prop = prop_at(c, z=-3 * math.cos(TAU * p) * 0.5)


def clip_porter_marcher(n):
    return make_walk(n, 0.95, carry_upper, lift=0.07, base=-0.02, bob=0.015)


def clip_porter_attendre(n):
    poses = []
    for f in range(n + 1):
        t = (f % n) / n
        P = Pose()
        idle_pose(P, t, breathe=0.6)
        P.rots.pop("upper_arm.R"); P.rots.pop("upper_arm.L"); P.rots.pop("forearm.R"); P.rots.pop("forearm.L")
        P.r("chest", x=-2)
        b = math.sin(TAU * t * 2)
        carry_hands(P, CARRY_C + Vector((0, 0, 0.006 * b)))
        poses.append(P)
    return poses


GROUND_BOX = Vector((0, -0.5, 0.19))


def pick_body(P, k):
    """k = 0 debout, 1 accroupi penché vers l'objet au sol."""
    stance(P, width=0.15, out=12, front=0.06 * k)
    P.pel = Vector((0, 0.14 * k, -0.40 * k - 0.018 * (1 - k)))
    P.pel_rot = [22 * k, 0, 0]
    P.r("spine", x=22 * k)
    P.r("chest", x=12 * k)
    P.r("neck", x=-6 * k)
    P.r("head", x=-14 * k + 2)


def clip_prendre(n, reverse=False):
    poses = []
    grab = 0.42
    for f in range(n + 1):
        t = f / n
        if reverse:
            t = 1 - t
        P = Pose()
        # descendre (0 → 0,42), saisir (0,42 → 0,5), se relever avec la caisse (0,5 → 1)
        k = seg(t, 0.0, grab) if t < 0.5 else 1 - seg(t, 0.5, 0.95)
        pick_body(P, k)
        P.arm_ik = 1.0
        if t < grab + 0.06:
            # les mains vont de « pendantes » aux côtés de la caisse au sol
            g = seg(t, 0.08, grab)
            P.prop = prop_at(GROUND_BOX)
            tmp = Pose()
            carry_hands(tmp, GROUND_BOX)
            for s in "LR":
                P.hands[s] = mlerp(HANG[s], tmp.hands[s], g)
        else:
            u = seg(t, 0.5, 0.95)
            c = GROUND_BOX.lerp(CARRY_C, u)
            c.z = lerp(GROUND_BOX.z, CARRY_C.z, smooth(u * 1.1))
            carry_hands(P, c)
        if t > 0.95:
            P.r("chest", x=-2 * seg(t, 0.95, 1.0))
        poses.append(P)
    return poses


def clip_poser(n):
    return clip_prendre(n, reverse=True)


def clip_recolter(n):
    """Penché, il saisit une plante à deux mains, l'arrache et la jette dans un panier à sa droite."""
    poses = []
    for f in range(n + 1):
        t = (f % n) / n
        P = Pose()
        # cycle : descendre 0-0,25 / saisir 0,25-0,38 / tirer 0,38-0,6 / jeter à droite 0,6-0,78 / revenir
        down = seg(t, 0.0, 0.25) * (1 - seg(t, 0.38, 0.62))
        k = 0.55 + 0.45 * down
        P.feet["L"] = (Vector((-0.17, -0.06, 0.1)), 0, -12)
        P.feet["R"] = (Vector((0.17, 0.16, 0.1)), 0, 14)
        P.pel = Vector((0, 0.12 * k, -0.30 * k))
        P.pel_rot = [24 * k, 0, 0]
        toss = seg(t, 0.6, 0.72) * (1 - seg(t, 0.78, 1.0))
        P.r("spine", x=20 * k, z=-14 * toss)
        P.r("chest", x=14 * k, z=-10 * toss)
        P.r("head", x=-16 * k, z=-10 * toss)
        P.arm_ik = 1.0
        plant = Vector((0.0, -0.55, 0.16))
        pull = plant + Vector((0, 0.15, 0.38))
        side = Vector((0.42, -0.05, 0.62))
        h = plant.lerp(pull, seg(t, 0.38, 0.6))
        h = h.lerp(side, toss)
        h += Vector((0, 0, 0.12 * (1 - seg(t, 0.15, 0.25)) * (1 - toss) if t < 0.3 else 0))
        P.hands["R"] = hand_target(h + Vector((0.05, 0.02, 0.0)), fingers=(-0.2, -0.35, -0.9), side="R")
        P.hands["L"] = hand_target(h + Vector((-0.05, 0.0, 0.07)) + Vector((-0.05, 0.05, 0.05)) * toss, fingers=(0.2, -0.35, -0.9), side="L")
        P.prop = prop_at(h)
        poses.append(P)
    return poses


def clip_arroser(n):
    """Arrosoir tenu par l'anse dans la main droite, bras en avant ; il verse en balayant doucement."""
    poses = []
    for f in range(n + 1):
        t = (f % n) / n
        P = Pose()
        stance(P, width=0.13, out=8, front=0.08)
        sweep = math.sin(TAU * t)
        pour = 0.5 + 0.5 * math.sin(TAU * t * 3)
        P.pel = Vector((0.01 * sweep, 0.03, -0.035))
        P.pel_rot = [5, 0, 6 * sweep]
        P.r("spine", x=6, z=4 * sweep)
        P.r("chest", x=5, z=5 * sweep)
        P.r("head", x=14, z=3 * sweep)
        P.arm_ik = 1.0
        yaw = rad(12 * sweep)
        grip = Vector((0.22 + 0.06 * math.sin(yaw), -0.40, 0.98 + 0.02 * pour))
        grip = Quaternion((0, 0, 1), yaw * 0.6) @ grip
        tilt = 34 + 12 * pour
        P.prop = prop_at(grip, x=tilt, z=12 * sweep)
        P.hands["R"] = hand_target(grip + Vector((0, 0, 0.01)), fingers=(-0.85, -0.2, -0.45), palm=(0, 0.3, -1), side="R")
        # main gauche détendue, posée sur la hanche
        P.r("upper_arm.L", x=10, y=-34)
        P.r("forearm.L", x=-70, z=-25)
        P.r("hand.L", x=-10)
        poses.append(P)
    return poses


def clip_discuter(n):
    poses = []
    for f in range(n + 1):
        t = (f % n) / n
        P = Pose()
        idle_pose(P, t)
        g1 = seg(t, 0.02, 0.12) * (1 - seg(t, 0.32, 0.42))  # main droite : explique
        g2 = seg(t, 0.55, 0.65) * (1 - seg(t, 0.82, 0.94))  # deux mains ouvertes
        nod = math.sin(TAU * t * 6) * (seg(t, 0.4, 0.45) * (1 - seg(t, 0.52, 0.56)))
        beat = math.sin(TAU * t * 8)
        P.r("upper_arm.R", x=-(34 * g1 + 18 * g2) + 5 * beat * g1, y=-14 * g1 - 6 * g2)
        P.r("forearm.R", x=-(70 * g1 + 52 * g2) - 10 * beat * g1, z=-20 * g1)
        P.r("hand.R", x=-10 * g1, y=10 * g2)
        P.r("upper_arm.L", x=-18 * g2, y=6 * g2)
        P.r("forearm.L", x=-50 * g2, z=25 * g2)
        P.r("hand.L", y=-10 * g2)
        P.r("head", x=8 * nod, y=-4 * g2, z=-6 * g1)
        P.r("chest", x=-2 * g2, z=4 * g1 - 3 * g2)
        poses.append(P)
    return poses


def sled_upper(push):
    def up(P, p):
        walk_upper(P, p, amp=0, lean=14 if push else 10, yaw=3, roll=2, sway=0.012, arms=False)
        P.r("spine", x=8 if push else 6)
        P.r("chest", x=4 if push else 4)
        P.r("head", x=-10 if push else -8)
        P.arm_ik = 1.0
        bob = 0.01 * math.cos(2 * TAU * (p - 0.1))
        if push:
            for s, sx in (("R", 1), ("L", -1)):
                P.hands[s] = hand_target((sx * 0.24, -0.52, 1.0 + bob), fingers=(0, -0.8, 0.6), palm=(0, -0.6, -0.8), side=s)
        else:
            for s, sx in (("R", 1), ("L", -1)):
                P.hands[s] = hand_target((sx * 0.27, 0.26, 0.74 + bob), fingers=(0, -0.3, -0.95), side=s)
    return up


def clip_pousser_traineau(n):
    return make_walk(n, 0.9, sled_upper(True), c=0.64, lift=0.06, base=-0.04, bob=0.01, width=0.12)


def clip_tirer_traineau(n):
    return make_walk(n, 0.9, sled_upper(False), c=0.64, lift=0.06, base=-0.04, bob=0.01, width=0.12)


def clip_entrer(n, out=False):
    """Deux pas vers la porte (entrer) ou depuis l'intérieur (sortir), puis arrêt en pose d'attente."""
    walk = make_walk(30, 1.1, lambda P, p: walk_upper(P, p))
    poses = []
    dist = 1.1 * n / FPS * 0.72
    for f in range(n + 1):
        t = f / n
        if out:
            # part de l'intérieur (derrière lui, +Y), marche jusqu'à la porte et s'arrête
            w = 1 - seg(t, 0.62, 0.95)
            P = walk[int(f * 30 / 30) % 30]
            P = copy_pose(P)
            idle = Pose(); idle_pose(idle, 0.0)
            P = blend(idle, P, w)
            P.off = Vector((0, dist * (1 - smooth(min(1, t / 0.9))), 0))
        else:
            w = 1 - seg(t, 0.8, 1.0) * 0.4
            P = copy_pose(walk[f % 30])
            P.off = Vector((0, -dist * min(1, t), 0))
            P.r("head", x=6 * seg(t, 0.6, 0.9))
        poses.append(P)
    return poses


def clip_sortir(n):
    return clip_entrer(n, out=True)


def copy_pose(P):
    Q = Pose()
    Q.off = P.off.copy(); Q.pel = P.pel.copy(); Q.pel_rot = list(P.pel_rot)
    Q.rots = {k: list(v) for k, v in P.rots.items()}
    Q.feet = {k: (v[0].copy(), v[1], v[2]) for k, v in P.feet.items()}
    Q.hands = {k: v.copy() for k, v in P.hands.items()}
    Q.arm_ik = P.arm_ik
    Q.prop = P.prop.copy() if P.prop is not None else None
    return Q


def blend(A, B, w):
    """Mélange simple de deux poses (w = poids de B)."""
    Q = copy_pose(A)
    Q.pel = A.pel.lerp(B.pel, w)
    Q.pel_rot = [lerp(a, b, w) for a, b in zip(A.pel_rot, B.pel_rot)]
    names = set(A.rots) | set(B.rots)
    Q.rots = {n: [lerp(a, b, w) for a, b in zip(A.rots.get(n, [0, 0, 0]), B.rots.get(n, [0, 0, 0]))] for n in names}
    Q.feet = {s: (A.feet[s][0].lerp(B.feet[s][0], w), lerp(A.feet[s][1], B.feet[s][1], w), lerp(A.feet[s][2], B.feet[s][2], w)) for s in "LR"}
    return Q


# nom du clip -> (fonction, nombre d'images, boucle, vitesse de marche m/s ou None)
CLIPS = {
    "attendre": (clip_attendre, 120, True, None),
    "marcher": (clip_marcher, 30, True, 1.1),
    "porter_marcher": (clip_porter_marcher, 32, True, 0.95),
    "porter_attendre": (clip_porter_attendre, 90, True, None),
    "prendre": (clip_prendre, 42, False, None),
    "poser": (clip_poser, 42, False, None),
    "recolter": (clip_recolter, 78, True, None),
    "arroser": (clip_arroser, 120, True, None),
    "discuter": (clip_discuter, 150, True, None),
    "pousser_traineau": (clip_pousser_traineau, 36, True, 0.9),
    "tirer_traineau": (clip_tirer_traineau, 36, True, 0.9),
    "entrer": (clip_entrer, 36, False, None),
    "sortir": (clip_sortir, 45, False, None),
}
# Extension optionnelle (troupes : soldats.py) : ajoute des clips et un équipement avant l'export.
EXTRA_SCRIPT = argv[argv.index("--extra") + 1] if "--extra" in argv else None
if EXTRA_SCRIPT:
    exec(compile(open(EXTRA_SCRIPT, encoding="utf-8").read(), EXTRA_SCRIPT, "exec"))
if ONLY:
    CLIPS = {k: v for k, v in CLIPS.items() if k in ONLY}

KEEP = DEFORM + ["prop"]


def order(names):
    out = []
    def depth(n):
        b = arm.data.bones[n]; d = 0
        while b.parent: b = b.parent; d += 1
        return d
    return sorted(names, key=depth)


KEEP = order(KEEP)

# --------------------------------------------------------------------------------------------
# Calcul + enregistrement des poses (rotations locales de chaque os, contraintes comprises)
# --------------------------------------------------------------------------------------------
baked = {}
for name, (fn, n, loop, speed) in CLIPS.items():
    poses = fn(n)
    frames = []
    for P in poses:
        apply(P)
        rec = {}
        for bn in KEEP:
            p = pb[bn]
            M = arm.convert_space(pose_bone=p, matrix=p.matrix, from_space="POSE", to_space="LOCAL")
            loc, q, _ = M.decompose()
            rec[bn] = (loc.copy(), q.copy())
        frames.append(rec)
    # quaternions continus
    for bn in KEEP:
        prev = None
        for rec in frames:
            loc, q = rec[bn]
            if prev is not None and prev.dot(q) < 0:
                q.negate()
            prev = q
    baked[name] = frames
    print("clip", name, len(frames), "images")

# --------------------------------------------------------------------------------------------
# Nettoyage du rig de contrôle et écriture des actions
# --------------------------------------------------------------------------------------------
for p in pb:
    for c in list(p.constraints):
        p.constraints.remove(c)
bpy.ops.object.mode_set(mode="EDIT")
for n in CONTROLS:
    arm.data.edit_bones.remove(arm.data.edit_bones[n])
bpy.ops.object.mode_set(mode="OBJECT")
reset_names = [p.name for p in arm.pose.bones]
for p in arm.pose.bones:
    p.location = (0, 0, 0); p.rotation_quaternion = (1, 0, 0, 0)
for m in mesh.modifiers:
    m.show_viewport = True

arm.animation_data_create()
actions = []
for name, frames in baked.items():
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    arm.animation_data.action = act
    slot = arm.animation_data.action_slot
    if slot is None:
        slot = act.slots.new(id_type="OBJECT", name=arm.name)
        arm.animation_data.action_slot = slot
    for bn in KEEP:
        for attr, size, idx in (("location", 3, 0), ("rotation_quaternion", 4, 1)):
            dp = f'pose.bones["{bn}"].{attr}'
            for i in range(size):
                fc = act.fcurve_ensure_for_datablock(arm, dp, index=i, group_name=bn)
                fc.keyframe_points.add(len(frames))
                co = []
                for f, rec in enumerate(frames):
                    v = rec[bn][idx]
                    co += [f + 1, v[i]]
                fc.keyframe_points.foreach_set("co", co)
                for k in fc.keyframe_points:
                    k.interpolation = "LINEAR"
                fc.update()
    actions.append(act)

# Une piste NLA par clip : l'export glTF les retrouve toutes.
arm.animation_data.action = None
for act in actions:
    tr = arm.animation_data.nla_tracks.new()
    tr.name = act.name
    st = tr.strips.new(act.name, 1, act)
    st.name = act.name
    tr.mute = True

meta = {
    "clips": {n: {"frames": CLIPS[n][1], "fps": FPS, "loop": CLIPS[n][2], **({"vitesse_m_s": CLIPS[n][3]} if CLIPS[n][3] else {})} for n in baked},
}
with open(os.path.splitext(DST)[0] + "_clips.json", "w") as fh:
    json.dump(meta, fh, indent=2, ensure_ascii=False)

if PREVIEW:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(PREVIEW, "villageois-anim.blend"))

if "before_export" in globals():
    before_export()

bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(
    filepath=DST, export_format="GLB", export_animations=True, export_animation_mode="NLA_TRACKS",
    export_force_sampling=True, export_frame_step=1, export_def_bones=False, export_skins=True,
    export_yup=True, export_apply=False, export_optimize_animation_size=True,
)
print("EXPORT OK", DST)

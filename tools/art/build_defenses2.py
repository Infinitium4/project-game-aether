"""Génère la tour d'archers et le mortier de Sylvaris (+ chantiers) : GLB, JSON, rendus, icônes HUD.

Usage (depuis la racine du dépôt) :
  blender -b -P tools/art/build_defenses2.py -- --out art/exports/defenses --renders art/renders/defenses
ou avec le module bpy : python tools/art/build_defenses2.py --out ... --renders ... --icons client/src/hud/icons
"""
import argparse
import json
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

from aether import common  # noqa: E402
from aether import defenses, defenses2  # noqa: E402
from build_defenses import camera, export, render, setup_render, tris  # noqa: E402

ITEMS = {
    "tour-archers": (defenses2.build_tour_archers, {
        "tir": {"frames": 24, "fps": 30, "loop": False,
                "contenu": "RECUL recule de 0,2 m ; BRAS_G/BRAS_D se détendent ; CORDE claque ; CARREAU disparaît puis se recharge (images 13→21)"},
        "idle": {"frames": 120, "fps": 30, "loop": True, "contenu": "cristal du toit qui tourne"}}),
    "tour-archers-chantier": (defenses2.build_tour_archers_chantier, None),
    "mortier": (defenses2.build_mortier, {
        "tir": {"frames": 30, "fps": 30, "loop": False,
                "contenu": "RECUL recule de 0,55 m dans l'axe ; SYL_mortier_flash jaillit (images 0→8)"},
        "idle": {"frames": 90, "fps": 30, "loop": True, "contenu": "joyau qui tourne"}}),
    "mortier-chantier": (defenses2.build_mortier_chantier, None),
}


def args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    p = argparse.ArgumentParser()
    p.add_argument("--out", default="art/exports/defenses")
    p.add_argument("--renders", default="art/renders/defenses")
    p.add_argument("--icons", default="")
    p.add_argument("--samples", type=int, default=32)
    p.add_argument("--no-render", action="store_true")
    return p.parse_args(argv)


def icon(path, target, dist, lens=60):
    sc = bpy.context.scene
    sc.render.film_transparent = True
    sc.render.resolution_x = sc.render.resolution_y = 256
    for o in list(bpy.data.objects):
        if o.type == "MESH" and o.name.startswith("Circle"):
            o.hide_render = True
    d = Vector((1, -1, 0.75)).normalized() * dist
    cam = camera("icone", tuple(Vector(target) + d), target, lens=lens)
    render(path, cam)
    sc.render.film_transparent = False


def main():
    a = args()
    os.makedirs(a.out, exist_ok=True)
    os.makedirs(a.renders, exist_ok=True)
    report = {}
    for ident, (fn, clips) in ITEMS.items():
        t0 = time.time()
        common.reset_scene()
        sc = bpy.context.scene
        sc.render.fps = defenses.FPS
        col = common.collection("DEFENSES")
        root = fn(col)
        objs = [root, *root.children_recursive]
        path = os.path.join(a.out, f"{ident}.glb")
        sc.frame_set(0)
        export(path, root)
        pts = [o.matrix_world @ Vector(c) for o in objs if o.type == "MESH" and "flash" not in o.name for c in o.bound_box]
        lo = [min(p[i] for p in pts) for i in range(3)]
        hi = [max(p[i] for p in pts) for i in range(3)]
        meta = {
            "id": ident, "type": "defense", "kingdom": "sylvaris", "status": "candidate", "units": "meter",
            "pivot": "centre de l'empreinte, au sol (arme au repos vers -Y Blender = +Z glTF)",
            "empreinte_cases": 3, "case_m": 3,
            "dimensions_m": {"x": round(hi[0] - lo[0], 2), "y": round(hi[1] - lo[1], 2), "z": round(hi[2] - lo[2], 2)},
            "triangles": tris(objs),
            "materials": sorted({m.name for o in objs if o.type == "MESH" for m in o.data.materials}),
            "has_COLOR_0": True,
            "nodes": sorted(o.name for o in objs),
            "blender": bpy.app.version_string.split(" ")[0],
            "generator": "tools/art/build_defenses2.py",
            "credits": "Modèle original (aucun maillage, texture ni son importé).",
            "seconds": round(time.time() - t0, 1),
            "bytes": os.path.getsize(path),
        }
        if clips:
            meta["clips"] = clips
            meta["noeuds_code"] = {"TOURELLE": "lacet", "CANON_PIVOT": "hausse (axe X local)",
                                   "MUZZLE": "départ du projectile ; l'arme regarde +Z local glTF"}
        with open(os.path.join(a.out, f"{ident}.json"), "w", encoding="utf-8") as f:
            json.dump(meta, f, ensure_ascii=False, indent=2)
        report[ident] = {k: meta[k] for k in ("triangles", "dimensions_m", "bytes")}
        print("OK", ident, report[ident], flush=True)
        if a.no_render:
            continue
        setup_render(a.samples)
        sc.render.resolution_x = sc.render.resolution_y = 800
        tall = ident.startswith("tour")
        target = (0, 0, 5.2 if tall else 1.4)
        cam = camera("iso", (21, -21, 19 if tall else 15), target, lens=62 if tall else 85)
        sc.frame_set(0)
        if clips:
            tour = bpy.data.objects["TOURELLE"]
            piv = bpy.data.objects["CANON_PIVOT"]
            tour.rotation_euler = (0, 0, math.radians(-30))
            piv.rotation_euler = (math.radians(-12 if tall else -55), 0, 0)
        render(os.path.join(a.renders, f"{ident}_iso.png"), cam)
        if clips and a.icons:
            icon(os.path.join(a.icons, f"{ident}.png"), target, 26 if tall else 15)
    print(json.dumps(report, ensure_ascii=False))


if __name__ == "__main__":
    main()

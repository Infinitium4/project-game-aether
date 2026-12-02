"""Génère les défenses de Sylvaris (poste de canon + chantier) : GLB, manifeste JSON, rendus.

Usage (depuis la racine du dépôt) :
  blender -b -P tools/art/build_defenses.py -- --out art/exports/defenses --renders art/renders/defenses
ou avec le module bpy : python tools/art/build_defenses.py --out ... --renders ...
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
from aether import defenses  # noqa: E402


def args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    p = argparse.ArgumentParser()
    p.add_argument("--out", default="art/exports/defenses")
    p.add_argument("--renders", default="art/renders/defenses")
    p.add_argument("--samples", type=int, default=48)
    p.add_argument("--no-render", action="store_true")
    return p.parse_args(argv)


def tris(objs):
    n = 0
    for o in objs:
        if o.type == "MESH":
            o.data.calc_loop_triangles()
            n += len(o.data.loop_triangles)
    return n


def export(path, root):
    bpy.ops.object.select_all(action="DESELECT")
    for o in [root, *root.children_recursive]:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True,
                              export_yup=True, export_apply=True, export_animations=True,
                              export_animation_mode="NLA_TRACKS", export_anim_single_armature=False,
                              export_force_sampling=True, export_optimize_animation_size=False,
                              export_extras=False, export_cameras=False, export_lights=False)


def setup_render(samples):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.render.resolution_x = sc.render.resolution_y = 1000
    sc.view_settings.view_transform = "AgX" if "AgX" in [i.identifier for i in sc.view_settings.bl_rna.properties["view_transform"].enum_items] else "Filmic"
    w = bpy.data.worlds.new("W")
    sc.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (*common.C("#8FD3E0"), 1)
    bg.inputs[1].default_value = 0.9
    sun = bpy.data.objects.new("Soleil", bpy.data.lights.new("Soleil", "SUN"))
    sun.data.energy = 3.2
    sun.data.angle = math.radians(6)
    sun.rotation_euler = (math.radians(50), math.radians(10), math.radians(-35))
    sc.collection.objects.link(sun)
    m = common._mat("MAT_sol", base=common.C("#7CC860"), rough=1.0)
    bpy.ops.mesh.primitive_circle_add(vertices=64, radius=9, fill_type="NGON", location=(0, 0, 0.0))
    g = bpy.context.active_object
    g.data.materials.append(m)
    return sc


def camera(name, loc, target, lens=50):
    cam = bpy.data.objects.new(name, bpy.data.cameras.new(name))
    bpy.context.scene.collection.objects.link(cam)
    cam.location = loc
    d = Vector(target) - Vector(loc)
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = lens
    return cam


def render(path, cam):
    sc = bpy.context.scene
    sc.camera = cam
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def main():
    a = args()
    os.makedirs(a.out, exist_ok=True)
    os.makedirs(a.renders, exist_ok=True)
    report = {}
    for ident, fn in (("canon", defenses.build_canon), ("canon-chantier", defenses.build_canon_chantier)):
        t0 = time.time()
        common.reset_scene()
        sc = bpy.context.scene
        sc.render.fps = defenses.FPS
        col = common.collection("DEFENSES")
        root = fn(col)
        objs = [root, *root.children_recursive]
        path = os.path.join(a.out, f"{ident}.glb")
        export(path, root)
        dims = [0, 0, 0]
        pts = [o.matrix_world @ Vector(c) for o in objs if o.type == "MESH" and o.name != "SYL_canon_flash" for c in o.bound_box]
        lo = [min(p[i] for p in pts) for i in range(3)]
        hi = [max(p[i] for p in pts) for i in range(3)]
        meta = {
            "id": ident, "type": "defense", "kingdom": "sylvaris", "status": "candidate",
            "units": "meter",
            "pivot": "centre de l'empreinte, au sol (canon au repos vers -Y Blender = +Z glTF)",
            "empreinte_cases": 3, "case_m": 3,
            "dimensions_m": {"x": round(hi[0] - lo[0], 2), "y": round(hi[1] - lo[1], 2), "z": round(hi[2] - lo[2], 2)},
            "triangles": tris(objs),
            "materials": sorted({m.name for o in objs if o.type == "MESH" for m in o.data.materials}),
            "has_COLOR_0": True,
            "nodes": sorted(o.name for o in objs),
            "blender": bpy.app.version_string.split(" ")[0],
            "generator": "tools/art/build_defenses.py",
            "credits": "Modèle original (aucun maillage, texture ni son importé). Inspiration générale : canons ornés de bronze.",
            "seconds": round(time.time() - t0, 1),
            "bytes": os.path.getsize(path),
        }
        if ident == "canon":
            meta["clips"] = {
                "tir": {"frames": 24, "fps": 30, "loop": False,
                        "contenu": "RECUL recule de 0,78 m et relève la gueule ; SYL_canon_flash jaillit (0→1,45→0 en 6 images)"},
                "idle": {"frames": 90, "fps": 30, "loop": True, "contenu": "joyau qui tourne, étendards qui ondulent"},
            }
            meta["noeuds_code"] = {
                "TOURELLE": "rotation autour de l'axe vertical local (lacet)",
                "CANON_PIVOT": "rotation autour de l'axe X local (hausse)",
                "MUZZLE": "position de départ du boulet et des effets ; le fût regarde +Z local glTF",
            }
        with open(os.path.join(a.out, f"{ident}.json"), "w", encoding="utf-8") as f:
            json.dump(meta, f, ensure_ascii=False, indent=2)
        report[ident] = {k: meta[k] for k in ("triangles", "dimensions_m", "materials", "bytes")}
        print("OK", ident, report[ident])
        if a.no_render:
            continue
        setup_render(a.samples)
        cam = camera("iso", (17, -17, 15.5), (0, 0, 1.9), lens=85)
        if ident == "canon":
            sc.frame_set(0)
            render(os.path.join(a.renders, "canon_iso.png"), cam)
            # Pose de tir : tourelle tournée, hausse, image 2 du clip (flamme), fumée de démonstration
            tour = bpy.data.objects["TOURELLE"]
            piv = bpy.data.objects["CANON_PIVOT"]
            tour.rotation_euler = (0, 0, math.radians(-35))
            piv.rotation_euler = (math.radians(-12), 0, 0)
            sc.frame_set(2)
            smoke = common._mat("MAT_fumee", base=common.C("#F2EFE8"), rough=1.0)
            mz = bpy.data.objects["MUZZLE"].matrix_world.translation
            fwd = (bpy.data.objects["MUZZLE"].matrix_world.to_3x3() @ Vector((0, -1, 0))).normalized()
            for i, (d, r) in enumerate([(1.2, 0.5), (2.0, 0.75), (2.9, 0.95), (3.9, 1.1), (1.6, 0.55)]):
                off = Vector(((i % 2 - 0.5) * 0.4, 0, 0.25 * i * 0.3))
                bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=r, location=mz + fwd * d + off)
                p = bpy.context.active_object
                p.data.materials.append(smoke)
                bpy.ops.object.shade_smooth()
            cam2 = camera("tir", (13, -19, 8.5), (-0.5, -3.5, 3.2), lens=55)
            render(os.path.join(a.renders, "canon_tir.png"), cam2)
        else:
            render(os.path.join(a.renders, "canon-chantier_iso.png"), cam)
    print(json.dumps(report, ensure_ascii=False))


if __name__ == "__main__":
    main()

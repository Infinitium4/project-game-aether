"""Génère la Dragonnerie de Sylvaris (niveau 1 + chantier), les œufs de dragon, l'icône HUD et les rendus.

Usage (depuis la racine du dépôt) :
  blender -b -P tools/art/build_dragonnerie.py -- --out art/exports/batiments --eggs art/exports/creatures \
      --renders art/renders/dragonnerie --icons client/src/hud/icons
ou avec le module bpy : python tools/art/build_dragonnerie.py --out ... --renders ...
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
from aether import dragonnerie  # noqa: E402
from aether import defenses  # noqa: E402


def args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    p = argparse.ArgumentParser()
    p.add_argument("--out", default="art/exports/batiments")
    p.add_argument("--renders", default="art/renders/dragonnerie")
    p.add_argument("--eggs", default="art/exports/creatures")
    p.add_argument("--icons", default="")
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
    bpy.ops.mesh.primitive_circle_add(vertices=64, radius=14, fill_type="NGON", location=(0, 0, 0.0))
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
    items = [("dragonnerie", dragonnerie.build_dragonnerie, a.out), ("dragonnerie-chantier", dragonnerie.build_dragonnerie_chantier, a.out)]
    items += [(e, (lambda col, e=e: dragonnerie.build_egg(col, e)), a.eggs) for e in dragonnerie.EGGS]
    for ident, fn, outdir in items:
        os.makedirs(outdir, exist_ok=True)
        t0 = time.time()
        common.reset_scene()
        sc = bpy.context.scene
        sc.render.fps = defenses.FPS
        col = common.collection("DEFENSES")
        root = fn(col)
        objs = [root, *root.children_recursive]
        path = os.path.join(outdir, f"{ident}.glb")
        export(path, root)
        dims = [0, 0, 0]
        pts = [o.matrix_world @ Vector(c) for o in objs if o.type == "MESH" for c in o.bound_box]
        lo = [min(p[i] for p in pts) for i in range(3)]
        hi = [max(p[i] for p in pts) for i in range(3)]
        meta = {
            "id": ident, "type": "prop" if ident.startswith("oeuf") else "building", "kingdom": "sylvaris", "status": "candidate",
            "units": "meter",
            "pivot": "centre de l'empreinte, au sol (porte vers -Y Blender = +Z glTF)",
            "empreinte_cases": 6, "case_m": 3,
            "dimensions_m": {"x": round(hi[0] - lo[0], 2), "y": round(hi[1] - lo[1], 2), "z": round(hi[2] - lo[2], 2)},
            "triangles": tris(objs),
            "materials": sorted({m.name for o in objs if o.type == "MESH" for m in o.data.materials}),
            "has_COLOR_0": True,
            "nodes": sorted(o.name for o in objs),
            "blender": bpy.app.version_string.split(" ")[0],
            "generator": "tools/art/build_dragonnerie.py",
            "credits": "Modèle original (aucun maillage ni texture importé).",
            "seconds": round(time.time() - t0, 1),
            "bytes": os.path.getsize(path),
        }
        if ident.startswith("oeuf"):
            meta["pivot"] = "au sol sous l'œuf"
            del meta["empreinte_cases"], meta["case_m"]
        if ident == "dragonnerie":
            meta["clips"] = {"idle": {"frames": 90, "fps": 30, "loop": True, "contenu": "cristal qui flotte et tourne au-dessus du nid"}}
            meta["noeuds_code"] = {"NID": "où l'œuf est posé et où naît le bébé",
                                   "PERCHOIR_1": "sommet de la tour (dragon adulte posé)",
                                   "PERCHOIR_2": "aire herbeuse au sol (dragon adulte posé)",
                                   "ENVOL": "point d'envol devant la façade"}
        with open(os.path.join(outdir, f"{ident}.json"), "w", encoding="utf-8") as f:
            json.dump(meta, f, ensure_ascii=False, indent=2)
        report[ident] = {k: meta[k] for k in ("triangles", "dimensions_m", "materials", "bytes")}
        print("OK", ident, report[ident])
        if a.no_render:
            continue
        setup_render(a.samples)
        egg = ident.startswith("oeuf")
        cam = camera("iso", (5, -5, 4) if egg else (36, -36, 32), (0, 0, 0.6 if egg else 3.0), lens=60)
        sc.frame_set(0)
        render(os.path.join(a.renders, f"{ident}_iso.png"), cam)
        if ident == "dragonnerie" and a.icons:
            sc.render.film_transparent = True
            sc.render.resolution_x = sc.render.resolution_y = 256
            for o in list(bpy.data.objects):
                if o.type == "MESH" and o.name.startswith("Circle"):
                    o.hide_render = True
            d = Vector((1, -1, 0.85)).normalized() * 40
            render(os.path.join(a.icons, "dragonnerie.png"), camera("icone", tuple(Vector((0.8, 0.8, 2.6)) + d), (0.8, 0.8, 2.6), lens=60))
            sc.render.film_transparent = False
    print(json.dumps(report, ensure_ascii=False))


if __name__ == "__main__":
    main()

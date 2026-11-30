#!/usr/bin/env python
"""Asset de calibration : dimensions, axes et pivots (à vérifier avec Codex dans Babylon.js).

Attendu dans Babylon (glTF Y haut, mètres) :
  - grille 24 x 24 m, damier de 1 m, surface supérieure à y = 0, pivot à l'origine ;
  - barre rouge  : +X sur 10 m ; barre verte : +Y (haut) sur 10 m ; barre bleue : +Z sur 10 m ;
  - personnage de référence : 1,8 m de haut ; cube de 1 m ; mât de 10 m gradué tous les 1 m (anneaux or) ;
  - bloc 8 x 8 x 10 m = gabarit de bâtiment, pivot au centre de l'empreinte au sol ;
  - ancres vides : BUILD_00 (rayon 5,6 m), ANCHOR_test_x4 (x = +4 m).
Usage : python tools/art/calibrate.py [--out DIR]
"""
import argparse
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402
import bmesh  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

from aether import pipeline  # noqa: E402
from aether.common import C, collection, make_object, materials, merge_into, mix, paint, reset_scene, tube  # noqa: E402

RED, GREEN, BLUE = (0.8, 0.05, 0.04), (0.1, 0.65, 0.1), (0.05, 0.2, 0.9)


def box(c, size, color):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((c[0] + v.co.x * size[0], c[1] + v.co.y * size[1], c[2] + v.co.z * size[2]))
    paint(bm, lambda v: color)
    return bm


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))
    args = ap.parse_args()
    reset_scene()
    mats = materials()
    col = collection("EXPORT")
    cm = collection("MESH", col)
    ca = collection("ANCHORS", col)

    # damier 24 x 24 m, épaisseur 0,2 m, face supérieure à z = 0
    g = bmesh.new()
    for i in range(24):
        for j in range(24):
            b = box((i - 11.5, j - 11.5, -0.1), (1, 1, 0.2), mix(C("ivory"), C("rock_light"), 0.55) if (i + j) % 2 else C("ivory"))
            merge_into(g, b)
    make_object("CAL_grid", g, mats["painted"], cm, smooth_angle=0.1)
    ax = bmesh.new()
    merge_into(ax, box((5, 0, 0.15), (10, 0.3, 0.3), RED))
    merge_into(ax, box((0, 0, 5), (0.3, 0.3, 10), GREEN))
    merge_into(ax, box((0, -5, 0.15), (0.3, 10, 0.3), BLUE))   # Blender -Y = glTF +Z
    make_object("CAL_axes", ax, mats["painted"], cm, smooth_angle=0.1)
    ref = bmesh.new()
    merge_into(ref, box((-6, 4, 0.9), (0.5, 0.35, 1.8), C("violet")))       # silhouette 1,8 m
    merge_into(ref, box((-4, 4, 0.5), (1, 1, 1), C("green")))               # cube 1 m
    merge_into(ref, box((6, 6, 5), (0.4, 0.4, 10), C("rock_shadow")))       # mât 10 m
    for k in range(1, 11):
        merge_into(ref, box((6, 6, k - 0.05), (0.7, 0.7, 0.1), C("gold")))  # graduations
    make_object("CAL_scale_refs", ref, mats["painted"], cm, smooth_angle=0.1)
    blk = box((0, 0, 5), (8, 8, 10), C("turq"))
    o = make_object("CAL_building_block_8x8x10", blk, mats["painted"], cm, smooth_angle=0.1)
    blk_o = o
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.3)
    paint(bm, lambda v: C("turq"))
    make_object("CAL_pivot_marker", bm, mats["crystal"], cm)
    for nm, loc, extra in (("BUILD_00", (0, 0, 0.01), {"radius": 5.6}), ("ANCHOR_test_x4", (4, 0, 0), {})):
        e = bpy.data.objects.new(nm, None)
        e.empty_display_type = "ARROWS"
        e.location = loc
        for k, v in extra.items():
            e[k] = v
        ca.objects.link(e)

    objs = [o for o in col.all_objects]
    meshes = [o for o in objs if o.type == "MESH"]
    rep = pipeline.validate(meshes)
    out = {d: os.path.join(args.out, *p) for d, p in {"glb": ("assets", "glb"), "meta": ("assets", "meta"),
                                                        "blend": ("art", "source"), "rend": ("art", "renders", "syl_calibration_v01")}.items()}
    for d in out.values():
        os.makedirs(d, exist_ok=True)
    glb = pipeline.export_glb(os.path.join(out["glb"], "syl_calibration_v01.glb"), objs)
    chk = pipeline.check_glb(glb, rep["triangles_total"])
    mn, mx = pipeline.bbox_world(meshes)
    sc = bpy.context.scene
    pres = collection("PRESENTATION")
    pipeline.setup_world(sc)
    pipeline.add_sun("SUN_key", -105, 46, 4.0, (1.0, 0.92, 0.8), 3.0, pres)
    cam = pipeline.make_camera("CAM_iso", "ortho", -45, 35.264, (mn, mx), 1.4, pres, margin=1.1)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out["blend"], "syl_calibration_v01.blend"))
    r = pipeline.render_views(sc, {"iso": (cam, (1200, 860))}, out["rend"], "syl_calibration_v01", samples=32)
    # vérification des bornes dans le GLB lu (Y haut)
    js = pipeline.read_glb(glb)
    ymax = max(a["max"][1] for a in js["accessors"] if "max" in a and len(a["max"]) == 3 and a.get("type") == "VEC3")
    meta = {"schema_version": pipeline.SCHEMA_VERSION, "id": "syl_calibration_v01", "version": 1,
            "type": "calibration", "units": "meter", "up_axis_gltf": "Y",
            "expected": {"grid_m": [24, 24], "grid_top_y": 0.0, "axes_bars_m": 10, "human_height_m": 1.8,
                         "pole_height_m": 10, "building_block_m": [8, 8, 10], "build_slot_radius_m": 5.6,
                         "anchor_test_gltf": [4.0, 0.0, 0.0]},
            "measured": {"triangles": rep["triangles_total"], "bounds_gltf": {"min": pipeline.to_gltf(mn), "max": pipeline.to_gltf(mx)},
                         "max_y_in_glb_accessors": round(ymax, 3)},
            "anchors": pipeline.collect_anchors(ca), "validation": rep, "glb_check": chk,
            "files": {"blend": "art/source/syl_calibration_v01.blend", "glb": "assets/glb/syl_calibration_v01.glb",
                      "preview": "art/renders/syl_calibration_v01/syl_calibration_v01_iso.png"}}
    with open(os.path.join(out["meta"], "syl_calibration_v01.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2, ensure_ascii=False)
    print(json.dumps({"ok": rep["ok"], "errors": rep["errors"], "tris": rep["triangles_total"],
                      "bounds": meta["measured"]["bounds_gltf"], "ymax": ymax, "empties": chk["empties"]}, indent=1))


if __name__ == "__main__":
    main()

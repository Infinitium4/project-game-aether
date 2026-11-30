#!/usr/bin/env python
"""Pipeline AETHER : génère, valide, exporte et rend une île.

Usage :  python tools/art/build.py <a|b|c> [--no-render] [--samples N] [--out DIR]
Nécessite le module Python `bpy` (Blender >= 4.2).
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

from aether import islands, pipeline  # noqa: E402
from aether.common import collection  # noqa: E402

BUILDERS = {"a": islands.build_a}
if hasattr(islands, "build_b"):
    BUILDERS["b"] = islands.build_b
if hasattr(islands, "build_c"):
    BUILDERS["c"] = islands.build_c

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("island", choices=["a", "b", "c"])
    ap.add_argument("--no-render", action="store_true")
    ap.add_argument("--views", default="iso,side,close,top")
    ap.add_argument("--samples", type=int, default=48)
    ap.add_argument("--out", default=ROOT)
    args = ap.parse_args()
    t0 = time.time()
    res = BUILDERS[args.island]()
    T, name = res["terrain"], res["name"]
    asset_id = f"syl_{name}_v01"
    sc = bpy.context.scene
    export_col = res["col"]
    objs = [o for o in bpy.data.objects if o.name not in ()]
    export_objs = []
    for c in export_col.children_recursive:
        export_objs += list(c.objects)
    export_objs += list(export_col.objects)
    meshes = [o for o in export_objs if o.type == "MESH"]

    # --- validation
    rep = pipeline.validate(meshes, expect_closed=("SYL_island_terrain",))
    # --- bbox et mesures
    mn, mx = pipeline.bbox_world(meshes)
    dims_bl = mx - mn
    # --- export
    out_assets = os.path.join(args.out, "assets", "glb")
    out_meta = os.path.join(args.out, "assets", "meta")
    out_blend = os.path.join(args.out, "art", "source")
    out_rend = os.path.join(args.out, "art", "renders", asset_id)
    for d in (out_assets, out_meta, out_blend, out_rend):
        os.makedirs(d, exist_ok=True)
    glb = pipeline.export_glb(os.path.join(out_assets, asset_id + ".glb"), export_objs)
    chk = pipeline.check_glb(glb, rep["triangles_total"])

    # --- présentation
    pres = collection("PRESENTATION")
    pipeline.setup_world(sc)
    pipeline.add_sun("SUN_key", -105, 46, 4.6, (1.0, 0.9, 0.76), 3.0, pres)
    pipeline.add_sun("SUN_rim", 62, 18, 1.6, (1.0, 0.82, 0.55), 6.0, pres)
    pipeline.add_clouds(pres, 160, mn.z - 38)
    bb = (mn - Vector((0, 0, 14)), mx)
    vc = res["village_center"]
    cams = {}
    cams["iso"] = (pipeline.make_camera("CAM_iso", "ortho", -45, 35.264, bb, 1.4, pres, margin=1.02), (1540, 1100))
    cams["side"] = (pipeline.make_camera("CAM_side", "ortho", -90, 3, bb, 1.4, pres, margin=1.02), (1540, 1100))
    ground = T.top_fn(vc[0], vc[1])
    cams["close"] = (pipeline.make_camera("CAM_close", "persp", -50, 24, bb, 16 / 9, pres,
                                          target=(vc[0], vc[1], ground + 8), lens=34, dist=92), (1600, 900))
    top_bb = (Vector((mn.x, mn.y, 0)), Vector((mx.x, mx.y, 0)))
    cams["top"] = (pipeline.make_camera("CAM_top", "ortho", -90, 89.9, top_bb, 1.0, pres, margin=1.06), (1200, 1200))
    blend_path = os.path.join(out_blend, asset_id + ".blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)

    renders = {}
    if not args.no_render:
        renders = pipeline.render_views(sc, {k: v for k, v in cams.items() if k in args.views.split(',')}, out_rend, asset_id, samples=args.samples)

    # --- LOD (terrain décimé ; flore retirée au LOD2)
    lods = {"lod0": rep["triangles_total"]}
    terr = bpy.data.objects["SYL_island_terrain"]
    for lod, ratio in (("lod1", 0.5), ("lod2", 0.22)):
        md = terr.modifiers.new("lod", "DECIMATE")
        md.ratio = ratio
        sel = [o for o in export_objs if not (lod == "lod2" and o.name == "SYL_flora")]
        bpy.context.view_layer.update()
        lp = pipeline.export_glb(os.path.join(out_assets, f"{asset_id}_{lod}.glb"), sel)
        c = pipeline.check_glb(lp, 0)
        lods[lod] = c["glb_triangles"]
        terr.modifiers.remove(md)

    # --- métadonnées
    anchors = pipeline.collect_anchors(res["col"].children["ANCHORS"])
    gl_dims = [round(dims_bl.x, 2), round(dims_bl.z, 2), round(dims_bl.y, 2)]  # x, y(haut), z
    top_mn, top_mx = pipeline.bbox_world([o for o in meshes if o.name == "SYL_island_terrain"])
    area = islands.buildable_area(T, res["zone"])
    meta = {
        "schema_version": pipeline.SCHEMA_VERSION,
        "contract_status": "PROVISOIRE : docs/ASSET_CONTRACT.md absent du dépôt à la date de génération",
        "id": asset_id, "version": 1, "kingdom": "sylvaris", "type": "island",
        "title": name, "status": "concept_proposal",
        "units": "meter", "up_axis_gltf": "Y", "source_axis_blender": "Z",
        "pivot": "centre du plateau, y=0 = surface de jeu au centre",
        "dimensions_m": {"x": gl_dims[0], "y": gl_dims[1], "z": gl_dims[2]},
        "bounds_gltf": {"min": pipeline.to_gltf(mn), "max": pipeline.to_gltf(mx)},
        "plateau_diameter_m": round(max(top_mx.x - top_mn.x, top_mx.y - top_mn.y), 1),
        "triangles": rep["triangles_total"],
        "triangle_budget": {"min": 30000, "max": 50000, "source": "brief V2, provisoire"},
        "materials": sorted({m for o in rep["objects"] for m in o["materials"]}),
        "material_count": len({m for o in rep["objects"] for m in o["materials"]}),
        "buildable_area_m2_estimate": round(area),
        "stats": res["stats"],
        "anchors": anchors,
        "lod": {**lods, "files": {"lod1": f"assets/glb/{asset_id}_lod1.glb", "lod2": f"assets/glb/{asset_id}_lod2.glb"}},
        "animations": [],
        "textures": "aucune (couleurs de sommet COLOR_0 ; baking prévu pour la version finale)",
        "files": {"blend": f"art/source/{asset_id}.blend", "glb": f"assets/glb/{asset_id}.glb",
                  "renders": {k: f"art/renders/{asset_id}/{os.path.basename(p)}" for k, p in renders.items()}},
        "validation": rep, "glb_check": chk,
        "generator": "tools/art/build.py", "blender": bpy.app.version_string,
    }
    mp = os.path.join(out_meta, asset_id + ".json")
    with open(mp, "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2, ensure_ascii=False)
    print(json.dumps({"id": asset_id, "tris": rep["triangles_total"], "ok": rep["ok"],
                      "errors": rep["errors"], "glb": chk, "dims": gl_dims, "area": round(area),
                      "stats": res["stats"], "seconds": round(time.time() - t0, 1)}, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()

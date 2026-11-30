#!/usr/bin/env python
"""Île finale (proposition A retenue) : géométrie + texture peinte 2048 px + export au format du contrat.

Usage : python tools/art/build_island.py [--out DIR] [--size 2048] [--samples 64] [--no-render]
Produit (chemins du contrat) :
  assets/islands/ile-demonstration.glb / .json      (manifeste du schéma contracts/asset.schema.json)
  art/blender/islands/ile-demonstration.blend
Et hors `assets/` : art/meta, art/renders, art/lods, art/textures.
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

from aether import bake, islands, pipeline  # noqa: E402
from aether.common import collection  # noqa: E402

ID = "ile-demonstration"
STONE = ["SYL_island_terrain", "SYL_crown_spires", "SYL_ruins", "SYL_village_ground", "SYL_tower"]
FOLIAGE = ["SYL_trees", "SYL_flora"]
CRYSTAL = ["SYL_crystals", "SYL_crown_crystals", "SYL_under_crystals"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))
    ap.add_argument("--size", type=int, default=2048)
    ap.add_argument("--samples", type=int, default=64)
    ap.add_argument("--no-render", action="store_true")
    args = ap.parse_args()
    t0 = time.time()
    res = islands.build_a()
    T, ctx = res["terrain"], res["ctx"]
    col = res["col"]
    col_main = ctx["col_main"]
    O = bpy.data.objects
    # --- regroupement : 4 matériaux (pierre peinte, feuillage, cristaux, eau)
    stone = bake.join([O[n] for n in STONE], "SYL_island_stone")
    foliage = bake.join([O[n] for n in FOLIAGE], "SYL_island_foliage")
    crystal = bake.join([O[n] for n in CRYSTAL], "SYL_island_crystals")
    # --- texture peinte
    pipeline.setup_world(bpy.context.scene)
    bake.unwrap(stone)
    image = bake.bake_albedo(stone, size=args.size, name="ile_stone")
    mat = bake.textured_material("MAT_syl_stone_painted", image)
    stone.data.materials.clear()
    stone.data.materials.append(mat)
    bake.strip_color_attributes(stone)
    for o in (foliage,):
        o.data.materials.clear()
        o.data.materials.append(ctx["mats"]["painted"])
    for o in (crystal,):
        o.data.materials.clear()
        o.data.materials.append(ctx["mats"]["crystal"])
        bake.strip_color_attributes(o)
    for o in list(bpy.data.materials):
        if o.users == 0:
            bpy.data.materials.remove(o)
    foliage.data.materials[0].name = "MAT_syl_foliage"

    export_objs = []
    for c in col.children_recursive:
        export_objs += list(c.objects)
    meshes = [o for o in export_objs if o.type == "MESH"]
    rep = pipeline.validate(meshes, expect_closed=("SYL_island_stone",))
    mn, mx = pipeline.bbox_world(meshes)

    out = {k: os.path.join(args.out, *p) for k, p in {
        "glb": ("assets", "islands"), "blend": ("art", "blender", "islands"), "meta": ("art", "meta"),
        "rend": ("art", "renders", ID), "lods": ("art", "lods"), "tex": ("art", "textures")}.items()}
    for d in out.values():
        os.makedirs(d, exist_ok=True)
    image.filepath_raw = os.path.join(out["tex"], ID + "_stone_albedo.png")
    image.file_format = "PNG"
    image.save()
    glb = pipeline.export_glb(os.path.join(out["glb"], ID + ".glb"), export_objs)
    chk = pipeline.check_glb(glb, rep["triangles_total"])
    js = pipeline.read_glb(glb)
    n_mat = len(js.get("materials", []))
    # --- manifeste conforme à contracts/asset.schema.json (champs stricts)
    manifest = {"version": 1, "family": "islands", "id": ID, "triangles": chk["glb_triangles"], "materials": n_mat,
                "blender": bpy.app.version_string, "credits": "Modèle et textures originaux"}
    with open(os.path.join(out["glb"], ID + ".json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    # --- présentation et rendus
    sc = bpy.context.scene
    pres = collection("PRESENTATION")
    pipeline.add_sun("SUN_key", -105, 46, 4.6, (1.0, 0.9, 0.76), 3.0, pres)
    pipeline.add_sun("SUN_rim", 62, 18, 1.6, (1.0, 0.82, 0.55), 6.0, pres)
    pipeline.add_clouds(pres, 160, mn.z - 38)
    bb = (mn - Vector((0, 0, 14)), mx)
    vc = res["village_center"]
    cams = {}
    cams["iso"] = (pipeline.make_camera("CAM_iso", "ortho", -45, 35.264, bb, 1.4, pres, margin=1.02), (1540, 1100))
    cams["side"] = (pipeline.make_camera("CAM_side", "ortho", -90, 3, bb, 1.4, pres, margin=1.02), (1540, 1100))
    g = T.top_fn(vc[0], vc[1])
    cams["close"] = (pipeline.make_camera("CAM_close", "persp", -50, 24, bb, 16 / 9, pres, target=(vc[0], vc[1], g + 8), lens=34, dist=92), (1600, 900))
    top_bb = (Vector((mn.x, mn.y, 0)), Vector((mx.x, mx.y, 0)))
    cams["top"] = (pipeline.make_camera("CAM_top", "ortho", -90, 89.9, top_bb, 1.0, pres, margin=1.06), (1200, 1200))
    cams["crown"] = (pipeline.make_camera("CAM_crown", "persp", 150, 14, bb, 16 / 9, pres, target=(-30, 38, 14), lens=30, dist=170), (1600, 900))
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out["blend"], ID + ".blend"))
    renders = {}
    if not args.no_render:
        renders = pipeline.render_views(sc, cams, out["rend"], ID, samples=args.samples)

    # --- LOD (hors assets/ : le contrôle de livraison impose des paires strictes)
    lods = {"lod0": chk["glb_triangles"]}
    for lod, ratio in (("lod1", 0.5), ("lod2", 0.22)):
        md = stone.modifiers.new("lod", "DECIMATE")
        md.ratio = ratio
        bpy.context.view_layer.update()
        sel = [o for o in export_objs if not (lod == "lod2" and o.name == "SYL_island_foliage")]
        lp = pipeline.export_glb(os.path.join(out["lods"], f"{ID}_{lod}.glb"), sel)
        lods[lod] = pipeline.check_glb(lp, 0)["glb_triangles"]
        stone.modifiers.remove(md)

    anchors = pipeline.collect_anchors(col.children["ANCHORS"])
    area = islands.buildable_area(T, res["zone"])
    dims = mx - mn
    meta = {
        "schema_version": pipeline.SCHEMA_VERSION, "id": ID, "version": 1, "kingdom": "sylvaris",
        "source_proposal": "A - Ile de la Couronne", "status": "candidate",
        "contract": "contracts/ASSET_CONTRACT.md @896dc92", "units": "meter",
        "pivot": "centre du plateau, y=0 au niveau du sol de jeu",
        "dimensions_m": {"x": round(dims.x, 2), "y": round(dims.z, 2), "z": round(dims.y, 2)},
        "bounds_gltf": {"min": pipeline.to_gltf(mn), "max": pipeline.to_gltf(mx)},
        "triangles": chk["glb_triangles"], "materials": js.get("materials", []) and [m.get("name") for m in js["materials"]],
        "textures": [{"name": im.get("name"), "role": "base color", "size_px": args.size} for im in js.get("images", [])],
        "contract_budget": {"triangles_max": 15000, "materials_max": 4, "texture_px_max": 2048,
                            "triangles_ok": chk["glb_triangles"] <= 15000},
        "buildable_area_m2_estimate": round(area), "stats": res["stats"], "anchors": anchors,
        "lod": {**lods, "files": {"lod1": f"art/lods/{ID}_lod1.glb", "lod2": f"art/lods/{ID}_lod2.glb"}},
        "validation": rep, "glb_check": chk, "renders": {k: os.path.relpath(p, args.out) for k, p in renders.items()},
        "generator": "tools/art/build_island.py", "blender": bpy.app.version_string, "seconds": round(time.time() - t0, 1)}
    with open(os.path.join(out["meta"], ID + ".json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2, ensure_ascii=False)
    print(json.dumps({"tris": chk["glb_triangles"], "materials": n_mat, "ok": rep["ok"], "errors": rep["errors"],
                      "warnings": rep["warnings"], "lods": lods, "bytes": chk["bytes"], "images": meta["textures"],
                      "has_COLOR_0": chk["has_COLOR_0"], "dims": meta["dimensions_m"], "seconds": meta["seconds"]},
                     indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()

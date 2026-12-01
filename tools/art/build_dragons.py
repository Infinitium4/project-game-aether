"""Met aux normes du jeu les deux dragons fournis par Nils (rouge et vert) pour la Dragonnerie.

Usage (depuis la racine du dépôt, module bpy 5.3 ou Blender 5.3) :
  python tools/art/build_dragons.py -- --red chemin/reddrag-textured.glb --green chemin/grendrag-textured.glb \
      --out art/exports/creatures

Ce que fait le script (les fichiers source ne sont pas modifiés) :
  - garde le seul maillage du dragon (retire les objets parasites), redresse le modèle (il était couché :
    -90° autour de X), le met à l'échelle du jeu (1 unité = 1 m, même ECHELLE pour les deux),
    pivot au sol sous le corps, tête vers -Y Blender (= +Z glTF) comme les autres modèles ;
  - ne garde que les clips utiles, renommés en français : idle, marche, vol, vol_surplace, decollage,
    atterrissage, attaque, rugir (ordre et noms identiques pour les deux dragons) ;
  - nouveau matériau unique, double face, texture JPEG 512 px (au lieu de PNG) ;
  - écrit un manifeste JSON (triangles, os, clips, octets).
"""
import argparse
import json
import math
import os
import sys

import bpy
from mathutils import Vector

ECHELLE = 0.024      # m par unité d'origine, la même pour les deux dragons (tailles relatives gardées)

CLIPS = {
    # nom dans le jeu : suffixe du clip d'origine
    "idle": "idle1",
    "marche": "walk1",
    "vol": "fly1",
    "vol_surplace": "flyidle1",
    "decollage": "takeoff1",
    "atterrissage": "land1",
    "attaque": "attack1",
    "rugir": "taunt1",
}


def args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    p = argparse.ArgumentParser()
    p.add_argument("--red", required=True)
    p.add_argument("--green", required=True)
    p.add_argument("--out", default="art/exports/creatures")
    p.add_argument("--tex", type=int, default=512)
    return p.parse_args(argv)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)


def bounds(mesh, action, arm, step=6):
    arm.animation_data.action = action
    lo, hi = Vector((1e9,) * 3), Vector((-1e9,) * 3)
    a, b = (int(x) for x in action.frame_range)
    for f in range(a, b + 1, step):
        bpy.context.scene.frame_set(f)
        dg = bpy.context.evaluated_depsgraph_get()
        ev = mesh.evaluated_get(dg)
        me = ev.to_mesh()
        for v in me.vertices:
            p = mesh.matrix_world @ v.co
            lo = Vector(map(min, lo, p))
            hi = Vector(map(max, hi, p))
        ev.to_mesh_clear()
    return lo, hi


def build(src, ident, label, out, tex):
    reset()
    bpy.ops.import_scene.gltf(filepath=src)
    sc = bpy.context.scene
    sc.render.fps = 24
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    meshes = sorted((o for o in bpy.data.objects if o.type == "MESH"), key=lambda o: len(o.data.vertices))
    mesh = meshes[-1]
    for o in meshes[:-1]:
        bpy.data.objects.remove(o)
    for o in list(bpy.data.objects):
        if o not in (arm, mesh) and o.type not in ("ARMATURE",) and o.parent is None and o.type == "EMPTY" and not o.children:
            bpy.data.objects.remove(o)

    # Ombrage lisse (le fichier d'origine n'a pas de normales : sans ça chaque face est séparée, 3× plus de sommets)
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(mesh.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bm.to_mesh(mesh.data)
    bm.free()
    for poly in mesh.data.polygons:
        poly.use_smooth = True

    # Clips : garder et renommer
    keep = {}
    for new, suffix in CLIPS.items():
        act = next((a for a in bpy.data.actions if a.name.endswith("_" + suffix)), None)
        if act is None:
            raise SystemExit(f"{ident} : clip {suffix} introuvable")
        keep[new] = act
    for a in list(bpy.data.actions):
        if a not in keep.values():
            bpy.data.actions.remove(a)
    for new, a in keep.items():
        a.name = new
        a.use_fake_user = True

    # Redresser + échelle
    arm.rotation_mode = "XYZ"
    arm.rotation_euler = (math.radians(-90), 0, 0)
    arm.scale = (1, 1, 1)
    arm.location = (0, 0, 0)
    if not arm.animation_data:
        arm.animation_data_create()
    s = ECHELLE
    arm.scale = (s, s, s)
    bpy.context.view_layer.update()
    lo, hi = bounds(mesh, keep["idle"], arm)
    arm.location = (-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z)
    bpy.context.view_layer.update()
    lo, hi = bounds(mesh, keep["idle"], arm)
    flo, fhi = bounds(mesh, keep["vol_surplace"], arm)

    # Matériau neuf, texture allégée en JPEG
    img = max((i for i in bpy.data.images if i.size[0] > 0), key=lambda i: i.size[0])
    img.scale(tex, tex)
    img.name = f"{ident}_couleur"
    mat = bpy.data.materials.new(f"MAT_{ident}")
    mat.use_backface_culling = False
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    t = nt.nodes.new("ShaderNodeTexImage")
    t.image = img
    nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.75
    bsdf.inputs["Metallic"].default_value = 0.0
    mesh.data.materials.clear()
    mesh.data.materials.append(mat)
    mesh.name = f"{ident}_corps"
    arm.name = ident.upper().replace("-", "_")

    # Pose de repos au début du clip idle
    arm.animation_data.action = keep["idle"]
    sc.frame_set(0)

    path = os.path.join(out, f"{ident}.glb")
    bpy.ops.object.select_all(action="DESELECT")
    arm.select_set(True)
    mesh.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_yup=True,
        export_animations=True, export_animation_mode="ACTIONS", export_force_sampling=True, export_optimize_animation_size=True,
        export_image_format="JPEG", export_jpeg_quality=82, export_skins=True,
        export_extras=False, export_cameras=False, export_lights=False, export_def_bones=False,
    )
    mesh.data.calc_loop_triangles()
    meta = {
        "id": ident, "type": "creature", "label": label, "units": "meter",
        "pivot": "au sol sous le corps (clip idle), tête vers -Y Blender = +Z glTF",
        "taille_repos_m": {k: round(hi[i] - lo[i], 2) for i, k in enumerate("xyz")},
        "taille_vol_m": {k: round(fhi[i] - flo[i], 2) for i, k in enumerate("xyz")},
        "echelle_appliquee": round(s, 5),
        "triangles": len(mesh.data.loop_triangles),
        "os": len(arm.data.bones),
        "clips": {k: {"images": int(a.frame_range[1] - a.frame_range[0]) + 1, "fps": 24} for k, a in keep.items()},
        "texture": f"{tex}x{tex} JPEG",
        "blender": bpy.app.version_string.split(" ")[0],
        "generator": "tools/art/build_dragons.py",
        "credits": "Modèle et animations fournis par Nils (libres de droits d'après lui) ; voir CREDITS.md.",
        "bytes": os.path.getsize(path),
    }
    with open(os.path.join(out, f"{ident}.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)
    print("OK", ident, json.dumps(meta, ensure_ascii=False))


def main():
    a = args()
    os.makedirs(a.out, exist_ok=True)
    build(os.path.abspath(a.red), "dragon-rouge", "Dragon rouge", a.out, a.tex)
    build(os.path.abspath(a.green), "dragon-vert", "Dragon vert", a.out, a.tex)


if __name__ == "__main__":
    main()

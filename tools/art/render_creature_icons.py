"""Icônes HUD (256 px, fond transparent) des créatures de la Dragonnerie, rendues depuis leurs GLB.

Usage : python tools/art/render_creature_icons.py -- --models art/exports/creatures --icons client/src/hud/icons
"""
import argparse
import math
import os
import sys

import bpy
from mathutils import Vector


def args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    p = argparse.ArgumentParser()
    p.add_argument("--models", default="art/exports/creatures")
    p.add_argument("--icons", default="client/src/hud/icons")
    p.add_argument("--ids", default="dragon-rouge,dragon-vert")
    p.add_argument("--clip", default="vol_surplace")
    return p.parse_args(argv)


def main():
    a = args()
    for ident in a.ids.split(","):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        for o in list(bpy.data.objects):
            bpy.data.objects.remove(o)
        bpy.ops.import_scene.gltf(filepath=os.path.join(a.models, f"{ident}.glb"))
        arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
        mesh = next(o for o in bpy.data.objects if o.type == "MESH")
        act = bpy.data.actions.get(a.clip)
        if act:
            arm.animation_data.action = act
        sc = bpy.context.scene
        sc.frame_set(8)
        sc.render.engine = "CYCLES"
        sc.cycles.device = "CPU"
        sc.cycles.samples = 32
        sc.render.film_transparent = True
        sc.render.resolution_x = sc.render.resolution_y = 512
        w = bpy.data.worlds.new("W")
        sc.world = w
        w.color = (1.2, 1.25, 1.35)
        sun = bpy.data.objects.new("Soleil", bpy.data.lights.new("Soleil", "SUN"))
        sun.data.energy = 4
        sc.collection.objects.link(sun)
        dg = bpy.context.evaluated_depsgraph_get()
        ev = mesh.evaluated_get(dg)
        me = ev.to_mesh()
        pts = [mesh.matrix_world @ v.co for v in me.vertices]
        ev.to_mesh_clear()
        lo = Vector([min(p[i] for p in pts) for i in range(3)])
        hi = Vector([max(p[i] for p in pts) for i in range(3)])
        ctr = (lo + hi) / 2
        size = max(hi - lo)
        cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
        sc.collection.objects.link(cam)
        cam.data.type = "ORTHO"
        cam.data.ortho_scale = size * 1.05
        d = Vector((0.9, -1.0, 0.55)).normalized()
        cam.location = ctr + d * size * 3
        cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
        sc.camera = cam
        # Soleil dans le dos de la caméra, un peu au-dessus : le dragon est éclairé de face.
        sun.rotation_euler = (-(d + Vector((0.3, 0, 0.8))).normalized()).to_track_quat("-Z", "Y").to_euler()
        sc.render.filepath = os.path.join(a.icons, f"{ident}.png")
        bpy.ops.render.render(write_still=True)
        # Recadrage sur le dragon (bord transparent retiré), 256 px avec une petite marge.
        try:
            from PIL import Image
            im = Image.open(sc.render.filepath)
            box = im.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox()
            if box:
                im = im.crop(box)
                side = int(max(im.size) * 1.08)
                sq = Image.new("RGBA", (side, side), (0, 0, 0, 0))
                sq.paste(im, ((side - im.size[0]) // 2, (side - im.size[1]) // 2))
                sq.resize((256, 256), Image.LANCZOS).save(sc.render.filepath)
        except ImportError:
            pass
        print("OK", sc.render.filepath)


if __name__ == "__main__":
    main()

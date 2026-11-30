"""Texture peinte : dépliage UV + baking (couleur de sommet peinte + occlusion ambiante) -> PNG incorporé au GLB.

Les couleurs de sommet viennent des fonctions de peinture de la bible (terrain.py, props.py). Le baking les
convertit en une texture sRGB 2048 px compatible glTF/Babylon (aucun nodes procédural dans l'export).
"""
import math

import bmesh
import bpy
import numpy as np


def join(objs, name):
    objs = [o for o in objs if o]
    act = objs[0]
    with bpy.context.temp_override(active_object=act, selected_editable_objects=objs, selected_objects=objs):
        bpy.ops.object.join()
    act.name = name
    act.data.name = name
    return act


def unwrap(obj, angle_deg=66.0, margin=0.004):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    me = obj.data
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    me.uv_layers.new(name="UVMap")
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle_deg), island_margin=margin, area_weight=0.6)
    bpy.ops.object.mode_set(mode="OBJECT")


def _bake_material(obj, image, painted=True):
    m = bpy.data.materials.new("BAKE_tmp")
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    img = nt.nodes.new("ShaderNodeTexImage")
    img.image = image
    if painted:
        col = nt.nodes.new("ShaderNodeVertexColor")
        col.layer_name = "Col"
        # grain peint : bruit fin (coups de pinceau) + patchs de teinte (grande échelle)
        tc = nt.nodes.new("ShaderNodeTexCoord")
        fine = nt.nodes.new("ShaderNodeTexNoise")
        fine.inputs["Scale"].default_value = 1.4
        fine.inputs["Detail"].default_value = 9.0
        fine.inputs["Distortion"].default_value = 0.8
        patch = nt.nodes.new("ShaderNodeTexNoise")
        patch.inputs["Scale"].default_value = 0.09
        patch.inputs["Detail"].default_value = 3.0
        for n in (fine, patch):
            nt.links.new(tc.outputs["Object"], n.inputs["Vector"])
        mix1 = nt.nodes.new("ShaderNodeMix")
        mix1.data_type = "RGBA"
        mix1.blend_type = "OVERLAY"
        mix1.inputs["Factor"].default_value = 0.42
        nt.links.new(col.outputs["Color"], mix1.inputs["A"])
        nt.links.new(fine.outputs["Color"], mix1.inputs["B"])
        mix2 = nt.nodes.new("ShaderNodeMix")
        mix2.data_type = "RGBA"
        mix2.blend_type = "SOFT_LIGHT"
        mix2.inputs["Factor"].default_value = 0.35
        nt.links.new(mix1.outputs["Result"], mix2.inputs["A"])
        nt.links.new(patch.outputs["Color"], mix2.inputs["B"])
        nt.links.new(mix2.outputs["Result"], em.inputs["Color"])
    else:
        em.inputs["Color"].default_value = (1, 1, 1, 1)
    nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
    nt.nodes.active = img
    img.select = True
    obj.data.materials.clear()
    obj.data.materials.append(m)
    return m


def _read(img):
    w, h = img.size
    a = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(h, w, 4)


def _srgb(l):
    return np.where(l <= 0.0031308, l * 12.92, 1.055 * np.power(np.maximum(l, 1e-8), 1 / 2.4) - 0.055)


def bake_albedo(obj, size=2048, name="ile_stone", ao_samples=48, ao_distance=14.0, ao_strength=0.5, margin=8):
    """Retourne l'image finale (sRGB, empaquetée) = couleur peinte x (1 - strength*(1-AO))."""
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    col_img = bpy.data.images.new(name + "_col", size, size, alpha=False, float_buffer=True)
    ao_img = bpy.data.images.new(name + "_ao", size, size, alpha=False, float_buffer=True)
    # 1) couleur
    sc.cycles.samples = 1
    _bake_material(obj, col_img, painted=True)
    bpy.ops.object.bake(type="EMIT", margin=margin, margin_type="EXTEND", use_clear=True)
    # 2) occlusion ambiante
    sc.cycles.samples = ao_samples
    sc.world.light_settings.distance = ao_distance if sc.world else 10
    _bake_material(obj, ao_img, painted=False)
    bpy.ops.object.bake(type="AO", margin=margin, margin_type="EXTEND", use_clear=True)
    c = _read(col_img)[..., :3]
    ao = _read(ao_img)[..., :1]
    lin = np.clip(c * (1.0 - ao_strength * (1.0 - ao)), 0.0, 1.0)
    out = np.concatenate([_srgb(lin), np.ones_like(lin[..., :1])], axis=-1).astype(np.float32)
    final = bpy.data.images.new(name + "_albedo", size, size, alpha=False)
    final.colorspace_settings.name = "sRGB"
    final.pixels.foreach_set(out.ravel())
    final.pack()
    bpy.data.images.remove(col_img)
    bpy.data.images.remove(ao_img)
    return final


def textured_material(name, image, rough=0.88):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = 0.0
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = image
    tex.interpolation = "Linear"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    return m


def strip_color_attributes(obj):
    me = obj.data
    for a in list(me.color_attributes):
        me.color_attributes.remove(a)

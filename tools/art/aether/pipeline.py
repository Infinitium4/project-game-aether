"""Scène de présentation, rendus, validation, export GLB et métadonnées."""
import json
import math
import os
import random
import struct

import bmesh
import bpy
from mathutils import Vector

from .common import C, blob, collection, fbm, hexc, merge_into, mix, paint, make_object, tri_count

SCHEMA_VERSION = "0.1-provisional"


# ---------------------------------------------------------------- présentation
def setup_world(sc):
    w = bpy.data.worlds.new("AETHER_sky")
    sc.world = w
    w.use_nodes = True
    nt = w.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputWorld")
    mixn = nt.nodes.new("ShaderNodeMixShader")
    cam = nt.nodes.new("ShaderNodeLightPath")
    bg_cam = nt.nodes.new("ShaderNodeBackground")
    bg_light = nt.nodes.new("ShaderNodeBackground")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    nt.links.new(tc.outputs["Window"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["Y"], ramp.inputs["Fac"])
    e = ramp.color_ramp.elements
    e[0].position, e[0].color = 0.0, (*hexc("#F7E3BC"), 1)
    e[1].position, e[1].color = 1.0, (*hexc("#58B9CF"), 1)
    mid = e.new(0.55)
    mid.color = (*hexc("#A8DDDC"), 1)
    nt.links.new(ramp.outputs["Color"], bg_cam.inputs["Color"])
    bg_cam.inputs["Strength"].default_value = 1.0
    bg_light.inputs["Color"].default_value = (*hexc("#CDEBEA"), 1)
    bg_light.inputs["Strength"].default_value = 1.5
    nt.links.new(cam.outputs["Is Camera Ray"], mixn.inputs["Fac"])
    nt.links.new(bg_light.outputs["Background"], mixn.inputs[1])
    nt.links.new(bg_cam.outputs["Background"], mixn.inputs[2])
    nt.links.new(mixn.outputs["Shader"], out.inputs["Surface"])


def add_sun(name, az_deg, el_deg, strength, color, angle_deg, col):
    az, el = math.radians(az_deg), math.radians(el_deg)
    d = Vector((math.cos(el) * math.cos(az), math.cos(el) * math.sin(az), math.sin(el)))
    ld = bpy.data.lights.new(name, "SUN")
    ld.energy, ld.color, ld.angle = strength, color, math.radians(angle_deg)
    o = bpy.data.objects.new(name, ld)
    o.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    col.objects.link(o)
    return o


def add_clouds(col, radius, z0, seed=7):
    r = random.Random(seed)
    mat = bpy.data.materials.new("MAT_cloud")
    mat.use_nodes = True
    b = mat.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0.97, 0.95, 0.92, 1)
    b.inputs["Roughness"].default_value = 1.0
    b.inputs["Emission Color"].default_value = (1.0, 0.93, 0.82, 1)
    b.inputs["Emission Strength"].default_value = 0.22
    bm = bmesh.new()
    for _ in range(14):
        ang, d = r.uniform(0, 6.28), radius * math.sqrt(r.uniform(0.02, 1.0))
        cx, cy = math.cos(ang) * d, math.sin(ang) * d
        cz = z0 + r.uniform(-30, 12)
        for _ in range(r.randint(9, 14)):
            rad = r.uniform(7, 15)
            merge_into(bm, blob((cx + r.uniform(-24, 24), cy + r.uniform(-24, 24), cz + r.uniform(-3, 5)),
                                (rad * 1.5, rad * 1.5, rad * 0.5), subdiv=3, amp=0.07,
                                seed=r.randint(0, 99)))
    obj = make_object("PRES_clouds", bm, mat, col)
    obj["presentation_only"] = True
    return obj


def bbox_world(objs):
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    dg = bpy.context.evaluated_depsgraph_get()
    for o in objs:
        if o.type != "MESH":
            continue
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            mn = Vector((min(mn[i], w[i]) for i in range(3)))
            mx = Vector((max(mx[i], w[i]) for i in range(3)))
    return mn, mx


def make_camera(name, kind, az_deg, el_deg, bb, aspect, col, target=None, lens=35.0, dist=None,
                margin=1.08):
    mn, mx = bb
    ctr = (mn + mx) / 2 if target is None else Vector(target)
    az, el = math.radians(az_deg), math.radians(el_deg)
    d = Vector((math.cos(el) * math.cos(az), math.cos(el) * math.sin(az), math.sin(el)))
    cd = bpy.data.cameras.new(name)
    o = bpy.data.objects.new(name, cd)
    col.objects.link(o)
    quat = (-d).to_track_quat("-Z", "Y")
    if abs(d.z) > 0.999:
        quat = (-d).to_track_quat("-Z", "Y")
    o.rotation_euler = quat.to_euler()
    right = quat @ Vector((1, 0, 0))
    up = quat @ Vector((0, 1, 0))
    if kind == "ortho":
        cd.type = "ORTHO"
        corners = [Vector((x, y, z)) for x in (mn.x, mx.x) for y in (mn.y, mx.y) for z in (mn.z, mx.z)]
        xs = [c.dot(right) for c in corners]
        ys = [c.dot(up) for c in corners]
        wspan, hspan = max(xs) - min(xs), max(ys) - min(ys)
        cx, cy = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
        cd.ortho_scale = max(wspan, hspan * aspect) * margin
        o.location = right * cx + up * cy + d * 600.0
        cd.clip_start, cd.clip_end = 1.0, 2000.0
    else:
        cd.type = "PERSP"
        cd.lens = lens
        o.location = ctr + d * (dist or 80.0)
        cd.clip_start, cd.clip_end = 0.5, 3000.0
    return o


def configure_render(sc, w, h, samples):
    sc.render.engine = "CYCLES"
    cy = sc.cycles
    cy.device = "CPU"
    cy.samples = samples
    cy.use_denoising = True
    try:
        cy.denoiser = "OPENIMAGEDENOISE"
    except Exception:
        pass
    sc.render.resolution_x, sc.render.resolution_y = w, h
    sc.render.resolution_percentage = 100
    sc.view_settings.view_transform = "Standard"
    try:
        sc.view_settings.look = "None"
    except Exception:
        pass
    sc.render.image_settings.file_format = "PNG"
    sc.render.film_transparent = False


def render_views(sc, cams, outdir, prefix, samples=48):
    os.makedirs(outdir, exist_ok=True)
    paths = {}
    for key, (cam, (w, h)) in cams.items():
        configure_render(sc, w, h, samples)
        sc.camera = cam
        p = os.path.join(outdir, f"{prefix}_{key}.png")
        sc.render.filepath = p
        bpy.ops.render.render(write_still=True)
        paths[key] = p
    return paths


# ---------------------------------------------------------------- validation
def validate(objs, expect_closed=()):
    report = {"objects": [], "errors": [], "warnings": []}
    dg = bpy.context.evaluated_depsgraph_get()
    total = 0
    for o in objs:
        if o.type != "MESH":
            continue
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        bm = bmesh.new()
        bm.from_mesh(me)
        bm.edges.ensure_lookup_table()
        nm = sum(1 for e in bm.edges if len(e.link_faces) != 2)
        loose = sum(1 for v in bm.verts if not v.link_edges)
        degen = sum(1 for f in bm.faces if f.calc_area() < 1e-7)
        tris = sum(len(f.verts) - 2 for f in bm.faces)
        vol = 0.0
        for f in bm.faces:
            vs = [v.co for v in f.verts]
            for i in range(1, len(vs) - 1):
                vol += vs[0].dot(vs[i].cross(vs[i + 1])) / 6.0
        has_col = "Col" in me.color_attributes
        has_uv = len(me.uv_layers) > 0
        sc_ok = all(abs(s - 1) < 1e-6 for s in o.scale) and all(abs(r) < 1e-6 for r in o.rotation_euler)
        info = {"name": o.name, "triangles": tris, "vertices": len(bm.verts),
                "open_or_nonmanifold_edges": nm, "loose_vertices": loose,
                "degenerate_faces": degen, "signed_volume": round(vol, 1),
                "vertex_colors": has_col, "uv": has_uv, "transforms_applied": sc_ok,
                "materials": [m.name for m in o.data.materials]}
        report["objects"].append(info)
        total += tris
        if loose:
            report["errors"].append(f"{o.name}: {loose} sommets isolés")
        if degen:
            report["errors"].append(f"{o.name}: {degen} faces dégénérées")
        if o.name in expect_closed and vol <= 0:
            report["errors"].append(f"{o.name}: normales inversées (volume signé <= 0)")
        elif nm:
            report["warnings"].append(f"{o.name}: {nm} arêtes ouvertes (acceptable pour props/cascades)")
        if not has_col and not any(k in m.name for k in ("crystal", "water", "stone") for m in o.data.materials):
            report["warnings"].append(f"{o.name}: pas de couleur de sommet")
        if not sc_ok:
            report["errors"].append(f"{o.name}: transformations non appliquées")
        bm.free()
        ev.to_mesh_clear()
    report["triangles_total"] = total
    report["ok"] = not report["errors"]
    return report


# ---------------------------------------------------------------- export
def export_glb(path, objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
    kw = dict(filepath=path, export_format="GLB", use_selection=True, export_apply=True,
              export_yup=True, export_cameras=False, export_lights=False,
              export_materials="EXPORT", export_extras=True, export_animations=False)
    if "export_vertex_color" in props:
        kw["export_vertex_color"] = "ACTIVE"
    if "export_active_vertex_color_when_no_material" in props:
        kw["export_active_vertex_color_when_no_material"] = True
    bpy.ops.export_scene.gltf(**kw)
    return path


def read_glb(path):
    with open(path, "rb") as f:
        magic, ver, length = struct.unpack("<4sII", f.read(12))
        clen, ctype = struct.unpack("<II", f.read(8))
        js = json.loads(f.read(clen))
    return js


def check_glb(path, expect_tris):
    js = read_glb(path)
    acc = js["accessors"]
    tris, has_col = 0, False
    for m in js.get("meshes", []):
        for p in m["primitives"]:
            if "indices" in p:
                tris += acc[p["indices"]]["count"] // 3
            if "COLOR_0" in p["attributes"]:
                has_col = True
    nodes = js.get("nodes", [])
    return {"file": os.path.basename(path), "bytes": os.path.getsize(path),
            "glb_triangles": tris, "expected_triangles": expect_tris,
            "triangles_match": abs(tris - expect_tris) <= max(8, expect_tris * 0.002),
            "has_COLOR_0": has_col, "nodes": len(nodes),
            "materials": [m.get("name") for m in js.get("materials", [])],
            "empties": [n["name"] for n in nodes if "mesh" not in n and n["name"].startswith(("ANCHOR", "BUILD"))],
            "asset_generator": js.get("asset", {}).get("generator")}


# ---------------------------------------------------------------- métadonnées
def to_gltf(v):
    """Blender (x, y, z) Z-up -> glTF (x, z, -y) Y-up."""
    return [round(v[0], 3), round(v[2], 3), round(-v[1], 3)]


def collect_anchors(col):
    out = {"build_slots": [], "waterfall_anchors": [], "other": []}
    for o in col.objects:
        if o.type != "EMPTY":
            continue
        item = {"id": o.name, "position_gltf": to_gltf(o.location)}
        for k in ("radius", "flow_dir", "width", "drop"):
            if k in o:
                v = o[k]
                item[k] = list(v) if hasattr(v, "__len__") else v
        if o.name.startswith("BUILD"):
            out["build_slots"].append(item)
        elif o.name.startswith("ANCHOR_waterfall"):
            out["waterfall_anchors"].append(item)
        else:
            out["other"].append(item)
    return out

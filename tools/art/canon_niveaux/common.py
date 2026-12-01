import bpy, mathutils, math
from mathutils import Vector

def anc(o, name):
    p = o
    while p:
        if p.name == name: return True
        p = p.parent
    return False

def bbox(objs):
    mn = Vector((1e9,)*3); mx = -mn
    for o in objs:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            mn = Vector(map(min, mn, w)); mx = Vector(map(max, mx, w))
    return mn, mx

def tris(objs):
    return sum(sum(len(p.vertices)-2 for p in o.data.polygons) for o in objs if o.type == 'MESH')

def flatten(objs):
    """Single-user, unparent keeping world transform, apply transforms."""
    for o in objs:
        if o.data.users > 1: o.data = o.data.copy()
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

def join(objs, name):
    objs = [o for o in objs if o.type == 'MESH']
    flatten(objs)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name; o.data.name = name
    # origine au centre du monde
    return o

def merge_close(o, dist=0.0005):
    import bmesh
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)
    bm.to_mesh(o.data); bm.free()

def decimate(o, target):
    t = tris([o])
    if t <= target: return t
    merge_close(o)
    m = o.modifiers.new('plan', 'DECIMATE'); m.decimate_type = 'DISSOLVE'; m.angle_limit = math.radians(2); m.delimit = {'MATERIAL', 'UV'}
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.modifier_apply(modifier='plan')
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.quads_convert_to_tris(); bpy.ops.object.mode_set(mode='OBJECT')
    t = tris([o])
    if t > target:
        m = o.modifiers.new('col', 'DECIMATE'); m.ratio = target / t; m.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier='col')
    return tris([o])

def empty(name, loc, parent=None):
    e = bpy.data.objects.new(name, None); bpy.context.scene.collection.objects.link(e)
    e.empty_display_size = 0.3
    e.location = loc
    if parent: set_parent(e, parent)
    return e

def set_parent(child, parent):
    mw = child.matrix_world.copy()
    child.parent = parent
    child.matrix_parent_inverse = parent.matrix_world.inverted()
    bpy.context.view_layer.update()

def simplify_materials(tex_size=256, keep_base=True):
    """Garde la couleur de base (texture réduite), retire normal/métal-rugosité, valeurs fixes."""
    for m in bpy.data.materials:
        if not m.use_nodes: continue
        nt = m.node_tree
        bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if not bsdf: continue
        base_link = bsdf.inputs['Base Color'].links
        keep = set()
        stack = [l.from_node for l in base_link] if keep_base else []
        while stack:
            n = stack.pop()
            if n.name in keep: continue
            keep.add(n.name)
            for i in n.inputs:
                for l in i.links: stack.append(l.from_node)
        for n in list(nt.nodes):
            if n.type in ('TEX_IMAGE', 'NORMAL_MAP', 'SEPARATE_COLOR', 'SEPARATE_RGB', 'MAPPING', 'UVMAP') and n.name not in keep:
                nt.nodes.remove(n)
        for k in ('Normal',):
            for l in list(bsdf.inputs[k].links): nt.links.remove(l)
        for k in ('Metallic', 'Roughness'):
            for l in list(bsdf.inputs[k].links): nt.links.remove(l)
        bsdf.inputs['Metallic'].default_value = min(bsdf.inputs['Metallic'].default_value, 0.25)  # jeu lumineux : métal moins sombre
        bsdf.inputs['Roughness'].default_value = max(0.45, bsdf.inputs['Roughness'].default_value)
    for img in bpy.data.images:
        if img.users == 0 or img.size[0] == 0: continue
        w, h = img.size
        s = min(1.0, tex_size / max(w, h))
        if s < 1: img.scale(max(8, int(w*s)), max(8, int(h*s)))
        img.pack()

def export(path, anims=True):
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_apply=True,
        export_animations=anims, export_animation_mode='NLA_TRACKS', export_image_format='JPEG', export_jpeg_quality=80,
        export_extras=True, export_cameras=False, export_lights=False, use_selection=False)

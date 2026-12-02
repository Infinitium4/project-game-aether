# Convertit « naval_artillery.glb » (Sketchfab, mishdanil, CC-BY 4.0) pour le niveau 10 du canon.
# Usage : python -I convert_artillerie.py <naval_artillery.glb> <canon-artillerie.glb>
# Résultat : 140 600 -> ~12 500 triangles, nœuds TOURELLE / CANON_PIVOT / RECUL / MUZZLE..MUZZLE_4, clip « tir ».
import bpy, sys, math, os
sys.path.insert(0, os.path.dirname(__file__))
from common import *
src, out = sys.argv[sys.argv.index('--')+1:][:2] if '--' in sys.argv else sys.argv[1:3]
SCALE = 0.9
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
sc = bpy.context.scene
bpy.context.view_layer.update()
meshes = [o for o in sc.objects if o.type == 'MESH']
# Bouches : extrémités des tubes (sommets les plus en avant, regroupés par position x/z)
tipobj = [o for o in meshes if o.name.startswith('Cylinder.035')][0]
pts = [tipobj.matrix_world @ v.co for v in tipobj.data.vertices]
ymin = min(p.y for p in pts)
front = [p for p in pts if p.y < ymin + 0.05]
clusters = []
for p in front:
    for c in clusters:
        if abs(c[0].x - p.x) < 0.25 and abs(c[0].z - p.z) < 0.25: c.append(p); break
    else: clusters.append([p])
muzzles = [Vector((sum(q.x for q in c)/len(c), ymin - 0.05, sum(q.z for q in c)/len(c))) for c in clusters]
muzzles.sort(key=lambda v: (-v.z, v.x))
print('MUZZLES', [tuple(round(x, 2) for x in m) for m in muzzles])
# Petits détails invisibles à la distance de jeu : retirés.
removed = 0
for o in list(meshes):
    mn, mx = bbox([o])
    if (mx - mn).length < 0.15 or any(m and m.name == 'orange_emission' and (mx-mn).length < 0.4 for m in o.data.materials):
        removed += tris([o]); bpy.data.objects.remove(o)
print('removed tris', removed)
meshes = [o for o in sc.objects if o.type == 'MESH']
groups = {'base': [], 'yaw': [], 'pitch': []}
for o in meshes:
    mn, mx = bbox([o])
    if mx.z <= 3.4: groups['base'].append(o)
    elif mn.y < -0.9 and mn.z > 5.3 and mx.x < 1.8 and mn.x > -1.8: groups['pitch'].append(o)
    else: groups['yaw'].append(o)
print('before', {k: tris(v) for k, v in groups.items()})
bmn, bmx = bbox(groups['base'])
cx, cy, z0 = (bmn.x + bmx.x) / 2, (bmn.y + bmx.y) / 2, bmn.z
J = {k: join(v, n) for (k, v), n in zip(groups.items(), ['NAV_socle', 'NAV_tourelle', 'NAV_canons'])}
for o in list(sc.objects):
    if o.type == 'EMPTY': bpy.data.objects.remove(o)
budget = {'base': 2200, 'yaw': 6500, 'pitch': 3800}
for k, o in J.items(): print(k, decimate(o, budget[k]))
# Recentrer (axe de rotation = centre du socle rond), poser au sol, échelle du jeu.
for o in J.values():
    o.location = (-cx * SCALE, -cy * SCALE, -z0 * SCALE); o.scale = (SCALE,) * 3
bpy.ops.object.select_all(action='DESELECT')
for o in J.values(): o.select_set(True)
bpy.context.view_layer.objects.active = J['base']
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
T = lambda v: Vector(((v.x - cx) * SCALE, (v.y - cy) * SCALE, (v.z - z0) * SCALE))
mn, mx = bbox(J.values()); print('BBOX', mn, mx)
root = J['base']
deck = bbox([J['base']])[1].z
tour = empty('TOURELLE', (0, 0, deck), root)
piv = T(Vector((0, -0.6, sum(m.z for m in muzzles) / len(muzzles))))
cp = empty('CANON_PIVOT', piv, tour)
set_parent(J['yaw'], tour)
rec = empty('RECUL', piv, cp)
set_parent(J['pitch'], rec)
for i, m in enumerate(muzzles):
    empty('MUZZLE' if i == 0 else f'MUZZLE_{i+1}', T(m), rec)
act_obj = rec
rec.animation_data_create()
base = rec.location.copy()
for f, dy in ((1, 0), (3, 0.6), (18, 0)):
    rec.location = (base.x, base.y + dy, base.z); rec.keyframe_insert('location', frame=f)
rec.location = base
tr = rec.animation_data.nla_tracks.new(); tr.name = 'tir'
tr.strips.new('tir', 1, rec.animation_data.action); rec.animation_data.action = None
sc.render.fps = 30; sc.frame_start, sc.frame_end = 1, 20
# Matériaux : doublons fusionnés, pas de texture dans ce modèle.
for o in J.values():
    for s in o.material_slots:
        if s.material and '.' in s.material.name:
            b = bpy.data.materials.get(s.material.name.split('.')[0])
            if b: s.material = b
simplify_materials(256)
print('TRIS', tris([o for o in sc.objects if o.type == 'MESH']))
export(out)
print('OUT', out, os.path.getsize(out))

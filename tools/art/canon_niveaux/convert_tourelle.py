# Convertit le modèle « turret-model.zip » (tourelle double) pour les niveaux 5 à 9 du canon.
# Usage : python -I convert_tourelle.py <turret_model.glb> <canon-tourelle.glb>   (module bpy 5.3 ou blender -b -P)
# Résultat : nœuds TOURELLE / CANON_PIVOT / RECUL / RECUL_2 / MUZZLE / MUZZLE_2, clip « tir », ~8 000 triangles.
import bpy, sys, math, os
sys.path.insert(0, os.path.dirname(__file__))
from common import *
src, out = sys.argv[sys.argv.index('--')+1:][:2] if '--' in sys.argv else sys.argv[1:3]
SCALE = 2.0
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
sc = bpy.context.scene
piv = bpy.data.objects['Turret_Upper_Pivot']
piv.rotation_mode = 'QUATERNION'; piv.rotation_quaternion = (1, 0, 0, 0)
bpy.context.view_layer.update()
gun = bpy.data.objects['Gun_Elevation_Assembly']
pitch_at = gun.matrix_world.translation.copy()
meshes = [o for o in sc.objects if o.type == 'MESH']
# Décalcomanies (textes militaires) : retirées.
for o in meshes:
    if any(m and m.name.startswith('Decal') for m in o.data.materials): bpy.data.objects.remove(o)
meshes = [o for o in sc.objects if o.type == 'MESH']
groups = {'base': [], 'yaw': [], 'pitch': [], 'rd': [], 'rg': []}
for o in meshes:
    if anc(o, 'Base_Platform'): groups['base'].append(o)
    elif o.name.startswith('Autocannon_Barrel_Right'): groups['rd'].append(o)
    elif o.name.startswith('Autocannon_Barrel_Left'): groups['rg'].append(o)
    elif anc(o, 'Gun_Elevation_Assembly'): groups['pitch'].append(o)
    else: groups['yaw'].append(o)
bd = bbox(groups['rd']); bg = bbox(groups['rg'])
print('before', {k: tris(v) for k, v in groups.items()})
J = {k: join(v, n) for (k, v), n in zip(groups.items(), ['TUR_socle', 'TUR_tourelle', 'TUR_tete', 'TUR_fut_d', 'TUR_fut_g'])}
budget = {'base': 1400, 'yaw': 1400, 'pitch': 3800, 'rd': 700, 'rg': 700}
for k, o in J.items(): print(k, decimate(o, budget[k]))
# Nettoyer les empties d'origine
for o in list(sc.objects):
    if o.type == 'EMPTY': bpy.data.objects.remove(o)
# Échelle du jeu : 1 unité = 1 m, socle ~8,3 m (case 3×3 de 9 m)
for o in J.values():
    o.scale = (SCALE,)*3
bpy.ops.object.select_all(action='DESELECT')
for o in J.values(): o.select_set(True)
bpy.context.view_layer.objects.active = J['base']
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
pitch_at = pitch_at * SCALE
mn, mx = bbox(J.values())
print('BBOX', mn, mx)
deck = bbox([J['yaw']])[0].z
root = J['base']
tour = empty('TOURELLE', (0, 0, deck), root)
cp = empty('CANON_PIVOT', (0, pitch_at.y, pitch_at.z), tour)
set_parent(J['yaw'], tour); set_parent(J['pitch'], cp)
def barrel(o, b, name, mname):
    mn, mx = b[0]*SCALE, b[1]*SCALE
    r = empty(name, ((mn.x+mx.x)/2, (mn.y+mx.y)/2, (mn.z+mx.z)/2), cp)
    set_parent(o, r)
    empty(mname, ((mn.x+mx.x)/2, mn.y - 0.05, (mn.z+mx.z)/2), r)
    return r
rd = barrel(J['rd'], bd, 'RECUL', 'MUZZLE')
rg = barrel(J['rg'], bg, 'RECUL_2', 'MUZZLE_2')
# Clip « tir » : recul des deux fûts l'un après l'autre (le fût regarde -Y Blender).
act = bpy.data.actions.new('tir')
sc.render.fps = 30
for r, off in ((rd, 0), (rg, 4)):
    r.animation_data_create()
    base = r.location.copy()
    for f, dy in ((1, 0), (1 + off, 0), (3 + off, 0.55), (14 + off, 0)):
        r.location = (base.x, base.y + dy, base.z); r.keyframe_insert('location', frame=f)
    r.location = base
    tr = r.animation_data.nla_tracks.new(); tr.name = 'tir'
    st = tr.strips.new('tir', 1, r.animation_data.action); r.animation_data.action = None
sc.frame_start, sc.frame_end = 1, 20
simplify_materials(256)
print('TRIS', tris([o for o in sc.objects if o.type == 'MESH']))
export(out)
print('OUT', out, os.path.getsize(out))

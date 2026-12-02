"""Bâtiments propres aux Voies d'AEDROMA (+ chantiers) : GLB et JSON, modèles originaux low-poly.

- fonderie-ether : Voie du Sceau. Fer, obsidienne, pourpre, laiton ; deux cheminées (nœuds FUMEE_1, FUMEE_2),
  cuve d'éther pourpre lumineuse (nœud CUVE).
- arbre-sanctuaire : Voie du Pacte. Cercle de pierre ivoire, arbre de jade aux veines d'or, bassin de Sève
  d'Aube dorée (nœud SEVE).
Contrat : 1 unité = 1 m, pivot au centre de l'emprise au sol, GLB autonome, emprise 4×4 cases de 3 m.

Usage (racine du dépôt) :
  blender -b -P tools/art/build_voies.py -- --out art/exports/batiments
ou : python tools/art/build_voies.py --out art/exports/batiments   (module bpy)
"""
import argparse
import json
import math
import os
import sys
import time

import bpy
import bmesh

FOOT = 4 * 3  # emprise : 4 cases de 3 m


def args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    p = argparse.ArgumentParser()
    p.add_argument("--out", default="art/exports/batiments")
    return p.parse_args(argv)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


_mats = {}


def mat(name, color, rough=0.7, metal=0.0, emit=None, strength=0.0):
    if name in _mats:
        return _mats[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = strength
    _mats[name] = m
    return m


def obj(name, mesh_fn, m, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), parent=None, smooth=False):
    mesh_fn()
    o = bpy.context.active_object
    o.name = name
    o.location = loc
    o.rotation_euler = rot
    o.scale = scale
    o.data.materials.append(m)
    if smooth:
        bpy.ops.object.shade_smooth()
    if parent:
        o.parent = parent
    return o


def box(name, m, size, loc, rot=(0, 0, 0), parent=None):
    return obj(name, lambda: bpy.ops.mesh.primitive_cube_add(size=1), m, loc, rot, size, parent)


def cyl(name, m, r, h, loc, verts=8, r2=None, rot=(0, 0, 0), parent=None):
    if r2 is None:
        fn = lambda: bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=h)
    else:
        fn = lambda: bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r2, depth=h)
    return obj(name, fn, m, loc, rot, (1, 1, 1), parent)


def ico(name, m, r, loc, sub=1, scale=(1, 1, 1), parent=None):
    return obj(name, lambda: bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=sub, radius=r), m, loc, (0, 0, 0), scale, parent)


def empty(name, loc, parent=None):
    e = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(e)
    e.location = loc
    if parent:
        e.parent = parent
    return e


def root(name):
    return empty(name, (0, 0, 0))


# --- Sceau : Fonderie d'éther ----------------------------------------------------------------------

def sceau_mats():
    return {
        "obsidienne": mat("MAT_sceau_obsidienne", (0.05, 0.04, 0.06), 0.35),
        "fer": mat("MAT_sceau_fer", (0.2, 0.19, 0.21), 0.45, 0.8),
        "laiton": mat("MAT_sceau_laiton", (0.72, 0.5, 0.2), 0.35, 1.0),
        "pourpre": mat("MAT_sceau_pourpre", (0.32, 0.04, 0.14), 0.6),
        "ether": mat("MAT_sceau_ether", (0.9, 0.15, 0.5), 0.2, 0.0, (1.0, 0.12, 0.5), 6.0),
        "bois": mat("MAT_sceau_bois_brule", (0.12, 0.08, 0.06), 0.9),
    }


def build_fonderie():
    M = sceau_mats()
    r = root("SCEAU_fonderie_ether")
    box("fonderie_socle", M["obsidienne"], (10.6, 10.6, 0.7), (0, 0, 0.35), parent=r)
    # Halle de fer : corps, toit en pente, bandeaux de laiton.
    box("fonderie_halle", M["fer"], (7.2, 5.6, 4.2), (-0.6, 0.6, 2.8), parent=r)
    box("fonderie_toit", M["pourpre"], (7.8, 3.4, 0.4), (-0.6, -0.4, 5.3), rot=(math.radians(-22), 0, 0), parent=r)
    box("fonderie_toit_b", M["pourpre"], (7.8, 3.4, 0.4), (-0.6, 1.9, 5.3), rot=(math.radians(22), 0, 0), parent=r)
    for i, z in enumerate((1.2, 4.6)):
        box(f"fonderie_bandeau_{i}", M["laiton"], (7.4, 5.8, 0.18), (-0.6, 0.6, z), parent=r)
    # Porte et lucarne pourpres lumineuses (face -Y Blender = avant).
    box("fonderie_porte", M["ether"], (1.8, 0.1, 2.4), (-0.6, -2.25, 1.9), parent=r)
    box("fonderie_porte_cadre", M["laiton"], (2.3, 0.2, 0.25), (-0.6, -2.25, 3.2), parent=r)
    # Deux cheminées cerclées de laiton.
    for i, (x, y, h) in enumerate(((2.4, 2.4, 9.0), (-3.4, 2.6, 7.6))):
        cyl(f"fonderie_cheminee_{i + 1}", M["fer"], 0.75, h, (x, y, h / 2 + 0.7), verts=8, r2=0.55, parent=r)
        for k in range(2):
            cyl(f"fonderie_cheminee_{i + 1}_cercle_{k}", M["laiton"], 0.82 - k * 0.12, 0.25, (x, y, 0.7 + h * (0.45 + k * 0.45)), verts=8, parent=r)
        empty(f"FUMEE_{i + 1}", (x, y, h + 0.9), parent=r)
    # Cuve d'éther à l'avant droit : creuset de fer, éther pourpre, cristal flottant.
    cyl("fonderie_cuve", M["fer"], 1.5, 1.4, (3.4, -2.8, 1.4), verts=10, r2=1.8, parent=r)
    cyl("fonderie_cuve_bord", M["laiton"], 1.85, 0.2, (3.4, -2.8, 2.1), verts=10, parent=r)
    cyl("fonderie_ether", M["ether"], 1.6, 0.12, (3.4, -2.8, 2.05), verts=10, parent=r)
    ico("fonderie_cristal", M["ether"], 0.7, (3.4, -2.8, 3.4), sub=0, scale=(0.7, 0.7, 1.6), parent=r)
    empty("CUVE", (3.4, -2.8, 2.4), parent=r)
    # Tuyau qui relie la cuve à la halle, piliers d'obsidienne aux coins.
    cyl("fonderie_tuyau", M["laiton"], 0.22, 3.2, (2.6, -1.2, 2.6), verts=6, rot=(math.radians(60), 0, math.radians(30)), parent=r)
    for i, (x, y) in enumerate(((-4.7, -4.7), (4.7, -4.7), (-4.7, 4.7), (4.7, 4.7))):
        cyl(f"fonderie_pilier_{i}", M["obsidienne"], 0.45, 2.4, (x, y, 1.9), verts=6, r2=0.2, parent=r)
        ico(f"fonderie_pilier_feu_{i}", M["ether"], 0.25, (x, y, 3.25), sub=0, parent=r)
    # Bannière du Sceau.
    box("fonderie_banniere", M["pourpre"], (1.2, 0.06, 2.4), (-3.6, -2.3, 3.1), parent=r)
    ico("fonderie_banniere_oeil", M["ether"], 0.32, (-3.6, -2.36, 3.4), sub=1, scale=(1, 0.3, 0.6), parent=r)
    return r


def build_fonderie_chantier():
    M = sceau_mats()
    r = root("SCEAU_fonderie_ether_chantier")
    box("chantier_socle", M["obsidienne"], (10.6, 10.6, 0.7), (0, 0, 0.35), parent=r)
    box("chantier_mur", M["fer"], (7.2, 5.6, 1.6), (-0.6, 0.6, 1.5), parent=r)
    cyl("chantier_cheminee", M["fer"], 0.75, 3.0, (2.4, 2.4, 2.2), verts=8, r2=0.65, parent=r)
    for i, (x, y) in enumerate(((-4.4, -2.6), (3.2, -2.6), (-4.4, 3.8), (3.2, 3.8))):
        box(f"chantier_poteau_{i}", M["bois"], (0.25, 0.25, 5.0), (x, y, 3.2), parent=r)
    box("chantier_poutre_a", M["bois"], (7.9, 0.25, 0.25), (-0.6, -2.6, 5.4), parent=r)
    box("chantier_poutre_b", M["bois"], (7.9, 0.25, 0.25), (-0.6, 3.8, 5.4), parent=r)
    box("chantier_caisse", M["pourpre"], (1.2, 1.2, 1.0), (3.4, -3.4, 1.2), parent=r)
    return r


# --- Pacte : Arbre-sanctuaire ----------------------------------------------------------------------

def pacte_mats():
    return {
        "ivoire": mat("MAT_pacte_pierre_ivoire", (0.86, 0.82, 0.7), 0.8),
        "ecorce": mat("MAT_pacte_ecorce", (0.36, 0.24, 0.14), 0.85),
        "jade": mat("MAT_pacte_feuillage_jade", (0.12, 0.55, 0.3), 0.7),
        "jade_clair": mat("MAT_pacte_feuillage_clair", (0.35, 0.75, 0.32), 0.7),
        "or": mat("MAT_pacte_or", (0.95, 0.72, 0.25), 0.3, 1.0),
        "seve": mat("MAT_pacte_seve", (1.0, 0.8, 0.3), 0.2, 0.0, (1.0, 0.75, 0.25), 5.0),
        "cristal": mat("MAT_pacte_cristal", (0.3, 1.0, 0.6), 0.15, 0.0, (0.3, 1.0, 0.55), 3.0),
        "mousse": mat("MAT_pacte_mousse", (0.25, 0.45, 0.2), 0.9),
    }


def ring(prefix, M, r, n, h, parent):
    for i in range(n):
        a = i / n * math.tau
        box(f"{prefix}_{i}", M["ivoire"], (1.0, 0.7, h * (0.8 + 0.4 * ((i * 7) % 3) / 2)),
            (math.cos(a) * r, math.sin(a) * r, h / 2 + 0.3), rot=(0, 0, a), parent=parent)


def build_arbre():
    M = pacte_mats()
    r = root("PACTE_arbre_sanctuaire")
    cyl("arbre_socle", M["mousse"], 5.6, 0.6, (0, 0, 0.3), verts=12, parent=r)
    cyl("arbre_dalle", M["ivoire"], 3.2, 0.3, (0, 0, 0.75), verts=12, parent=r)
    ring("arbre_menhir", M, 4.8, 8, 1.8, r)
    # Tronc torsadé : trois segments coniques qui tournent, racines en arc.
    for i in range(3):
        cyl(f"arbre_tronc_{i}", M["ecorce"], 1.1 - i * 0.25, 2.6, (0.15 * i, 0.1 * i, 2.1 + i * 2.3), verts=7, r2=0.85 - i * 0.25,
            rot=(0.08 * (i - 1), -0.06 * i, i * 0.6), parent=r)
    for i in range(5):
        a = i / 5 * math.tau + 0.3
        cyl(f"arbre_racine_{i}", M["ecorce"], 0.35, 2.6, (math.cos(a) * 1.4, math.sin(a) * 1.4, 1.1), verts=5, r2=0.12,
            rot=(math.cos(a + math.pi / 2) * 1.0, math.sin(a + math.pi / 2) * -1.0, 0), parent=r)
    # Veines d'or sur le tronc.
    for i in range(3):
        box(f"arbre_veine_{i}", M["or"], (0.12, 0.12, 2.2), (math.cos(i * 2.1) * 0.95, math.sin(i * 2.1) * 0.95, 3.0 + i * 0.8),
            rot=(0, 0.15, i * 2.1), parent=r)
    # Feuillage : grappes de jade.
    for i, (x, y, z, s, k) in enumerate(((0, 0, 9.2, 3.0, "jade"), (2.2, 1.0, 8.2, 2.1, "jade_clair"), (-2.1, 0.8, 8.4, 2.2, "jade"),
                                          (0.6, -2.0, 8.0, 2.0, "jade_clair"), (-0.8, 1.9, 10.3, 1.8, "jade_clair"))):
        ico(f"arbre_feuillage_{i}", M[k], s, (x, y, z), sub=1, scale=(1, 1, 0.75), parent=r)
    # Fruits de lumière dorés dans les branches.
    for i, (x, y, z) in enumerate(((1.8, -1.6, 7.4), (-2.4, -0.9, 7.6), (2.6, 1.8, 7.6), (-1.0, 2.6, 8.9))):
        ico(f"arbre_fruit_{i}", M["seve"], 0.28, (x, y, z), sub=1, parent=r)
    # Bassin de Sève d'Aube devant l'arbre (face -Y Blender = avant), cristaux de jade.
    cyl("arbre_bassin", M["ivoire"], 1.5, 0.5, (0, -3.0, 1.0), verts=10, parent=r)
    cyl("arbre_seve", M["seve"], 1.25, 0.1, (0, -3.0, 1.22), verts=10, parent=r)
    empty("SEVE", (0, -3.0, 1.4), parent=r)
    for i, (x, y) in enumerate(((3.4, -2.6), (-3.3, -2.4), (2.6, 3.4))):
        ico(f"arbre_cristal_{i}", M["cristal"], 0.45, (x, y, 1.4), sub=0, scale=(0.6, 0.6, 1.8), parent=r)
    return r


def build_arbre_chantier():
    M = pacte_mats()
    r = root("PACTE_arbre_sanctuaire_chantier")
    cyl("chantier_socle", M["mousse"], 5.6, 0.6, (0, 0, 0.3), verts=12, parent=r)
    cyl("chantier_dalle", M["ivoire"], 3.2, 0.3, (0, 0, 0.75), verts=12, parent=r)
    ring("chantier_menhir", M, 4.8, 4, 0.9, r)
    cyl("chantier_pousse", M["ecorce"], 0.35, 2.4, (0, 0, 2.1), verts=6, r2=0.15, parent=r)
    ico("chantier_feuilles", M["jade_clair"], 0.9, (0, 0, 3.6), sub=1, scale=(1, 1, 0.7), parent=r)
    for i in range(3):
        a = i / 3 * math.tau
        box(f"chantier_tuteur_{i}", M["ecorce"], (0.12, 0.12, 2.6), (math.cos(a) * 0.8, math.sin(a) * 0.8, 2.0), rot=(0, 0, a), parent=r)
    box("chantier_pierre", M["ivoire"], (1.4, 1.0, 0.8), (3.0, -3.0, 1.0), parent=r)
    return r


# --- Export ----------------------------------------------------------------------------------------

def tris():
    n = 0
    for o in bpy.data.objects:
        if o.type == "MESH":
            n += sum(len(p.vertices) - 2 for p in o.data.polygons)
    return n


def dims():
    xs, ys, zs = [], [], []
    for o in bpy.data.objects:
        if o.type != "MESH":
            continue
        for c in o.bound_box:
            w = o.matrix_world @ __import__("mathutils").Vector(c)
            xs.append(w.x); ys.append(w.y); zs.append(w.z)
    return {"x": round(max(xs) - min(xs), 2), "y": round(max(ys) - min(ys), 2), "z": round(max(zs) - min(zs), 2)}


ITEMS = {
    "fonderie-ether": (build_fonderie, "sceau", "Fonderie d'éther (Voie du Sceau)"),
    "fonderie-ether-chantier": (build_fonderie_chantier, "sceau", "Chantier de la Fonderie d'éther"),
    "arbre-sanctuaire": (build_arbre, "pacte", "Arbre-sanctuaire (Voie du Pacte)"),
    "arbre-sanctuaire-chantier": (build_arbre_chantier, "pacte", "Chantier de l'Arbre-sanctuaire"),
}


def main():
    a = args()
    os.makedirs(a.out, exist_ok=True)
    for name, (fn, voie, label) in ITEMS.items():
        t0 = time.time()
        reset()
        _mats.clear()
        fn()
        bpy.context.view_layer.update()
        path = os.path.join(a.out, name + ".glb")
        bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_apply=True, export_yup=True)
        info = {
            "id": name, "label": label, "type": "building", "voie": voie, "status": "candidate", "units": "meter",
            "pivot": "centre de l'empreinte, au sol (avant vers -Y Blender = +Z glTF)",
            "empreinte_cases": 4, "case_m": 3, "dimensions_m": dims(), "triangles": tris(),
            "materials": sorted(m.name for m in bpy.data.materials if m.users),
            "nodes": sorted(o.name for o in bpy.data.objects if o.type == "EMPTY" and o.name.isupper()),
            "blender": bpy.app.version_string, "generator": "tools/art/build_voies.py",
            "credits": "Modèle original (aucun maillage, texture ni son importé).",
            "seconds": round(time.time() - t0, 2), "bytes": os.path.getsize(path),
        }
        with open(os.path.join(a.out, name + ".json"), "w", encoding="utf-8") as f:
            json.dump(info, f, ensure_ascii=False, indent=2)
        print(name, info["triangles"], "tris", info["bytes"], "octets", info["dimensions_m"])


if __name__ == "__main__":
    main()

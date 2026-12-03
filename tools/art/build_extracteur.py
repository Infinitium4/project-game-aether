# Extracteur d'élixir (bâtiment commun à toutes les Voies), version 2 aux couleurs de Sylvaris : socle
# ivoire à racines émeraude, cuve en goutte pleine d'élixir rose cerclée d'or, pompe à balancier (BALANCIER).
# Modèle original, formes simples (même boîte à outils que build_voies.py).
# Lancer : python tools/art/build_extracteur.py --out art/exports/batiments
import json
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import build_voies as bv  # noqa: E402


# Échelle finale (le modèle est dessiné à ~7 m, posé sur 3 cases de 3 m).
SCALE = 1.25


def mats():
    # Couleurs de Sylvaris : ivoire, or, émeraude ; élixir rose lumineux.
    return {
        "ivoire": bv.mat("MAT_extracteur_ivoire", (0.86, 0.8, 0.66), 0.75),
        "ivoire_sombre": bv.mat("MAT_extracteur_ivoire_sombre", (0.62, 0.55, 0.44), 0.85),
        "or": bv.mat("MAT_extracteur_or", (0.95, 0.68, 0.2), 0.3, 1.0),
        "emeraude": bv.mat("MAT_extracteur_emeraude", (0.05, 0.5, 0.28), 0.55),
        "elixir": bv.mat("MAT_extracteur_elixir", (0.98, 0.3, 0.78), 0.15, 0.0, (1.0, 0.25, 0.75), 0.9),
        "elixir_clair": bv.mat("MAT_extracteur_elixir_clair", (1.0, 0.75, 0.95), 0.1, 0.0, (1.0, 0.7, 0.95), 1.5),
        "bois": bv.mat("MAT_extracteur_bois", (0.42, 0.27, 0.15), 0.9),
        "fer": bv.mat("MAT_extracteur_fer", (0.22, 0.24, 0.28), 0.45, 0.8),
    }


def uv(name, m, r, loc, scale=(1, 1, 1), parent=None, seg=16, rings=10):
    return bv.obj(name, lambda: bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=rings, radius=r), m, loc, (0, 0, 0), scale, parent, smooth=True)


def socle(M, r):
    # Socle octogonal de pierre ivoire à deux gradins, liseré d'or.
    bv.cyl("extracteur_socle", M["ivoire_sombre"], 2.85, 0.5, (0, 0, 0.25), verts=8, r2=2.7, parent=r)
    bv.cyl("extracteur_socle_haut", M["ivoire"], 2.35, 0.45, (0, 0, 0.72), verts=8, r2=2.2, parent=r)
    bv.cyl("extracteur_liseré", M["or"], 2.42, 0.1, (0, 0, 0.52), verts=8, parent=r)


def build():
    M = mats()
    r = bv.root("EXTRACTEUR_elixir")
    socle(M, r)
    # Racines émeraude qui descendent du socle vers le sol.
    for i in range(6):
        a = i * math.tau / 6 + 0.3
        c = bv.cyl(f"extracteur_racine_{i}", M["emeraude"], 0.28, 1.9, (math.cos(a) * 2.35, math.sin(a) * 2.35, 0.45), verts=6, r2=0.06,
                   rot=(0, math.radians(115), a), parent=r)
    # Trois pieds d'or qui portent la cuve.
    for i in range(3):
        a = i * math.tau / 3 + math.pi / 2
        bv.cyl(f"extracteur_pied_{i}", M["or"], 0.16, 1.6, (math.cos(a) * 0.95, math.sin(a) * 0.95, 1.55), verts=6, r2=0.1,
               rot=(math.radians(-14) * math.sin(a), math.radians(14) * math.cos(a), 0), parent=r)
    # Cuve en goutte : ventre rond d'élixir, pointe effilée, cerclée d'or.
    uv("extracteur_cuve", M["elixir"], 1.35, (0, 0, 3.0), scale=(1, 1, 1.05), parent=r)
    bv.cyl("extracteur_cuve_pointe", M["elixir"], 0.95, 1.5, (0, 0, 4.35), verts=16, r2=0.22, parent=r)
    uv("extracteur_reflet", M["elixir_clair"], 0.28, (-0.55, -0.95, 3.45), scale=(0.7, 0.5, 1.2), parent=r, seg=8, rings=6)
    for k, (z, rr) in enumerate(((2.25, 1.18), (3.0, 1.43), (3.85, 1.2))):
        bv.cyl(f"extracteur_cercle_{k}", M["or"], rr, 0.16, (0, 0, z), verts=16, parent=r)
    bv.cyl("extracteur_col", M["or"], 0.34, 0.35, (0, 0, 5.2), verts=10, r2=0.42, parent=r)
    # Couronne : petit cristal émeraude au sommet, entouré de quatre pointes d'or.
    bv.ico("extracteur_cristal", M["emeraude"], 0.32, (0, 0, 5.75), sub=0, scale=(0.8, 0.8, 1.5), parent=r)
    for i in range(4):
        a = i * math.pi / 2 + math.pi / 4
        bv.cyl(f"extracteur_pointe_{i}", M["or"], 0.07, 0.5, (math.cos(a) * 0.36, math.sin(a) * 0.36, 5.55), verts=4, r2=0.0, parent=r)
    bv.empty("ELIXIR", (0, 0, 5.9), parent=r)
    # Pompe à balancier sur le côté droit : chevalet de bois, balancier d'or (nœud BALANCIER, animé en jeu).
    for s in (-1, 1):
        bv.box(f"extracteur_chevalet_{s}", M["bois"], (0.22, 0.22, 2.9), (2.0, s * 0.42, 2.1), rot=(math.radians(-9 * s), 0, 0), parent=r)
    piv = bv.empty("BALANCIER", (2.0, 0, 3.55), parent=r)
    bv.box("extracteur_balancier", M["or"], (2.8, 0.26, 0.3), (0.15, 0, 0), parent=piv)
    bv.box("extracteur_tete", M["or"], (0.45, 0.6, 0.95), (1.55, 0, -0.2), parent=piv)
    bv.box("extracteur_contrepoids", M["fer"], (0.6, 0.55, 0.55), (-1.15, 0, -0.05), parent=piv)
    bv.cyl("extracteur_axe", M["fer"], 0.14, 1.1, (0, 0, 0), verts=8, rot=(math.radians(90), 0, 0), parent=piv)
    bv.cyl("extracteur_puits", M["ivoire_sombre"], 0.45, 0.5, (3.55, 0, 1.15), verts=8, parent=r)
    bv.cyl("extracteur_tige", M["fer"], 0.07, 1.7, (3.55, 0, 2.2), verts=6, parent=r)
    # Tuyau d'or du puits jusqu'au pied de la cuve.
    bv.cyl("extracteur_tuyau", M["or"], 0.14, 2.6, (2.2, 0, 1.05), verts=8, rot=(0, math.radians(90), 0), parent=r)
    bv.cyl("extracteur_tuyau_coude", M["or"], 0.14, 0.9, (0.95, 0, 1.45), verts=8, rot=(0, math.radians(-40), 0), parent=r)
    # Petites fioles d'élixir prêtes à partir, au pied de la cuve (avant).
    for i, x in enumerate((-1.3, -0.75)):
        bv.cyl(f"extracteur_fiole_{i}", M["elixir"], 0.2, 0.42, (x, -1.75, 1.16), verts=8, parent=r)
        bv.cyl(f"extracteur_fiole_bouchon_{i}", M["bois"], 0.09, 0.14, (x, -1.75, 1.44), verts=6, parent=r)
    r.scale = (SCALE, SCALE, SCALE)
    return r


def build_chantier():
    M = mats()
    r = bv.root("EXTRACTEUR_elixir_chantier")
    socle(M, r)
    for i in range(3):
        a = i * math.tau / 3 + math.pi / 2
        bv.cyl(f"chantier_pied_{i}", M["or"], 0.16, 1.2, (math.cos(a) * 0.95, math.sin(a) * 0.95, 1.5), verts=6, parent=r)
    uv("chantier_cuve", M["ivoire_sombre"], 1.3, (0, 0, 2.3), scale=(1, 1, 0.45), parent=r)
    for i, (x, y) in enumerate(((-2.1, -1.7), (2.1, -1.7), (-2.1, 1.7), (2.1, 1.7))):
        bv.box(f"chantier_poteau_{i}", M["bois"], (0.2, 0.2, 4.2), (x, y, 2.6), parent=r)
    bv.box("chantier_poutre_a", M["bois"], (4.4, 0.2, 0.2), (0, -1.7, 4.6), parent=r)
    bv.box("chantier_poutre_b", M["bois"], (4.4, 0.2, 0.2), (0, 1.7, 4.6), parent=r)
    bv.box("chantier_caisse", M["bois"], (0.9, 0.9, 0.8), (1.7, -1.3, 1.35), parent=r)
    bv.cyl("chantier_fiole", M["elixir"], 0.2, 0.42, (1.7, -1.3, 1.96), verts=8, parent=r)
    r.scale = (SCALE, SCALE, SCALE)
    return r


ITEMS = {"extracteur": (build, "Extracteur d'élixir"), "extracteur-chantier": (build_chantier, "Chantier de l'Extracteur d'élixir")}


def main():
    out = sys.argv[sys.argv.index("--out") + 1] if "--out" in sys.argv else "art/exports/batiments"
    os.makedirs(out, exist_ok=True)
    for name, (fn, label) in ITEMS.items():
        t0 = time.time()
        bv.reset()
        bv._mats.clear()
        fn()
        bpy.context.view_layer.update()
        path = os.path.join(out, name + ".glb")
        bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_apply=True, export_yup=True)
        info = {
            "id": name, "label": label, "type": "building", "status": "candidate", "units": "meter",
            "pivot": "centre de l'empreinte, au sol", "empreinte_cases": 3, "case_m": 3,
            "dimensions_m": bv.dims(), "triangles": bv.tris(),
            "materials": sorted(m.name for m in bpy.data.materials if m.users),
            "nodes": sorted(o.name for o in bpy.data.objects if o.type == "EMPTY" and o.name.isupper()),
            "blender": bpy.app.version_string, "generator": "tools/art/build_extracteur.py",
            "credits": "Modèle original (aucun maillage, texture ni son importé).",
            "seconds": round(time.time() - t0, 2), "bytes": os.path.getsize(path),
        }
        with open(os.path.join(out, name + ".json"), "w", encoding="utf-8") as f:
            json.dump(info, f, ensure_ascii=False, indent=2)
        print(name, info["triangles"], "tris", info["bytes"], "octets", info["dimensions_m"])


if __name__ == "__main__":
    main()

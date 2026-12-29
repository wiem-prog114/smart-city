"""Construit public/carte/sousse.json : le fond de carte réel de Sousse, hors ligne.

Source : Overture Maps (https://overturemaps.org), objets issus d'OpenStreetMap
uniquement, licence ODbL. À relancer seulement pour mettre le fond à jour :

    pip install pyarrow shapely
    python frontend/web/outils/fond_de_carte.py [version, ex. 2026-12-16.0]

Chaque couche est une suite de tracés SVG en mètres, dans un repère local centré
sur (LON0, LAT0) ; web/src/carte/projection.ts applique la même projection aux
capteurs. Le fond ne contient aucune donnée du projet.
"""
import json
import math
import os
import sys
from pathlib import Path

import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs
import shapely
from shapely.ops import linemerge

LON0, LAT0 = 10.637, 35.825
KX, KY = 111320 * math.cos(math.radians(LAT0)), 110950
OUEST, SUD, EST, NORD = 10.50, 35.745, 10.74, 35.905
SORTIE = Path(__file__).resolve().parents[1] / "public" / "carte" / "sousse.json"


def lire(systeme, version, chemin):
    b = lambda nom: pc.field("bbox", nom)  # noqa: E731
    filtre = (b("xmin") < EST) & (b("xmax") > OUEST) & (b("ymin") < NORD) & (b("ymax") > SUD)
    table = ds.dataset(f"overturemaps-us-west-2/release/{version}/{chemin}", filesystem=systeme,
                       format="parquet").to_table(
        columns=["subtype", "class", "geometry", "sources"], filter=filtre)
    return [(r["subtype"], r["class"], shapely.from_wkb(r["geometry"])) for r in table.to_pylist()
            if all(s["dataset"] == "OpenStreetMap" for s in r["sources"])]


def en_metres(geom):
    return shapely.transform(geom, lambda c: (c - [LON0, LAT0]) * [KX, -KY])


def trace(geom, tolerance):
    """Tracé SVG en coordonnées entières relatives."""
    geom = geom.simplify(tolerance)
    if hasattr(geom, "geoms"):
        return "".join(trace(g, 0) for g in geom.geoms)
    if geom.geom_type == "Polygon":
        return "".join(trace(a, 0) for a in (geom.exterior, *geom.interiors))
    if geom.geom_type not in ("LineString", "LinearRing") or geom.is_empty:
        return ""
    points = [(round(x), round(y)) for x, y in geom.coords]
    morceaux, (px, py) = [f"M{points[0][0]} {points[0][1]}l"], points[0]
    pas = []
    for x, y in points[1:]:
        if (x, y) != (px, py):
            pas.append(f"{x - px} {y - py}")
            px, py = x, y
    return morceaux[0] + " ".join(pas) + ("z" if geom.geom_type == "LinearRing" else "") if pas else ""


def main():
    version = sys.argv[1] if len(sys.argv) > 1 else "2026-12-16.0"
    systeme = fs.S3FileSystem(anonymous=True, region="us-west-2",
                              proxy_options=os.environ.get("HTTPS_PROXY") or None,
                              tls_ca_file_path=os.environ.get("SSL_CERT_FILE") or None)
    cadre = shapely.box(OUEST, SUD, EST, NORD)
    eaux = lire(systeme, version, "theme=base/type=water")
    sols = lire(systeme, version, "theme=base/type=land_use") + lire(systeme, version, "theme=base/type=land")
    voies = lire(systeme, version, "theme=transportation/type=segment")

    def surfaces(objets, garder, tolerance, mini=0):
        formes = [shapely.make_valid(g) for s, c, g in objets if "Polygon" in g.geom_type and garder(s, c)]
        union = en_metres(shapely.unary_union(formes).intersection(cadre))
        parties = [p for p in getattr(union, "geoms", [union])
                   if p.geom_type == "Polygon" and p.area >= mini]
        return "".join(trace(p, tolerance) for p in parties)

    def lignes(objets, garder, tolerance):
        formes = [g for s, c, g in objets if g.geom_type == "LineString" and garder(s, c)]
        coupe = shapely.unary_union(formes).intersection(cadre)
        traits = [g for g in getattr(coupe, "geoms", [coupe]) if g.geom_type == "LineString"]
        return trace(en_metres(linemerge(traits)), tolerance)

    route = lambda *classes: (lambda s, c: s == "road" and c in classes)  # noqa: E731
    couches = {
        "mer": surfaces(eaux, lambda s, c: s == "ocean", 3),
        "eaux": surfaces(eaux, lambda s, c: s not in ("ocean", "physical") and c != "swimming_pool", 8, 2000),
        "plages": surfaces(sols, lambda s, c: s == "sand", 5),
        "vert": surfaces(sols, lambda s, c: s in ("park", "forest", "golf", "horticulture"), 8, 3000),
        "oueds": lignes(eaux, lambda s, c: s in ("river", "stream", "canal"), 8),
        "axes": lignes(voies, route("motorway", "trunk", "primary"), 4),
        "routes": lignes(voies, route("secondary", "tertiary"), 4),
        "rues": lignes(voies, route("residential", "unclassified", "living_street", "pedestrian"), 5),
        "rail": lignes(voies, lambda s, c: s == "rail", 5),
    }
    SORTIE.parent.mkdir(parents=True, exist_ok=True)
    SORTIE.write_text(json.dumps({
        "source": f"Overture Maps {version}, © les contributeurs d'OpenStreetMap (ODbL)",
        "origine": [LON0, LAT0], "couches": couches}, ensure_ascii=False), encoding="utf-8")
    print(SORTIE, SORTIE.stat().st_size, {k: len(v) for k, v in couches.items()})


if __name__ == "__main__":
    main()

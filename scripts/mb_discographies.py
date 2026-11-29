"""Types de disques MusicBrainz (Album / EP / Single + Compilation, Live, Remix…) pour le panneau
« discographie » du site. Le navigateur n'arrive pas toujours à joindre MusicBrainz : le robot le fait ici.

Écrit data/discos-mb.json :
  {"maj": "AAAA-MM-JJ", "groupes": {"<nom normalisé>": {"mbid": "…", "maj": "AAAA-MM-JJ",
      "rg": [[titre, date, type principal, "types secondaires séparés par des virgules"], …]}}}

À chaque passage, on (re)télécharge au plus MAX_PAR_PASSAGE groupes : d'abord ceux jamais vus,
puis ceux dont la fiche a plus de RAFRAICHIR_JOURS jours (dans la limite de BUDGET_SECONDES).
"""
import json
import os
import sys
import time
from datetime import date, timedelta

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from update_sorties import mb_get, norm, load_json, DATA  # noqa: E402

OUT = os.path.join(DATA, "discos-mb.json")
MAX_PAR_PASSAGE = 400
BUDGET_SECONDES = 12 * 60   # au premier passage, tout ne tient pas forcément : la suite au passage suivant
RAFRAICHIR_JOURS = 30
TODAY = date.today()


def release_groups(mbid):
    out, off = [], 0
    while True:
        r = mb_get("/release-group", {"artist": mbid, "limit": 100, "offset": off})
        if r is None:
            return None
        rg = r.get("release-groups") or []
        out += rg
        off += 100
        if off >= (r.get("release-group-count") or 0) or off >= 400 or not rg:
            return out


def main():
    cache = load_json(os.path.join(DATA, "mbid-cache.json"), {})
    artists = load_json(os.path.join(DATA, "artists.json"), [])
    cibles = {k: v.get("mbid") for k, v in cache.items() if v.get("mbid")}
    for a in artists:
        if a.get("mbid"):
            cibles[norm(a.get("groupe"))] = a["mbid"]

    out = load_json(OUT, {"groupes": {}})
    groupes = out.setdefault("groupes", {})
    limite = (TODAY - timedelta(days=RAFRAICHIR_JOURS)).isoformat()

    def priorite(k):
        g = groupes.get(k)
        if not g or g.get("mbid") != cibles[k]:
            return "0000"
        return g.get("maj") or "0000"

    a_faire = [k for k in sorted(cibles, key=priorite) if priorite(k) < limite][:MAX_PAR_PASSAGE]
    print(f"Discographies MusicBrainz : {len(a_faire)} groupe(s) à mettre à jour sur {len(cibles)}")
    debut = time.time()
    for k in a_faire:
        if time.time() - debut > BUDGET_SECONDES:
            print("  … temps écoulé, la suite au prochain passage")
            break
        rgs = release_groups(cibles[k])
        if rgs is None:
            continue
        groupes[k] = {
            "mbid": cibles[k],
            "maj": TODAY.isoformat(),
            "rg": [[g.get("title") or "", g.get("first-release-date") or "", g.get("primary-type") or "",
                    ",".join(g.get("secondary-types") or [])] for g in rgs],
        }
    for k in list(groupes):
        if k not in cibles:
            del groupes[k]
    out["maj"] = TODAY.isoformat()
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main()

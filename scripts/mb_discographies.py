"""Types de disques MusicBrainz (Album / EP / Single + Compilation, Live, Remix…) pour le panneau
« discographie » du site. Le navigateur n'arrive pas toujours à joindre MusicBrainz : le robot le fait ici.

Écrit un fichier par groupe, data/discos-mb/<nom-normalisé>.json (chargé seulement quand on ouvre ce groupe) :
  {"mbid": "…", "ma": "lien Metallum du groupe", "maj": "AAAA-MM-JJ", "rg": [[titre, date, type principal, "types secondaires", id du release-group], …]}
plus data/discos-mb/_index.json : {"<nom normalisé>": "AAAA-MM-JJ"} pour savoir qui est à jour.

À chaque passage, on (re)télécharge au plus MAX_PAR_PASSAGE groupes : d'abord ceux jamais vus,
puis ceux dont la fiche a plus de RAFRAICHIR_JOURS jours (dans la limite de BUDGET_SECONDES).
"""
import json
import os
import sys
import time
from datetime import date, timedelta

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from update_sorties import mb_get, deezer_get, norm, load_json, DATA, SansReponse, DEEZER_ETAT  # noqa: E402

DOSSIER = os.path.join(DATA, "discos-mb")
INDEX = os.path.join(DOSSIER, "_index.json")
ANCIEN = os.path.join(DATA, "discos-mb.json")
MAX_PAR_PASSAGE = 400
BUDGET_SECONDES = 20 * 60   # au premier passage, tout ne tient pas forcément : la suite au passage suivant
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


def deezer_disco(nom, deezer_id, titres_mb):
    """Discographie Deezer (pochettes) : le navigateur se fait souvent limiter par Deezer, le robot la prépare."""
    hits = []
    if deezer_id:
        hits = [{"id": deezer_id}]
    else:
        js = deezer_get("/search/artist", {"q": nom, "limit": 10}) or {}
        hits = [a for a in js.get("data") or [] if norm(a.get("name", "")) == norm(nom)]
    best, best_score = None, -1
    for h in hits[:3]:
        js = deezer_get(f"/artist/{h['id']}/albums", {"limit": 300}) or {}
        albums = js.get("data") or []
        score = sum(1 for al in albums if norm(al.get("title", "")) in titres_mb)
        if score > best_score:
            best, best_score = (h, albums), score
    if not best:
        return None, []
    h, albums = best
    pic = h.get("picture_medium") or ""
    if not pic:
        info = deezer_get(f"/artist/{h['id']}") or {}
        pic = info.get("picture_medium") or ""
    return {"id": h["id"], "pic": pic}, [
        [al.get("title") or "", al.get("release_date") or "", al.get("record_type") or "album",
         al.get("cover_medium") or "", al.get("id") or ""] for al in albums]


def main():
    cache = load_json(os.path.join(DATA, "mbid-cache.json"), {})
    artists = load_json(os.path.join(DATA, "artists.json"), [])
    cibles = {k: v.get("mbid") for k, v in cache.items() if v.get("mbid")}
    for a in artists:
        if a.get("mbid"):
            cibles[norm(a.get("groupe"))] = a["mbid"]

    os.makedirs(DOSSIER, exist_ok=True)
    index = load_json(INDEX, {})
    limite = (TODAY - timedelta(days=RAFRAICHIR_JOURS)).isoformat()

    def fichier(k):
        return os.path.join(DOSSIER, k.replace(" ", "-") + ".json")

    def priorite(k):
        if k not in index or not os.path.exists(fichier(k)):
            return "0000"
        if "dza" not in load_json(fichier(k), {}):   # ancienne fiche sans Metallum / Deezer
            return "0001"
        return index[k]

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
        ma = ""
        fiche = mb_get(f"/artist/{cibles[k]}", {"inc": "url-rels"})
        for rel in (fiche or {}).get("relations") or []:
            u = ((rel.get("url") or {}).get("resource")) or ""
            if "metal-archives.com/band" in u:
                ma = u
                break
        noms = {norm(a.get("groupe")): a for a in artists}
        conf = noms.get(k, {})
        try:
            dz, dza = deezer_disco(conf.get("search") or conf.get("groupe") or k, conf.get("deezer_id"),
                                   {norm(g.get("title") or "") for g in rgs})
        except SansReponse:   # on garde l'ancienne fiche plutôt que d'en écrire une sans pochettes
            if DEEZER_ETAT["coupe"]:
                print("  … Deezer ne répond pas, la suite au prochain passage")
                break
            continue
        data = {
            "mbid": cibles[k],
            "ma": ma,
            "dz": dz,
            "dza": dza,
            "maj": TODAY.isoformat(),
            "rg": [[g.get("title") or "", g.get("first-release-date") or "", g.get("primary-type") or "",
                    ",".join(g.get("secondary-types") or []), g.get("id") or ""] for g in rgs],
        }
        with open(fichier(k), "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        index[k] = TODAY.isoformat()
    for k in list(index):
        if k not in cibles:
            del index[k]
            try:
                os.remove(fichier(k))
            except OSError:
                pass
    with open(INDEX, "w", encoding="utf-8") as f:
        json.dump(index, f, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    if os.path.exists(ANCIEN):
        os.remove(ANCIEN)   # ancien format (un seul gros fichier)


if __name__ == "__main__":
    main()

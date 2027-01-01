#!/usr/bin/env python3
"""
Envoie sur Discord (webhook) un message par nouveauté dans data/sorties.json :
  🆕 album annoncé  (absent de la version précédente)
  💿 album sorti    (sa date vient d'être atteinte)

Le fichier data/sorties-prev.json garde la version précédente pour comparer.
Au tout premier lancement (pas de fichier précédent), rien n'est envoyé : on
prend juste la photo de départ, pour ne pas recevoir 200 messages d'un coup.

Le fichier data/notifs-discord.json est la mémoire des notifications : une sortie
qui disparaît puis réapparaît (panne d'une source) n'est pas annoncée deux fois.

Variables d'environnement :
  DISCORD_WEBHOOK  URL du webhook (secret GitHub)  — obligatoire
  SITE_URL         adresse du site, pour les pochettes hébergées dans le dépôt
"""
import json
import os
import re
import sys
import time
import unicodedata
from datetime import date, timedelta
from urllib.parse import quote

import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
CUR_FILE = os.path.join(DATA, "sorties.json")
PREV_FILE = os.path.join(DATA, "sorties-prev.json")
COLL_FILE = os.path.join(DATA, "collection.json")
WISH_FILE = os.path.join(DATA, "wishlist.json")
BADGES_FILE = os.path.join(DATA, "mes-badges.json")
VUS_FILE = os.path.join(DATA, "notifs-discord.json")  # sorties déjà vues / déjà annoncées
LOG_FILE = os.path.join(DATA, "events-log.json")  # journal des événements, lu par le résumé hebdo

WEBHOOK = os.environ.get("DISCORD_WEBHOOK", "").strip()
USER_ID = re.sub(r"\D", "", os.environ.get("DISCORD_USER_ID", ""))  # ton identifiant Discord, pour être mentionné
MENTION = f"<@{USER_ID}> " if USER_ID else ""
SITE_URL = os.environ.get("SITE_URL", "https://moulkator.github.io/CDs/").rstrip("/") + "/"
MAX_MESSAGES = 15  # au-delà, un message récapitulatif
TODAY = date.today()
RATTRAPAGE = timedelta(days=45)   # au-delà, une sortie découverte en retard n'est plus une nouveauté

MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]


def norm(s):
    s = unicodedata.normalize("NFD", s or "").encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


def album_key(groupe, album):
    a = norm(album)
    a = re.sub(r"\b(deluxe|edition|bonus|remaster(ed)?|digipak|version)\b", "", a).strip()
    return norm(groupe) + "|" + a


def cle_vue(it):
    """Comme album_key, mais garde les lettres non latines (sinon tous les titres en cyrillique se confondent)."""
    def n(s):
        s = "".join(c for c in unicodedata.normalize("NFD", s or "") if not unicodedata.combining(c))
        return re.sub(r"[\W_]+", " ", s.lower()).strip()
    a = re.sub(r"\b(deluxe|edition|bonus|remaster(ed)?|digipak|version)\b", "", n(it.get("album"))).strip()
    return n(it.get("groupe")) + "|" + re.sub(r" +", " ", a)


def load_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def parse_date(raw):
    if not raw:
        return None
    p = raw.split("-")
    try:
        if len(p) == 1:
            return date(int(p[0]), 12, 31)
        if len(p) == 2:
            y, m = int(p[0]), int(p[1])
            return date(y + (m == 12), (m % 12) + 1, 1) - timedelta(days=1)
        return date(int(p[0]), int(p[1]), int(p[2]))
    except ValueError:
        return None


def fmt_date(raw, prec):
    p = (raw or "").split("-")
    if prec == "year":
        return p[0]
    if prec == "month":
        return f"{MOIS[int(p[1]) - 1]} {p[0]}"
    if prec == "exact":
        return f"{int(p[2])} {MOIS[int(p[1]) - 1]} {p[0]}"
    return "date inconnue"


def fmt_duree(m):
    try:
        m = int(m)
    except (TypeError, ValueError):
        return ""
    if m <= 0:
        return ""
    return f"{m // 60} h {m % 60:02d}" if m >= 60 else f"{m} min"


def is_past(it, ref=None):
    """Vrai si la date de sortie est atteinte au jour « ref » (aujourd'hui par défaut)."""
    d = parse_date(it.get("date"))
    return bool(d) and d <= (ref or TODAY)


def prev_day(prev_data):
    """Jour du passage précédent (enregistré dans sorties-prev.json).
    Sert à repérer les albums dont la date a été atteinte ENTRE deux passages.
    Ancien fichier sans ce champ : on remonte d'une semaine pour rattraper les sorties manquées."""
    try:
        return date.fromisoformat(prev_data.get("jour", ""))
    except (ValueError, TypeError, AttributeError):
        return TODAY - timedelta(days=7)


def noter_vus(vus, items):
    """Retient chaque sortie vue : « vu » = dernier jour où elle était dans la liste,
    « sorti » = date de sortie une fois celle-ci atteinte (donc déjà annoncée, ou sortie avant qu'on la suive)."""
    for it in items:
        d = parse_date(it.get("date"))
        if d and d < TODAY - 2 * RATTRAPAGE:
            continue   # trop ancien pour être annoncé un jour : inutile de s'en souvenir
        e = vus.setdefault(cle_vue(it), {})
        e["vu"] = TODAY.isoformat()
        if is_past(it) and it.get("precision") == "exact":
            e["sorti"] = d.isoformat()


def deja_sorti(e, it):
    """La sortie a-t-elle déjà été annoncée ? (une vraie nouvelle date, plus de 10 jours après, compte comme une autre sortie)"""
    s, d = parse_date((e or {}).get("sorti")), parse_date(it.get("date"))
    return bool(s) and (not d or d <= s + timedelta(days=10))


def artist_info(groupe, rows):
    """Style / pays / langue les plus fréquents parmi tes albums de ce groupe."""
    out = {}
    for f in ("style", "pays", "langue"):
        cnt = {}
        for r in rows:
            if norm(r.get("groupe", "")) == norm(groupe) and (r.get(f) or "").strip():
                cnt[r[f].strip()] = cnt.get(r[f].strip(), 0) + 1
        if cnt:
            out[f] = max(cnt, key=cnt.get)
    return out


def build_embed(it, kind, known, arts_rows):
    g, a = it["groupe"], it["album"]
    k = album_key(g, a)
    info = artist_info(g, arts_rows)
    q = quote(f"{g} {a}")
    fields = []
    fields.append({"name": "Date de sortie", "value": fmt_date(it.get("date"), it.get("precision", "unknown"))
                   + (" *(approximative)*" if it.get("precision") in ("month", "year") else ""), "inline": True})
    if it.get("type") == "ep":
        fields.append({"name": "Format", "value": "EP", "inline": True})
    if fmt_duree(it.get("duree")):
        fields.append({"name": "Durée", "value": fmt_duree(it.get("duree")), "inline": True})
    if info.get("style"):
        fields.append({"name": "Style", "value": info["style"], "inline": True})
    if info.get("pays"):
        fields.append({"name": "Pays", "value": info["pays"], "inline": True})
    if info.get("langue"):
        fields.append({"name": "Langue", "value": info["langue"], "inline": True})
    if known.get(k):
        fields.append({"name": "Chez toi", "value": "Déjà dans la collection" if known[k] == "collection" else "Dans la liste de souhaits", "inline": True})
    if it.get("note"):
        fields.append({"name": "Note", "value": it["note"][:1000], "inline": False})
    links = (f"[Deezer](https://www.deezer.com/search/{q}) · [Bandcamp](https://bandcamp.com/search?q={q})"
             f" · [Metallum](https://www.metal-archives.com/search?searchString={quote(g)}&type=band_name)"
             f" · [Sur le site]({SITE_URL}sorties.html#sorties)")
    fields.append({"name": "Liens", "value": links, "inline": False})

    embed = {
        "title": f"{g} — {a}",
        "url": f"{SITE_URL}sorties.html#sorties",
        "color": {"sorti": 0x4CAF50, "annonce": 0xC9A227, "maj": 0x79C6FF}[kind],
        "fields": fields,
        "footer": {"text": f"Source : {it.get('source', '?')}"},
    }
    cover = it.get("pochette") or ""
    if cover:
        if not cover.startswith("http"):
            cover = SITE_URL + cover.lstrip("/")
        embed["thumbnail"] = {"url": cover}
        embed["image"] = {"url": cover}
    else:
        embed["description"] = "*Pochette pas encore dévoilée*"
    return embed


def send(payload):
    for attempt in range(4):
        r = requests.post(WEBHOOK, json=payload, timeout=30)
        if r.status_code == 429:
            wait = float(r.headers.get("Retry-After", "2"))
            time.sleep(min(wait, 10) + 0.5)
            continue
        if r.status_code >= 400:
            print(f"  ! Discord {r.status_code} : {r.text[:200]}", file=sys.stderr)
        return r.status_code < 400
    return False


def main():
    cur = load_json(CUR_FILE, {}).get("items", [])
    prev_data = load_json(PREV_FILE, None)

    if prev_data is None:
        with open(PREV_FILE, "w", encoding="utf-8") as f:
            json.dump({"items": cur}, f, ensure_ascii=False, indent=0)
        print("Premier passage : photo de départ enregistrée, aucune notification envoyée.")
        return
    prev = {cle_vue(i): i for i in prev_data.get("items", [])}
    avant = prev_day(prev_data)  # « sorti » = pas encore sorti au passage précédent, sorti aujourd'hui
    known = {}
    coll, wish = load_json(COLL_FILE, []), load_json(WISH_FILE, [])
    for r in coll:
        known[album_key(r.get("groupe", ""), r.get("album", ""))] = "collection"
    for r in wish:
        known.setdefault(album_key(r.get("groupe", ""), r.get("album", "")), "wishlist")
    badges = load_json(BADGES_FILE, {})
    exclus = set(badges.get("sorties_exclues", []))
    ignores = set(badges.get("groupes_ignores", []))

    vus = load_json(VUS_FILE, None)
    if vus is None:   # première fois : tout ce qui est connu ou déjà passé dans le journal est réputé annoncé
        vus = {}
        # (sauf ce qui vient de sortir depuis le passage précédent : à annoncer maintenant)
        noter_vus(vus, [i for i in load_json(LOG_FILE, []) + list(prev.values()) if is_past(i, avant) or not is_past(i)])

    events = []
    for it in cur:
        k = album_key(it["groupe"], it["album"])
        if k in exclus or norm(it["groupe"]) in ignores:
            continue
        old, e = prev.get(cle_vue(it)), vus.get(cle_vue(it))
        d = parse_date(it.get("date"))
        recent = not d or d >= TODAY - RATTRAPAGE
        if old is None and e is None:
            # nouvelle entrée ; si elle est déjà sortie depuis longtemps, c'est un rattrapage, pas une annonce
            if recent:
                events.append(("sorti" if is_past(it) else "annonce", it))
        elif (is_past(it) and it.get("precision") == "exact" and recent and not deja_sorti(e, it)
              and (old is None or not is_past(old, avant))):
            events.append(("sorti", it))
        elif old is None:
            continue   # avait disparu et revient : déjà annoncée
        else:
            changes = []
            if (it.get("date") or "") != (old.get("date") or "") or (it.get("precision") or "") != (old.get("precision") or ""):
                if not is_past(it) or is_past(old, avant):  # pas de doublon avec « sorti »
                    changes.append(f"📅 Date : {fmt_date(old.get('date'), old.get('precision', 'unknown'))} → **{fmt_date(it.get('date'), it.get('precision', 'unknown'))}**")
            if it.get("pochette") and not old.get("pochette"):
                changes.append("🖼️ Pochette dévoilée")
            if (it.get("album") or "") != (old.get("album") or ""):
                changes.append(f"✏️ Titre : {old.get('album')} → **{it.get('album')}**")
            if changes and not is_past(it):
                events.append(("maj", dict(it, _changes=changes)))

    if events:
        log = load_json(LOG_FILE, [])
        stamp = TODAY.isoformat()
        for kind, it in events:
            entry = {k: v for k, v in it.items() if not k.startswith("_")}
            entry.update({"kind": kind, "jour": stamp, "changes": it.get("_changes", [])})
            log.append(entry)
        cutoff = (TODAY - timedelta(days=60)).isoformat()
        log = [e for e in log if e.get("jour", "") >= cutoff]
        with open(LOG_FILE, "w", encoding="utf-8") as f:
            json.dump(log, f, ensure_ascii=False, indent=0)

    if not WEBHOOK:
        print("DISCORD_WEBHOOK absent : aucune notification (le secret GitHub n'est pas défini).")
    elif not events:
        print("Rien de nouveau, pas de notification.")
    else:
        events.sort(key=lambda e: ({"sorti": 0, "annonce": 1, "maj": 2}[e[0]], e[1].get("date") or "9999"))
        sent = 0
        for kind, it in events[:MAX_MESSAGES]:
            if kind == "sorti":
                d = parse_date(it.get("date"))
                content = "💿 **Sorti aujourd'hui !**" if d == TODAY else f"💿 **Sorti le {fmt_date(it.get('date'), 'exact')} !**"
            elif kind == "annonce":
                content = "🆕 **Album annoncé**"
            else:
                content = "🔄 **Mise à jour** — " + " · ".join(it.get("_changes", []))
            payload = {"content": MENTION + content, "embeds": [build_embed(it, kind, known, coll + wish)]}
            if USER_ID:
                payload["allowed_mentions"] = {"users": [USER_ID]}
            ok = send(payload)
            sent += ok
            print(f"  {'✓' if ok else '✗'} {kind} : {it['groupe']} — {it['album']}")
            time.sleep(1.2)
        if len(events) > MAX_MESSAGES:
            rest = events[MAX_MESSAGES:]
            icons = {"sorti": "💿", "annonce": "🆕", "maj": "🔄"}
            lines = "\n".join(f"• {icons[kd]} {i['groupe']} — {i['album']} ({fmt_date(i.get('date'), i.get('precision', 'unknown'))})" for kd, i in rest[:40])
            send({"content": f"{MENTION}… et **{len(rest)}** autre(s) :\n{lines}\n{SITE_URL}sorties.html#sorties", "allowed_mentions": {"users": [USER_ID]} if USER_ID else {}})
        print(f"{sent}/{len(events)} notification(s) envoyée(s)")

    with open(PREV_FILE, "w", encoding="utf-8") as f:
        json.dump({"jour": TODAY.isoformat(), "items": cur}, f, ensure_ascii=False, indent=0)
    noter_vus(vus, cur)
    oubli = (TODAY - timedelta(days=365)).isoformat()
    vieux = (TODAY - 2 * RATTRAPAGE).isoformat()
    vus = {k: e for k, e in vus.items() if e.get("vu", "") >= oubli and e.get("sorti", "9999") >= vieux}
    with open(VUS_FILE, "w", encoding="utf-8") as f:
        json.dump(vus, f, ensure_ascii=False, indent=0, sort_keys=True)


if __name__ == "__main__":
    main()

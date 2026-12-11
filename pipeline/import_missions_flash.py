"""Import des missions flash de l'Assemblée nationale, lues sur son site (LOI-125).

Une mission flash se conclut souvent par une « communication » en PDF, sans numéro de
document : elle n'est alors dans aucun dump open data, donc absente de `textes`, et ses
rapporteurs perdaient un rapport de contrôle. Ce script lit chaque mission sur le site
de l'Assemblée et l'écrit dans `missions_flash`, que `activite_elus_mv` et
`activite_elus_annee_mv` comptent comme rapport de contrôle (migration
`2026-12-10_missions_flash.sql`) et que la fiche élu liste avec le lien vers le PDF.

Lancé chaque nuit par `nightly.py` (étape `missions-flash`, avant `score-activite`) :

    python3 -P pipeline/import_missions_flash.py              # lit les nouveautés, écrit
    python3 -P pipeline/import_missions_flash.py --complet    # relit toutes les missions
    python3 -P pipeline/import_missions_flash.py --essai F    # lit tout, écrit F (JSON), rien en base

OÙ LIRE. Quatre endroits, aucun ne suffisant seul (relevé du 2026-12-10) :
  1. les listes « terminées » des huit commissions permanentes ;
  2. leurs listes « en cours », où restent des missions déjà publiées ;
  3. les missions communes (organes `MISINFOCOM` de la base), dont la page dit si elles
     sont « flash » ;
  4. les délégations (outre-mer, droits des enfants), mêmes listes que les commissions.
Commissions et délégations viennent de `organes` (`COMPER`, `DELEG`, ouverts) : une
délégation sans bloc « Missions flash » est simplement passée.

CE QUI COMPTE. Une mission compte (`missions_flash.comptee`, colonne calculée) si elle a
au moins un rapporteur, un PDF daté et aucun rapport numéroté. Au moindre doute, elle ne
compte pas :
  - rapporteurs : les rôles de la page composition qui contiennent « rapporteur » ;
    présidents et simples membres sont écartés (programmation militaire : 11 députés,
    2 rapporteurs). `CORRECTIONS_RAPPORTEURS` ajoute ceux que la page oublie ;
  - PDF : la communication (`typeDocument=CMF`) ; sans communication, le seul PDF de la
    mission s'il est unique ; sinon aucun. Sa date est celle de la liste des documents ;
  - un rapport d'information numéroté lié à la mission la fait compter par `textes`, une
    seule fois (sécurité des Jeux olympiques, n° 1156).

CADENCE. Une page toutes les 2,5 s (`telecharger_page`), l'Assemblée répondant 429 vers
la 130e page enchaînée. Chaque nuit, les listes seules (une quarantaine de pages), puis
les missions inconnues, encore en cours ou sans PDF : quatre pages chacune. Celles qui
comptent déjà sont vérifiées par leur seule page d'accueil (une trentaine de pages) : un
rapport numéroté paru depuis les fait relire, sinon elles compteraient en double avec ce
rapport jusqu'au lundi (seule page qui montre ce rapport dans 11 cas sur 11, relevé du
2026-12-10, contre 9 pour la page des documents). Le lundi (`VERIF_COMPLETE`) ou avec
`--complet`, toutes les missions sont relues. Une mission
disparue du site garde sa ligne : rien n'est jamais supprimé.

ÉCRITURE. Une requête, qui n'écrit que les lignes qui changent (`IS DISTINCT FROM`) :
une seconde passe n'écrit rien. Échec (code 1, donc alerte du bilan) si aucune mission
n'est trouvée, si aucune ne compte en base après l'écriture, si plus de la moitié d'au
moins 10 missions lues ont échoué, ou si plus de la moitié des listes ont échoué. Une
liste ou une mission en échec isolé est passée et se relit la nuit suivante.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from datetime import date
from pathlib import Path
from urllib.parse import quote, urljoin

import requests
from bs4 import BeautifulSoup
from dotenv import load_dotenv

sys.path.insert(0, str(Path(__file__).resolve().parent))
load_dotenv(dotenv_path=Path(__file__).resolve().parent.parent / ".env.local")
from _db import connexion, lire  # noqa: E402
from _telechargement import telecharger_page  # noqa: E402

SITE = "https://www.assemblee-nationale.fr"
MOIS = (
    "janvier février mars avril mai juin juillet août septembre octobre novembre décembre"
).split()
STATUTS = ("termine", "en-cours")

# Rapporteurs que la page composition ne liste pas, mais que le PDF de la mission nomme.
# Clé : dernier segment du chemin de la mission. Relevé du 2026-12-10 : la page de la
# mission commune sur les artistes-auteurs ne liste que PA720838, sa communication
# nomme deux rapporteures.
CORRECTIONS_RAPPORTEURS: dict[str, list[str]] = {
    "mic-flash-revenu-artistes-auteurs": ["PA719736"],
}


def page(chemin: str) -> BeautifulSoup:
    """Page du site, analysée. Lève sur toute réponse autre que 2xx. Certains chemins
    contiennent une espace (`/documents/mf fdva/…`), d'où `quote`."""
    return BeautifulSoup(telecharger_page(urljoin(SITE, quote(chemin, safe="/:?=&%"))), "lxml")


def liens(soupe: BeautifulSoup) -> list[str]:
    return [a["href"] for a in soupe.find_all("a", href=True)]


def chemin_local(href: str) -> str:
    """`/dyn/…` d'un lien, qu'il soit absolu ou relatif."""
    return href[len(SITE):] if href.startswith(SITE) else href


def date_francaise(texte: str) -> str | None:
    """Première date « 18 février 2026 » (ou « 1er ») du texte, en ISO, ou None."""
    for jour, mois, annee in re.findall(r"(\d{1,2})(?:er)? (\w+) (\d{4})", texte):
        if mois.lower() in MOIS:
            return date(int(annee), MOIS.index(mois.lower()) + 1, int(jour)).isoformat()
    return None


# ===================================================================
# Listes de missions
# ===================================================================


def organes_a_lire(conn) -> tuple[list[tuple[str, str]], list[str]]:
    """`([(uid, code_type)] des commissions et délégations, [uid] des missions communes)`,
    triés : le premier organe qui liste une mission lui donne son `organe_ref`."""
    listes = lire(conn, """
        SELECT uid, code_type FROM organes
        WHERE code_type IN ('COMPER', 'DELEG') AND date_fin IS NULL
        ORDER BY code_type DESC, uid
    """)
    communes = lire(conn, """
        SELECT uid FROM organes
        WHERE code_type = 'MISINFOCOM' AND legislature = '17'
        ORDER BY uid
    """)
    return [(o["uid"], o["code_type"]) for o in listes], [o["uid"] for o in communes]


def missions_listees(organe: str, code_type: str) -> dict[str, str]:
    """`{chemin de mission: statut}` des listes « terminées » et « en cours » d'une
    commission ou d'une délégation. `{}` pour une délégation sans missions flash ; lève
    pour une commission, qui en a toujours eu : la forme du site aurait changé."""
    accueil = liens(page(f"/dyn/org/{organe}"))
    bloc = next((h for h in accueil if "/organes?typeOrgane=mission-flash" in h), None)
    if bloc is None:
        if code_type == "COMPER":
            raise RuntimeError(f"{organe} : bloc « Missions flash » introuvable")
        return {}
    base = chemin_local(bloc.split("/organes?")[0])
    motif = re.compile(re.escape(base) + r"/(?!organes|documents|agenda|composition|actualites)[a-z-]+/[^?/#]+$")
    trouvees: dict[str, str] = {}
    for statut in STATUTS:
        liste = [chemin_local(h) for h in liens(page(f"{base}/organes?typeOrgane=mission-flash&statut={statut}"))]
        # Les listes tenaient sur une page au 2026-12-10 : si elles se paginent un jour,
        # on le dit au lieu de perdre la suite en silence.
        if any("mission-flash" in h and "offset=" in h for h in liste):
            raise RuntimeError(f"{organe} : la liste {statut} est paginée, la suite ne serait pas lue")
        for h in sorted({h for h in liste if motif.match(h)}):
            trouvees.setdefault(h, statut)
    return trouvees


def mission_commune(organe: str) -> str | None:
    """Chemin de la page d'une mission commune, d'après son lien « composition »."""
    for h in liens(page(f"/dyn/org/{organe}")):
        h = chemin_local(h)
        if h.startswith("/dyn/17/organes/missions-information/") and h.endswith("/composition"):
            return h[: -len("/composition")]
    return None


# ===================================================================
# Une mission
# ===================================================================


def rapporteurs(soupe: BeautifulSoup) -> list[str]:
    """Députés dont le rôle (titre `h2` qui les précède) contient « rapporteur ».

    La page répète la composition dans plusieurs présentations : le premier rôle lu
    pour un député est gardé."""
    roles: dict[str, str] = {}
    role = ""
    for element in soupe.find_all(["h2", "a"]):
        if element.name == "h2":
            role = element.get_text(" ", strip=True)
            continue
        trouve = re.search(r"OMC_(PA\d+)", element.get("href") or "")
        if trouve:
            roles.setdefault(trouve.group(1), role)
    return sorted(uid for uid, r in roles.items() if "rapporteur" in r.lower())


def documents(soupe: BeautifulSoup) -> list[tuple[str, str | None]]:
    """`[(adresse du PDF, date ISO ou None)]` des blocs de la liste des documents."""
    trouves = []
    for bloc in soupe.select("div.an-bloc._style-liste-document"):
        for h in liens(bloc):
            if chemin_local(h).startswith("/dyn/17/documents/") and h.endswith("_document.pdf"):
                trouves.append((urljoin(SITE, chemin_local(h)), date_francaise(bloc.get_text(" ", strip=True))))
    return sorted(set(trouves))


def choisir_pdf(communications: list[tuple[str, str | None]],
                tous: list[tuple[str, str | None]]) -> tuple[str | None, str | None]:
    """Le PDF qui fait foi et sa date : la première communication datée, sinon le seul
    PDF daté de la mission. Plusieurs PDF sans communication : doute, aucun."""
    candidats = [d for d in communications if d[1]] or ([d for d in tous if d[1]] if len(tous) == 1 else [])
    if not candidats:
        return None, None
    url, jour = min(candidats, key=lambda d: (d[1], d[0]))
    return url, jour


def numeros_de_rapport(soupe: BeautifulSoup) -> list[int]:
    """Numéros des rapports d'information numérotés liés depuis une page de mission."""
    return sorted({int(n) for h in liens(soupe) for n in re.findall(r"/l17b(\d+)_rapport", h)})


def rapport_paru(chemin: str) -> bool:
    """Vrai si la page d'accueil d'une mission comptée lie désormais un rapport numéroté :
    elle doit alors être relue, pour cesser de compter par `missions_flash`."""
    return bool(numeros_de_rapport(page(chemin)))


def lire_mission(chemin: str, exiger_flash: bool = False) -> dict | None:
    """Lit les quatre pages d'une mission et rend la ligne de `missions_flash`, sans
    `organe_ref`. `exiger_flash` (mission commune) : `None` dès la page d'accueil si son
    titre ne dit pas « flash », sans lire les trois autres pages : une mission commune
    ordinaire n'est jamais écrite, donc relue chaque nuit."""
    accueil = page(chemin)
    titre = accueil.title.get_text().split(" - ")[0].strip() if accueil.title else ""
    if exiger_flash and "flash" not in titre.lower():
        return None
    composition = page(f"{chemin}/composition")
    soupe_documents = page(f"{chemin}/documents")
    communications = documents(page(f"{chemin}/documents?typeDocument=CMF"))
    pdf_url, jour = choisir_pdf(communications, documents(soupe_documents))
    numeros = sorted(set(numeros_de_rapport(accueil)) | set(numeros_de_rapport(soupe_documents)))
    noms = set(rapporteurs(composition)) | set(CORRECTIONS_RAPPORTEURS.get(chemin.rsplit("/", 1)[-1], []))
    return {
        "page": chemin,
        "titre": titre,
        "rapporteurs_refs": sorted(noms),
        "pdf_url": pdf_url,
        "date_document": jour,
        "rapport_numero": numeros[0] if numeros else None,
    }


# ===================================================================
# Écriture
# ===================================================================

ECRIRE = """
WITH v AS (
  SELECT * FROM jsonb_to_recordset(%s::jsonb) AS v(
    page text, titre text, organe_ref text, rapporteurs_refs text[],
    pdf_url text, date_document date, rapport_numero integer)
)
INSERT INTO missions_flash AS t (page, titre, organe_ref, rapporteurs_refs, pdf_url, date_document, rapport_numero)
SELECT page, titre, organe_ref, rapporteurs_refs, pdf_url, date_document, rapport_numero FROM v
ON CONFLICT (page) DO UPDATE SET
  titre = excluded.titre, organe_ref = excluded.organe_ref,
  rapporteurs_refs = excluded.rapporteurs_refs, pdf_url = excluded.pdf_url,
  date_document = excluded.date_document, rapport_numero = excluded.rapport_numero,
  updated_at = now()
WHERE ROW(t.titre, t.organe_ref, t.rapporteurs_refs, t.pdf_url, t.date_document, t.rapport_numero)
  IS DISTINCT FROM ROW(excluded.titre, excluded.organe_ref, excluded.rapporteurs_refs,
                       excluded.pdf_url, excluded.date_document, excluded.rapport_numero)
"""


def ecrire(conn, missions: list[dict]) -> int:
    """Une requête pour toutes les missions (une cinquantaine de lignes, quelques Ko) ;
    rend le nombre de lignes insérées ou changées."""
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(ECRIRE, (json.dumps(missions, ensure_ascii=False),))
        return cur.rowcount


# ===================================================================
# Main
# ===================================================================


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--complet", action="store_true", help="relire toutes les missions")
    parser.add_argument("--essai", metavar="FICHIER", help="tout lire, écrire le JSON, rien en base")
    args = parser.parse_args()
    complet = args.complet or bool(args.essai) or bool(os.getenv("VERIF_COMPLETE"))

    # Connexion fermée pendant les minutes de lecture du site : une connexion inactive
    # aussi longtemps peut tomber en route (tunnel, SSL), et l'écriture en rouvre une.
    with connexion() as conn:
        listes, communes = organes_a_lire(conn)
        connues = {} if args.essai else {
            m["page"]: m for m in lire(conn, "SELECT page, pdf_url, rapport_numero FROM missions_flash")
        }

    # (chemin, organe, statut) ; statut None pour une mission commune. Une page de liste
    # en échec réseau (`telecharger_page` ne reprend que les 429) est passée : rien n'est
    # supprimé, ses missions restent en base et se relisent la nuit suivante. Le
    # `RuntimeError` d'un site qui a changé de forme, lui, arrête l'étape.
    candidates: dict[str, tuple[str, str | None]] = {}
    listes_en_echec: list[str] = []
    for organe, code_type in listes:
        try:
            trouvees = missions_listees(organe, code_type)
        except requests.RequestException as e:
            listes_en_echec.append(organe)
            print(f"   ❌ liste {organe} : {type(e).__name__} {e}", flush=True)
            continue
        for chemin, statut in trouvees.items():
            candidates.setdefault(chemin, (organe, statut))
    for organe in communes:
        try:
            chemin = mission_commune(organe)
        except requests.RequestException as e:
            listes_en_echec.append(organe)
            print(f"   ❌ mission commune {organe} : {type(e).__name__} {e}", flush=True)
            continue
        if chemin:
            candidates.setdefault(chemin, (organe, None))
    if not candidates:
        raise RuntimeError("aucune mission flash trouvée : la forme du site a dû changer")

    def a_relire(chemin: str, statut: str | None) -> bool:
        connue = connues.get(chemin)
        if (complet or connue is None or statut == "en-cours"
                or (connue["pdf_url"] is None and connue["rapport_numero"] is None)):
            return True
        if connue["pdf_url"] is not None and connue["rapport_numero"] is None:
            try:
                return rapport_paru(chemin)
            except requests.RequestException as e:  # revérifiée la nuit suivante
                print(f"   ❌ vérification {chemin} : {type(e).__name__} {e}", flush=True)
        return False

    lues, echecs = [], []
    for chemin, (organe, statut) in sorted(candidates.items()):
        if not a_relire(chemin, statut):
            continue
        try:
            # Une mission commune n'est gardée que si sa page la dit « flash ».
            mission = lire_mission(chemin, exiger_flash=statut is None)
        except Exception as e:  # une page en échec se relit la nuit suivante
            echecs.append(chemin)
            print(f"   ❌ {chemin} : {type(e).__name__} {e}", flush=True)
            continue
        if mission is None:
            continue
        lues.append({**mission, "organe_ref": organe})

    comptees = [m for m in lues if m["rapporteurs_refs"] and m["pdf_url"] and m["date_document"]
                and m["rapport_numero"] is None]
    print(f"{len(candidates)} missions listées, {len(lues)} lues ({len(comptees)} comptées), "
          f"{len(echecs)} en échec", flush=True)

    if args.essai:
        with open(args.essai, "w", encoding="utf-8") as sortie:
            json.dump(lues, sortie, ensure_ascii=False, indent=1)
        return 0

    with connexion() as conn:
        ecrites = ecrire(conn, lues) if lues else 0
        total = lire(conn, "SELECT count(*) FILTER (WHERE comptee) AS n FROM missions_flash")[0]["n"]
    print(f"{ecrites} lignes écrites ; {total} missions comptées en base", flush=True)
    if total == 0:
        raise RuntimeError("aucune mission flash comptée en base")
    # Au moins 10 lectures avant de juger, comme `decouper_textes.py` : une nuit ordinaire
    # ne relit que deux ou trois missions, et un seul échec passager y ferait la moitié.
    lectures = len(echecs) + len(lues)
    if lectures >= 10 and len(echecs) * 2 > lectures:
        print(f"Plus de la moitié des missions en échec ({len(echecs)})", flush=True)
        return 1
    pages_de_listes = len(listes) + len(communes)
    if listes_en_echec and len(listes_en_echec) * 2 > pages_de_listes:
        print(f"Plus de la moitié des listes en échec ({len(listes_en_echec)})", flush=True)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

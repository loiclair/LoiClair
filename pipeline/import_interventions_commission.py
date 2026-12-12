"""Compte les interventions des élus en commission, à l'Assemblée et au Sénat (LOI-124).

Aucune chambre ne publie ses comptes rendus de commission en open data groupé : on lit une
page HTML par compte rendu, et on y repère les paragraphes qui commencent par le nom d'un
orateur.

- **Assemblée** : les réunions viennent d'`Agenda.json.zip` (même filtre que
  `import_reunions_an.py`), hors groupes d'amitié, groupes d'études et CMP ; chaque
  `compteRenduRef` donne `https://www.assemblee-nationale.fr/dyn/opendata/<ref>.html`, une
  page par réunion. L'orateur est en gras en tête de paragraphe ; son nom se résout sur la
  feuille de présence de la réunion, puis sur tous les participants de l'agenda.
- **Sénat** : les organes du périmètre se lisent dans `activite` d'`export_sens.zip`
  (chargé par `sync_senat.py`) ; leurs pages donnent les comptes rendus, une page par
  semaine et par organe. L'orateur est en `<strong>`, avec ou sans lien vers sa fiche
  (`senateur/<slug><matricule>.html`) ; le matricule le rattache, à défaut son nom.

Écrit `commission_comptes_rendus` (une ligne par page lue) et `commission_interventions`
(un paragraphe d'orateur par ligne, sans le texte), puis appelle
`recalc_nb_interventions_commission()`, qui applique la règle de comptage (plus de 20 mots,
hors présidence, bornes du mandat) et écrit `acteurs.nb_interventions_commission`.

Une page dont l'empreinte n'a pas changé n'écrit rien. Une nuit lit les comptes rendus
nouveaux (et, au Sénat, relit les semaines récentes, que le Sénat complète au fil des
jours), sous un plafond de pages par chambre ; le rattrapage initial se lance à la main.

Usage :
    python import_interventions_commission.py                     # la nuit
    python import_interventions_commission.py --rattrapage --plafond 0   # tout l'historique
    python import_interventions_commission.py --chambre an --cache DIR   # pages gardées sur disque
    python import_interventions_commission.py --relire --rattrapage --plafond 0 --cache DIR  # double passe
"""

from __future__ import annotations

import argparse
import collections
import datetime
import hashlib
import html
import io
import json
import re
import sqlite3
import sys
import unicodedata
import zipfile
from pathlib import Path

import requests
from dotenv import load_dotenv

sys.path.insert(0, str(Path(__file__).resolve().parent))
load_dotenv(dotenv_path=Path(__file__).resolve().parent.parent / ".env.local")
from _alertes import signaler_anomalie  # noqa: E402
from psycopg.types.json import Json  # noqa: E402

from _db import connexion, lire  # noqa: E402
from _sync_cache import upsert_si_change  # noqa: E402
from _telechargement import telecharger  # noqa: E402

# ===================================================================
# Configuration
# ===================================================================

URL_AGENDA = "https://data.assemblee-nationale.fr/static/openData/repository/17/vp/reunions/Agenda.json.zip"
URL_CR_AN = "https://www.assemblee-nationale.fr/dyn/opendata/{ref}.html"
URL_SENAT = "https://www.senat.fr"

# Changer l'analyse (parseur, règle de présidence, résolution des noms) incrémente ce
# numéro : les pages lues par une version antérieure sont relues, sous le plafond de nuit.
VERSION_ANALYSE = 1

# Organes de l'Assemblée exclus faute de compte rendu publié (décision du 2026-12-10) :
# groupes d'amitié, groupes d'études (à vocation internationale ou non), CMP.
CODES_TYPE_EXCLUS_AN = {"GA", "GE", "GEVI", "CMP"}

# Même périmètre au Sénat : celui de `sync_senat.COMMISSION_TYPACTCOD`, moins les CMP,
# les groupes interparlementaires d'amitié (GIA) et les groupes d'études (ETUDES).
TYPACTCOD_SENAT = ("COM_PERMANENTE", "COM_SPECIALE", "COM_ENQUETE", "COM_EURO",
                   "MISSION", "MECSS", "DELEGATION")
CATACTCOD_EXCLUES_SENAT = ("AUDRAP", "DEPLACEMENT")

# Début des fenêtres de mandat, celles de `recalc_nb_prises_parole()`.
DEBUT_SENAT = datetime.date(2023, 10, 2)

# Les huit commissions permanentes du Sénat publient leurs comptes rendus dans une liste
# à elles, que leur page d'organe ne relie pas toujours. La MECSS publie dans celle des
# affaires sociales.
LISTES_SENAT = {"FINC": "finances", "LOIS": "lois", "CAE": "economie", "SOCI": "affaires-sociales",
                "AFCL": "culture", "CDD": "developpement-durable", "ETRD": "affaires-etrangeres",
                "AFEU": "affaires-europeennes"}

# Une semaine du Sénat se complète au fil des jours : ses pages sont relues pendant ce délai.
JOURS_RELECTURE_SENAT = 28
# Un organe sans réunion depuis ce délai ne voit plus sa page relue la nuit (le rattrapage
# les lit toutes) : une commission d'enquête close ne publie plus rien.
JOURS_ORGANE_ACTIF = 90

# Pages lues au plus par chambre et par nuit, pour tenir dans le budget de minutes GitHub :
# l'Assemblée impose 2,5 s entre deux pages (`decouper_textes.DELAI_PAR_SITE`), donc 200
# pages y prennent un peu plus de 8 minutes. Une nuit ordinaire en lit quelques dizaines.
PLAFOND_PAGES = 200

# Seuil d'alerte du rattachement des orateurs qui sont des élus probables (voir
# `taux_rattachement`), compté sur les pages lues dans la nuit, à partir de cet effectif.
SEUIL_RATTACHEMENT = 0.95
EFFECTIF_MIN_ALERTE = 50

# Part de pages sans orateur (hors renvoi vidéo) au-delà de laquelle une nuit alerte, à
# partir de cet effectif. Mesuré le 2026-12-10 sur un échantillon par type d'organe :
# 24 pages vides sur 94 à l'Assemblée, dont 4 hors renvoi vidéo (article 88, réunion résumée) ;
# 1 sur 177 au Sénat.
PART_VIDES_MAX = 0.3
PAGES_MIN_ALERTE_VIDES = 10



# ===================================================================
# Normalisation des noms
# ===================================================================

def norm(s: str) -> str:
    """Minuscules sans accents ni ponctuation (hors apostrophe et tiret), espaces simples."""
    s = unicodedata.normalize("NFD", s.replace(" ", " ").replace(" ", " ").replace("’", "'"))
    s = "".join(c for c in s if unicodedata.category(c) != "Mn").lower()
    return re.sub(r"\s+", " ", re.sub(r"[^a-z' -]", " ", s)).strip()


def cle_nom(s: str) -> str:
    """Clé d'un nom complet, indépendante de l'ordre prénom / nom et des tirets."""
    return " ".join(sorted(norm(s).replace("-", " ").replace("'", " ").split()))


def texte_brut(fragment: str) -> str:
    """Texte d'un fragment HTML, entités décodées, espaces fusionnées."""
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", fragment)).replace(" ", " ").split())


def nettoyer_libelle(libelle: str) -> str:
    """Libellé d'orateur tel qu'écrit en base : sans l'espace qui précède parfois une
    virgule au Sénat (« Mme Corinne Imbert , rapporteure ») ni la ponctuation finale
    (« M. Stéphane Lardy. - »), coupé à 250 caractères."""
    return re.sub(r"[\s.\-–]+$", "", re.sub(r"\s+,", ",", libelle))[:250]


def empreinte_paragraphe(texte: str) -> str:
    """Empreinte courte d'un paragraphe, pour reconnaître le même dans deux comptes rendus."""
    return hashlib.sha256(" ".join(texte.split()).encode("utf-8")).hexdigest()[:16]


class Annuaire:
    """Noms des élus connus de la base, pour rattacher un orateur à son `uid`.

    `par_nom` : clé de nom → uids (deux homonymes donnent deux uids, jamais un choix au
    hasard). `matricules` : matricule du Sénat (majuscules) → uid.
    """

    def __init__(self, lignes: list[dict]):
        self.par_nom: dict[str, set[str]] = collections.defaultdict(set)
        self.matricules: dict[str, str] = {}
        self.uids: set[str] = set()
        self.senateurs: set[str] = set()
        for a in lignes:
            self.uids.add(a["uid"])
            self.par_nom[cle_nom(f"{a.get('prenom') or ''} {a.get('nom') or ''}")].add(a["uid"])
            if a.get("matricule_senat"):
                self.matricules[a["matricule_senat"].strip().upper()] = a["uid"]
                self.senateurs.add(a["uid"])

    def resoudre(self, nom: str, preferes: set[str], repli: set[str]) -> tuple[str | None, int]:
        """uid d'un nom, cherché d'abord parmi `preferes`, puis parmi `repli`.

        Rend `(uid, candidats)` : `candidats` vaut 0 pour un nom inconnu, plus de 1 pour
        un nom ambigu (uid alors None).
        """
        uids = self.par_nom.get(cle_nom(nom), set())
        for groupe in (preferes, repli):
            cand = uids & groupe
            if len(cand) == 1:
                return next(iter(cand)), 1
            if len(cand) > 1:
                return None, len(cand)
        return None, len(uids)

    def elu_probable(self, libelle: str, groupe: set[str]) -> bool:
        """Vrai si prénom et nom d'un élu de `groupe` figurent tous dans `libelle`.

        Sert au seul taux de rattachement : un orateur inconnu qui porte le nom d'un élu
        compte comme un raté, un invité (ministre, directeur, expert) n'y entre pas.
        """
        jetons = set(cle_nom(libelle).split())
        if len(jetons) < 2:
            return False
        for cle, uids in self.par_nom.items():
            if uids & groupe and set(cle.split()) <= jetons and len(cle.split()) >= 2:
                return True
        return False


# ===================================================================
# Analyse d'un compte rendu de l'Assemblée
# ===================================================================

_GRAS_AN = re.compile(r'^\s*((?:<span style="[^"]*font-weight:bold[^"]*">[^<]*</span>\s*)+)', re.S)
_CIVILITE = re.compile(r"^(?:m|mme|mmes|mm)\.? ")
# « M. le président », « Mme la vice-présidente », « M. le coprésident Untel » : un rôle
# de la réunion, nommé ou non. « M. le président du conseil d'administration » (un invité)
# est écarté par `_INVITE`.
_ROLE = re.compile(
    r"^(?:m|mme)\.? (?:le|la) (rapporteure generale|rapporteur general|rapporteure|rapporteur|"
    r"co-?presidente|co-?president|vice-presidente|vice-president|presidente|president)\b\.?(.*)$")
_INVITE = re.compile(r"^(?:du|de|des|d')\b")
_PRESIDENCE_AN = re.compile(r"^presidence (?:de |d')?(?:m|mme)\.? (.+)$")
# « (Mme Perrine Goulet, rapporteure) », dans le sommaire ou l'annonce d'un point de l'ordre du jour.
_RAPPORTEUR_CITE = re.compile(r"(?:m|mme)\.? ([^,();]+?), (rapporteure? generale?|rapporteure?)\b")
# Qualité qui suit le nom quand l'orateur préside : « Mme Muriel Jourda, présidente. »
_QUALITE_PRESIDENCE = re.compile(r"^,\s*(?:vice-|co-?)?presidente?\.?$")


def plat(s: str) -> str:
    """Minuscules sans accents, espaces simples, ponctuation gardée (les règles en ont besoin)."""
    s = unicodedata.normalize("NFD", s.replace("\u00a0", " ").replace("\u202f", " ").replace("’", "'"))
    s = "".join(c for c in s if unicodedata.category(c) != "Mn").lower()
    return " ".join(s.replace("\u2011", "-").split())


def _role_normalise(role: str) -> str:
    """« rapporteure générale » → « rapporteur general », « vice-présidente » → « president »."""
    if role.startswith("rapporteur"):
        return "rapporteur general" if "general" in role else "rapporteur"
    return "president"


def decouper_libelle(libelle: str) -> tuple[str, str, str | None, str]:
    """Découpe un libellé d'orateur aplati par `plat`.

    Rend `(nom, qualite, role, suite)` : `nom` sans civilité (vide pour un rôle sans nom),
    `qualite` ce qui suit le nom (« , rapporteur. », « (lfi-nfp). »), `role` le rôle
    normalisé d'un libellé « M. le … » (None sinon, « invite » pour « M. le président du
    … »), `suite` le nom qui suit le rôle.
    """
    tete, _, reste = libelle.partition(",")
    if "(" in tete:
        tete, _, r2 = tete.partition("(")
        reste = "(" + r2 + ("," + reste if reste else "")
        qualite = reste
    else:
        qualite = ("," + reste) if reste or "," in libelle else ""
    tete = tete.strip().rstrip(" .")
    m = _ROLE.match(tete)
    if m:
        suite = m.group(2).strip().rstrip(" .")
        if _role_normalise(m.group(1)) == "president" and _INVITE.match(suite):
            return "", qualite.strip(), "invite", suite
        return suite, qualite.strip(), _role_normalise(m.group(1)), suite
    return _CIVILITE.sub("", tete).strip(), qualite.strip(), None, ""


def analyser_cr_an(page: str, participants: set[str], deputes: set[str], annuaire: Annuaire) -> list[dict]:
    """Paragraphes d'orateur d'un compte rendu de l'Assemblée, dans l'ordre de la page.

    `participants` : uids de la feuille de présence de la réunion, préférés pour résoudre
    un nom ; `deputes` : tous les participants de l'agenda (hors CMP), en repli.

    Un rôle sans nom (« M. le rapporteur général ») prend le dernier nom vu sous ce rôle
    dans la page ; « M. le président » prend, à défaut, la présidence annoncée (« Présidence
    de M. Untel », en tête puis à chaque changement de fauteuil) ; « M. le rapporteur », le
    rapporteur cité par le sommaire ou l'annonce du point en cours, s'il est seul.

    Rend des dicts `orateur`, `acteur_uid`, `est_presidence`, `nb_mots`, `empreinte`,
    `candidats` (0 inconnu, >1 ambigu) et `elu_probable`.
    """
    president: str | None = None
    derniers: dict[str, str] = {}

    def noter_rapporteurs(texte: str) -> None:
        """Retient le rapporteur cité par l'annonce d'un point, s'il est seul de son rôle."""
        cites: dict[str, set[str]] = collections.defaultdict(set)
        for m in _RAPPORTEUR_CITE.finditer(texte):
            cites[_role_normalise(m.group(2))].add(m.group(1).strip())
        for role, noms in cites.items():
            if len(noms) == 1:
                derniers[role] = next(iter(noms))

    sortie: list[dict] = []
    for m_para in re.finditer(r"<p([^>]*)>(.*?)</p>", page, re.S):
        attributs, corps = m_para.group(1), m_para.group(2)
        brut = plat(texte_brut(corps))
        if "assnatCRPRESIDENT" in attributs or (brut.startswith("presidence") and len(brut) < 200):
            m = _PRESIDENCE_AN.match(brut.split(",")[0].strip().rstrip(" ."))
            if m:
                president = m.group(1).strip()
            continue
        m = _GRAS_AN.match(corps)
        if not m:
            noter_rapporteurs(brut)
            continue
        libelle = texte_brut(m.group(1))
        lib = plat(libelle)
        if not _CIVILITE.match(lib) or len(lib) > 250:
            continue  # intertitre, article, tableau
        reste = texte_brut(corps[m.end():])
        nom, qualite, role, suite = decouper_libelle(lib)
        est_presidence = False
        if role in ("president", "rapporteur", "rapporteur general"):
            est_presidence = role == "president"
            if suite:
                derniers[role] = suite
            nom = suite or derniers.get(role) or (president if role == "president" else None) or ""
        elif role is None:
            q = qualite.lstrip(", ").rstrip(" .")
            if _QUALITE_PRESIDENCE.match(qualite):
                est_presidence = True
                derniers["president"] = nom
            elif q.startswith(("rapporteur general", "rapporteure generale")):
                derniers["rapporteur general"] = nom
            elif q.startswith("rapporteur"):
                derniers["rapporteur"] = nom
        uid, candidats = annuaire.resoudre(nom, participants, deputes) if nom else (None, 0)
        sortie.append({
            "orateur": nettoyer_libelle(libelle),
            "acteur_uid": uid,
            "est_presidence": est_presidence,
            "nb_mots": len(reste.split()),
            "empreinte": empreinte_paragraphe(reste),
            "candidats": candidats,
            "elu_probable": uid is not None or candidats > 1 or role in ("rapporteur", "rapporteur general")
                            or annuaire.elu_probable(libelle, deputes),
        })
    return sortie


# ===================================================================
# Analyse d'une page hebdomadaire du Sénat
# ===================================================================

_MOIS = {m: i + 1 for i, m in enumerate(
    ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre",
     "octobre", "novembre", "decembre"])}
# « Mercredi 19 février 2025 », parfois sans le jour de la semaine (« 1er avril 2025 »).
_JOUR_SENAT = re.compile(r"^(?:(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche) )?(\d{1,2})(?:er)? ([a-z]+) (\d{4})$")
_BLOC_SENAT = re.compile(r"<h2[^>]*>(.*?)</h2>|<p[^>]*>(.*?)</p>", re.S | re.I)
# Tête d'un paragraphe d'orateur : liens et `<strong>` enchaînés, avant le tiret.
_TETE_SENAT = re.compile(r"^\s*((?:<a\s[^>]*>|</a>|<strong>.*?</strong>|\s)+)", re.S | re.I)
_LIEN_SENATEUR = re.compile(r"senateur/[^\"'>\s]*?(\d{5}[a-z])\.html", re.I)


def decoder(contenu: bytes) -> str:
    """Le Sénat sert encore des pages en latin-1 à côté de l'UTF-8 ; l'en-tête HTTP ne le
    dit pas toujours. Une page UTF-8 qui contient des accents porte des octets 0xC3."""
    try:
        return contenu.decode("utf-8")
    except UnicodeDecodeError:
        return contenu.decode("latin-1")


def analyser_cr_senat(page: str, lundi: datetime.date, annuaire: Annuaire) -> list[dict]:
    """Paragraphes d'orateur d'une page hebdomadaire du Sénat, datés par l'intertitre du
    jour qui les précède (`<h2>Mercredi 19 février 2025</h2>`), à défaut le lundi de la semaine.

    L'orateur se rattache par le matricule du lien vers sa fiche, à défaut par son nom
    parmi les sénateurs connus. La présidence se lit dans la qualité : « Mme Muriel
    Jourda, présidente. » sans complément, ou « M. le président ». Rend les mêmes clés
    qu'`analyser_cr_an`, plus `date`.
    """
    jour = lundi
    sortie: list[dict] = []
    senateurs = annuaire.senateurs
    for bloc in _BLOC_SENAT.finditer(page):
        if bloc.group(1) is not None:
            m = _JOUR_SENAT.match(plat(texte_brut(bloc.group(1))))
            if m and m.group(2) in _MOIS:
                try:
                    lu = datetime.date(int(m.group(3)), _MOIS[m.group(2)], int(m.group(1)))
                except ValueError:
                    lu = lundi
                # Un intertitre hors de la semaine est une coquille de la page (constaté :
                # « 10 avril 2024 » dans la semaine du 26 février 2024) : le lundi le remplace.
                jour = lu if 0 <= (lu - lundi).days <= 6 else lundi
            continue
        corps = bloc.group(2)
        tete = _TETE_SENAT.match(corps)
        if not tete or "<strong" not in tete.group(1).lower():
            continue
        # Le tiret qui sépare l'orateur de son texte tombe parfois dans la tête
        # (« M. Stéphane Lardy. - », voir `nettoyer_libelle`) : laissé, il ferait manquer
        # la qualité « , présidente. » à `_QUALITE_PRESIDENCE`.
        libelle = texte_brut(tete.group(1)).rstrip(" .-–")
        lib = plat(libelle)
        if not _CIVILITE.match(lib) or len(lib) > 250:
            continue
        reste = texte_brut(corps[tete.end():]).lstrip(" .-–")
        lien = _LIEN_SENATEUR.search(tete.group(1))
        nom, qualite, role, _ = decouper_libelle(lib)
        est_presidence = role == "president" or bool(_QUALITE_PRESIDENCE.match(qualite))
        uid, candidats = None, 0
        if lien and lien.group(1).upper() in annuaire.matricules:
            uid, candidats = annuaire.matricules[lien.group(1).upper()], 1
        elif nom:
            uid, candidats = annuaire.resoudre(nom, senateurs, set())
        sortie.append({
            "date": jour,
            "orateur": nettoyer_libelle(libelle),
            "acteur_uid": uid,
            "est_presidence": est_presidence,
            "nb_mots": len(reste.split()),
            "empreinte": empreinte_paragraphe(reste),
            "candidats": candidats,
            "elu_probable": uid is not None or candidats > 1 or bool(lien)
                            or annuaire.elu_probable(libelle, senateurs),
        })
    return sortie


# ===================================================================
# Lecture des pages
# ===================================================================

class Lecteur:
    """Télécharge les pages à la cadence de leur site, en gardant au besoin une copie sur
    disque (`--cache`) : un rattrapage interrompu, ou une mise au point du parseur, ne
    relit pas l'Assemblée."""

    def __init__(self, cache: Path | None):
        self.cache = cache
        self.lues = 0
        self.echecs = 0
        if cache:
            cache.mkdir(parents=True, exist_ok=True)

    def page(self, url: str) -> bytes | None:
        """Corps de la page, ou None sur un 404 (compte rendu annoncé, pas encore en ligne)
        ou sur une autre erreur de téléchargement. Une erreur ne fait pas tomber la passe :
        les pages déjà lues dans la nuit seraient perdues avec elle, et la suivante dans la
        chambre jamais lue. La page sautée n'est pas écrite, donc relue la nuit suivante ;
        `echecs` la compte pour que le script sorte en 1."""
        chemin = self.cache / hashlib.md5(url.encode()).hexdigest() if self.cache else None
        if chemin and chemin.exists():
            return chemin.read_bytes() or None
        from decouper_textes import telecharger_page  # cadence par site et 429 respectés
        try:
            contenu = telecharger_page(url)
        except requests.HTTPError as e:
            if e.response is not None and e.response.status_code == 404:
                contenu = b""
            else:
                print(f"❌ {url} : {e}")
                self.echecs += 1
                return None
        except requests.RequestException as e:
            print(f"❌ {url} : {type(e).__name__}: {e}")
            self.echecs += 1
            return None
        self.lues += 1
        if chemin:
            chemin.write_bytes(contenu)
        return contenu or None


# ===================================================================
# Assemblée : réunions et comptes rendus à lire
# ===================================================================

def reunions_an(agenda: zipfile.ZipFile, types_organes: dict[str, str]) -> tuple[dict[str, dict], set[str]]:
    """Comptes rendus des réunions du périmètre, par référence, et tous les participants.

    Même filtre que `import_reunions_an.importer_reunions` (réunion de commission
    confirmée, avec feuille de présence), moins les organes de `CODES_TYPE_EXCLUS_AN`. Un
    compte rendu qui couvre plusieurs réunions prend la première ; ses participants sont
    l'union des feuilles.
    """
    crs: dict[str, dict] = {}
    tous: set[str] = set()
    for nom in agenda.namelist():
        if not (nom.endswith(".json") and "reunion/" in nom):
            continue
        r = (json.load(agenda.open(nom)) or {}).get("reunion") or {}
        if r.get("@xsi:type") != "reunionCommission_type":
            continue
        if (r.get("cycleDeVie") or {}).get("etat") != "Confirmé":
            continue
        inner = (((r.get("participants") or {}).get("participantsInternes") or {}).get("participantInterne")) or []
        inner = [inner] if isinstance(inner, dict) else inner
        participants = {p.get("acteurRef") for p in inner if isinstance(p, dict) and p.get("acteurRef")}
        date = (r.get("timeStampDebut") or "")[:10]
        if not participants or not date:
            continue
        organe = r.get("organeReuniRef")
        if types_organes.get(organe) != "CMP":
            tous |= participants  # une CMP réunit aussi des sénateurs
        ref = r.get("compteRenduRef")
        if not ref or types_organes.get(organe) in CODES_TYPE_EXCLUS_AN:
            continue
        cr = crs.setdefault(ref, {"organe": organe, "date": date, "participants": set()})
        cr["participants"] |= participants
        cr["date"] = min(cr["date"], date)
    return crs, tous


# ===================================================================
# Sénat : organes et pages hebdomadaires
# ===================================================================

_SEMAINE = re.compile(rb"compte-rendu-commissions/(\d{8})/([A-Za-z0-9_.-]+?)\.html")
_LISTE = re.compile(rb"compte-rendu-commissions/([a-z][A-Za-z0-9_.-]*?)\.html")


def organes_senat(sen: sqlite3.Connection) -> list[dict]:
    """Organes du périmètre réunis depuis `DEBUT_SENAT`, avec l'adresse de leur page.

    Rend `organe`, `url` (page d'organe ou liste de comptes rendus) et `derniere` (date de
    la dernière réunion). Un organe sans page est rendu avec `url` None.
    """
    ph = ",".join("?" for _ in TYPACTCOD_SENAT)
    ex = ",".join("?" for _ in CATACTCOD_EXCLUES_SENAT)
    lignes = sen.execute(f"""
        SELECT coalesce(nullif(trim(a.comcod), ''), trim(a.delegacod)) AS organe,
               max(trim(a.typactcod)) AS typ,
               max(substr(trim(a.datdeb), 1, 10)) AS derniere,
               max(c.orgurlsim) AS url_com, max(d.orgurlsim) AS url_delega,
               max(coalesce(c.typorgcod, d.typorgcod)) AS typorg,
               max(coalesce(c.evelil, d.evelil)) AS intitule
        FROM activite a
        LEFT JOIN com c ON trim(c.orgcod) = trim(a.comcod)
        LEFT JOIN delega d ON trim(d.orgcod) = trim(a.delegacod)
        WHERE trim(a.typactcod) IN ({ph}) AND trim(a.catactcod) NOT IN ({ex})
          AND substr(trim(a.datdeb), 1, 10) >= ?
        GROUP BY 1 ORDER BY 1
    """, (*TYPACTCOD_SENAT, *CATACTCOD_EXCLUES_SENAT, DEBUT_SENAT.isoformat())).fetchall()
    sortie = []
    for organe, typ, derniere, url_com, url_delega, typorg, intitule in lignes:
        if not organe:
            continue
        if organe in LISTES_SENAT:
            url = f"/compte-rendu-commissions/{LISTES_SENAT[organe]}.html"
        elif typ == "MECSS":
            url = "/compte-rendu-commissions/affaires-sociales.html"
        else:
            url = (url_com or url_delega or "").strip() or None
        sortie.append({"organe": organe, "url": url, "derniere": derniere,
                       "typorg": (typorg or "").strip(), "intitule": intitule or ""})
    return sortie


# Index des structures temporaires, par type d'organe du dump (`com.typorgcod`).
INDEX_STRUCTURES = {
    "COMENQ": "/travaux-parlementaires/structures-temporaires/commissions-denquete.html",
    "COMSPE": "/travaux-parlementaires/structures-temporaires/commissions-speciales.html",
    "MISINFCOM": "/travaux-parlementaires/structures-temporaires/missions-dinformation-communes.html",
}
# Ressemblance minimale (indice de Jaccard sur les mots de plus de trois lettres) entre
# l'intitulé de l'organe et l'adresse de sa page. Mesuré le 2026-12-10 sur les quatre
# organes concernés : 0,60 à 0,78 pour la bonne page, 0,21 au plus pour la suivante.
RESSEMBLANCE_MIN = 0.4


def page_par_intitule(lecteur: Lecteur, organe: dict) -> str | None:
    """Page d'un organe que le dump laisse sans adresse (`orgurlsim` vide), retrouvée dans
    l'index des structures temporaires de son type par la ressemblance de son intitulé
    avec l'adresse. Constaté le 2026-12-10 sur quatre organes créés en 2024-2026 (deux
    commissions spéciales, une commission d'enquête, une mission d'information), 109
    réunions en tout. Rend None faute de page assez ressemblante.
    """
    index = INDEX_STRUCTURES.get(organe["typorg"])
    if not index or not organe["intitule"]:
        return None
    contenu = decoder(lecteur.page(URL_SENAT + index) or b"")
    mots = lambda s: {w for w in norm(s.replace("-", " ")).split() if len(w) > 3}  # noqa: E731
    cible = mots(organe["intitule"])
    meilleure, score = None, 0.0
    for lien in set(re.findall(r'href="([^"]*/structures-temporaires/[^"/]+/[^"/]+\.html)"', contenu)):
        m = mots(lien.rsplit("/", 1)[1][:-5])
        s = len(cible & m) / len(cible | m) if cible | m else 0.0
        if s > score:
            meilleure, score = lien, s
    return meilleure if score >= RESSEMBLANCE_MIN else None


def semaines_organe(lecteur: Lecteur, url: str, archives: bool) -> set[tuple[str, str]]:
    """Pages hebdomadaires `(AAAAMMJJ, code)` reliées par une page d'organe ou une liste.

    Piège : une page d'organe renvoie souvent à sa liste de comptes rendus par un lien
    relatif (« lois.html »), et une liste à ses archives aussi (« lois_archives.html »).
    Les deux se suivent donc d'office ; les archives, lourdes et figées, au seul rattrapage.
    """
    absolue = url if url.startswith("http") else URL_SENAT + url
    contenu = lecteur.page(absolue.split("#")[0]) or b""
    trouvees = set(_SEMAINE.findall(contenu))
    listes = {l for l in _LISTE.findall(contenu) if not l.endswith(b"_archives")}
    m = re.search(r"compte-rendu-commissions/([a-z][A-Za-z0-9_.-]*?)\.html$", absolue)
    if m:
        listes.add(m.group(1).encode())
    for liste in sorted(listes):
        for suffixe in ("", "_archives") if archives else ("",):
            adresse = f"{URL_SENAT}/compte-rendu-commissions/{liste.decode()}{suffixe}.html"
            if adresse == absolue:
                continue
            trouvees |= set(_SEMAINE.findall(lecteur.page(adresse) or b""))
    return {(s.decode(), c.decode()) for s, c in trouvees}


# ===================================================================
# Écriture
# ===================================================================

def ecrire_documents(documents: list[dict]) -> tuple[int, int]:
    """Écrit les pages lues et leurs paragraphes, et rend `(lignes écrites, pages en échec)`.

    Ordre voulu : d'abord la page sans empreinte, créée si elle est nouvelle (les
    paragraphes s'y rattachent par clé étrangère), ou son empreinte vidée si son contenu a
    changé ; puis ses paragraphes, le retrait de ceux que la page n'a plus, et l'empreinte
    en dernier, pour les seules pages écrites en entier. Une page dont un paragraphe s'est
    perdu garde son empreinte vide et sera relue la nuit suivante, au lieu d'être prise
    pour lue. Une page relue inchangée (`--relire`) n'écrit rien.
    """
    if not documents:
        return 0, 0
    ecrites = 0
    echec: set[str] = set()
    for i in range(0, len(documents), 500):
        lot = [d["ligne"] for d in documents[i:i + 500]]
        try:
            with connexion() as conn, conn.transaction():
                cur = conn.execute(
                    "UPDATE commission_comptes_rendus t SET empreinte = NULL"
                    " FROM json_populate_recordset(NULL::commission_comptes_rendus, %s) v"
                    " WHERE t.uid = v.uid AND t.empreinte IS DISTINCT FROM v.empreinte",
                    (Json(lot),))
                ecrites += cur.rowcount
                cur = conn.execute(
                    "INSERT INTO commission_comptes_rendus (uid, chambre, organe_ref, url, date_debut,"
                    " version_analyse, nb_orateurs, renvoi_video, lu_le)"
                    " SELECT uid, chambre, organe_ref, url, date_debut, version_analyse, nb_orateurs,"
                    " renvoi_video, lu_le FROM json_populate_recordset(NULL::commission_comptes_rendus, %s)"
                    " ON CONFLICT (uid) DO NOTHING",
                    (Json(lot),))
                ecrites += cur.rowcount
        except Exception as e:  # noqa: BLE001 — le lot est compté en échec, la nuit suivante le relit
            print(f"❌ commission_comptes_rendus : lot non écrit ({type(e).__name__}: {e})")
            echec |= {d["uid"] for d in lot}
    lignes = [p for d in documents if d["ligne"]["uid"] not in echec for p in d["paragraphes"]]
    n, perdues = upsert_si_change("commission_interventions", lignes, "compte_rendu_uid,ordre",
                                  cle="compte_rendu_uid")
    ecrites += n
    echec |= {p["compte_rendu_uid"] for p in perdues}

    # Paragraphes que la page n'a plus (une page relue plus courte).
    voulus = {d["ligne"]["uid"]: len(d["paragraphes"]) for d in documents if d["ligne"]["uid"] not in echec}
    uids = sorted(voulus)
    for i in range(0, len(uids), 500):
        lot = uids[i:i + 500]
        with connexion() as conn, conn.transaction():
            cur = conn.execute(
                "DELETE FROM commission_interventions t USING unnest(%s::text[], %s::int[]) AS v(u, n)"
                " WHERE t.compte_rendu_uid = v.u AND t.ordre > v.n",
                (lot, [voulus[u] for u in lot]))
            ecrites += cur.rowcount

    finales = [d["ligne"] for d in documents if d["ligne"]["uid"] not in echec]
    n, perdues = upsert_si_change("commission_comptes_rendus", finales, "uid", sans_comparer=("lu_le",))
    ecrites += n
    echec |= {p["uid"] for p in perdues}
    return ecrites, len(echec)


# « Ces débats n'ont pas fait l'objet d'un compte rendu écrit et sont accessibles sur le
# portail vidéo », ou « Cette réunion est accessible sur le portail vidéo ».
_RENVOI_VIDEO = re.compile(r"portail video|n'(?:a|ont) pas fait l'objet d'un compte rendu|ne font? pas l'objet d'un compte rendu")


def document(uid: str, chambre: str, organe: str | None, url: str, debut: datetime.date,
             contenu: bytes, page: str, paragraphes: list[dict], date_par_defaut: datetime.date) -> dict:
    """Ligne de `commission_comptes_rendus` et lignes de `commission_interventions` d'une page."""
    lignes = [{
        "compte_rendu_uid": uid,
        "ordre": i,
        "date_reunion": (p.get("date") or date_par_defaut).isoformat(),
        "organe_ref": organe,
        "acteur_uid": p["acteur_uid"],
        "orateur": p["orateur"],
        "est_presidence": p["est_presidence"],
        "nb_mots": p["nb_mots"],
        "empreinte": p["empreinte"],
    } for i, p in enumerate(paragraphes, start=1)]
    return {
        "ligne": {
            "uid": uid, "chambre": chambre, "organe_ref": organe, "url": url,
            "date_debut": debut.isoformat(), "empreinte": hashlib.sha256(contenu).hexdigest(),
            "version_analyse": VERSION_ANALYSE, "nb_orateurs": len(paragraphes),
            "renvoi_video": bool(_RENVOI_VIDEO.search(plat(texte_brut(page)))),
            "lu_le": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        },
        "paragraphes": lignes,
        "analyse": paragraphes,
    }


def verifier_pages_vides(chambre: str, documents: list[dict]) -> None:
    """Liste les pages lues sans aucun orateur, et signale une part anormale.

    Une page sans orateur est souvent normale : débats renvoyés au portail vidéo
    (`renvoi_video`), amendements examinés en tableau (article 88), réunion résumée,
    désignations seules. Une alerte par page tomberait donc chaque nuit pour rien. Ce
    qu'on guette est un changement de mise en page, qui viderait presque toutes les pages
    d'un coup : l'alerte part au-delà de `PART_VIDES_MAX` des pages lues hors renvoi vidéo.
    """
    vides = [d["ligne"] for d in documents if not d["paragraphes"]]
    for v in vides:
        print(f"   · sans orateur{' (renvoi vidéo)' if v['renvoi_video'] else ''} : {v['url']}")
    hors_video = [d for d in documents if not d["ligne"]["renvoi_video"]]
    vides_hors_video = [d for d in hors_video if not d["paragraphes"]]
    if len(hors_video) >= PAGES_MIN_ALERTE_VIDES and len(vides_hors_video) > PART_VIDES_MAX * len(hors_video):
        signaler_anomalie("interventions-commission",
                          f"{chambre.upper()} : {len(vides_hors_video)} pages sans orateur sur "
                          f"{len(hors_video)} lues hors renvoi vidéo (mise en page changée ?)")


def taux_rattachement(documents: list[dict]) -> tuple[int, int]:
    """`(rattachés, élus probables)` sur les paragraphes des pages lues.

    Un élu probable est un orateur rattaché, ou ambigu, ou un rôle de la commission
    (« M. le rapporteur »), ou un libellé qui contient prénom et nom d'un élu de la
    chambre ; les invités (ministres, experts) n'y entrent pas. La présidence non plus :
    elle ne compte pas.
    """
    probables = [p for d in documents for p in d["analyse"] if p["elu_probable"] and not p["est_presidence"]]
    return sum(1 for p in probables if p["acteur_uid"]), len(probables)


# ===================================================================
# Passes par chambre
# ===================================================================

def deja_lus(chambre: str) -> dict[str, dict]:
    """Pages déjà en base de la chambre : uid → empreinte, version, date de début."""
    with connexion() as conn:
        return {r["uid"]: r for r in lire(
            conn, "SELECT uid, empreinte, version_analyse, date_debut FROM commission_comptes_rendus"
                  " WHERE chambre = %s", (chambre,))}


def passe_an(lecteur: Lecteur, annuaire: Annuaire, plafond: int, relire: bool = False) -> list[dict]:
    """Lit les comptes rendus de l'Assemblée pas encore lus (ou lus par une analyse plus
    ancienne, ou tous avec `relire`), au plus `plafond` pages (0 : sans limite), et rend
    leurs documents."""
    print("\n📥 Agenda de l'Assemblée")
    agenda = zipfile.ZipFile(io.BytesIO(telecharger(URL_AGENDA)))
    with connexion() as conn:
        types = {r["uid"]: r["code_type"] for r in lire(conn, "SELECT uid, code_type FROM organes")}
    crs, tous = reunions_an(agenda, types)
    deputes = tous
    en_base = deja_lus("AN")
    a_lire = sorted(
        (ref for ref in crs
         if relire or (en_base.get(f"AN:{ref}") or {}).get("empreinte") is None
         or en_base[f"AN:{ref}"]["version_analyse"] < VERSION_ANALYSE),
        key=lambda ref: crs[ref]["date"], reverse=True)
    print(f"   {len(crs)} comptes rendus dans le périmètre, {len(a_lire)} à lire")
    if plafond:
        a_lire = a_lire[:plafond]
    documents = []
    for ref in a_lire:
        cr = crs[ref]
        url = URL_CR_AN.format(ref=ref)
        contenu = lecteur.page(url)
        if contenu is None:
            continue  # pas encore publié : la nuit suivante
        uid = f"AN:{ref}"
        date = datetime.date.fromisoformat(cr["date"])
        page = decoder(contenu)
        paragraphes = analyser_cr_an(page, cr["participants"], deputes, annuaire)
        documents.append(document(uid, "AN", cr["organe"], url, date, contenu, page, paragraphes, date))
    return documents


def passe_senat(lecteur: Lecteur, annuaire: Annuaire, plafond: int, rattrapage: bool,
                relire: bool = False) -> list[dict]:
    """Lit les pages hebdomadaires du Sénat nouvelles, relit celles des
    `JOURS_RELECTURE_SENAT` derniers jours, au plus `plafond` pages, et rend leurs documents."""
    from sync_senat import download_senators_dump, parse_senators_dump_to_sqlite
    print("\n📥 Activités du Sénat (export_sens.zip)")
    sen = sqlite3.connect(":memory:")
    parse_senators_dump_to_sqlite(sen, download_senators_dump())
    aujourd_hui = datetime.date.today()
    # Une page hebdomadaire va au premier organe qui la trouve. Les commissions permanentes
    # passent donc d'abord : la MECSS publie dans la liste des affaires sociales, et ses
    # pages, une fois sur deux mêlées à celles de la commission, partaient toutes à son nom
    # (constaté le 2026-12-10, 327 réunions des affaires sociales sans compte rendu).
    organes = sorted(organes_senat(sen), key=lambda o: (o["organe"] not in LISTES_SENAT, o["organe"]))
    semaines: dict[str, tuple[str, str, str]] = {}  # uid → (lundi, code, organe)
    for o in organes:
        actif = (aujourd_hui - datetime.date.fromisoformat(o["derniere"])).days <= JOURS_ORGANE_ACTIF
        if not (rattrapage or actif):
            continue
        if not o["url"]:
            o["url"] = page_par_intitule(lecteur, o)
            if not o["url"]:
                signaler_anomalie("interventions-commission", f"organe du Sénat sans page : {o['organe']}")
                continue
        trouvees = semaines_organe(lecteur, o["url"], archives=rattrapage)
        if not trouvees and actif:
            signaler_anomalie("interventions-commission",
                              f"page d'organe du Sénat sans compte rendu : {o['organe']} {o['url']}")
        for lundi, code in trouvees:
            if lundi >= DEBUT_SENAT.strftime("%Y%m%d"):
                semaines.setdefault(f"SEN:{lundi}/{code}", (lundi, code, o["organe"]))
    en_base = deja_lus("SEN")
    limite = (aujourd_hui - datetime.timedelta(days=JOURS_RELECTURE_SENAT)).strftime("%Y%m%d")
    a_lire = sorted(
        (uid for uid, (lundi, _, _) in semaines.items()
         if relire or (en_base.get(uid) or {}).get("empreinte") is None
         or en_base[uid]["version_analyse"] < VERSION_ANALYSE
         or lundi >= limite),
        key=lambda uid: semaines[uid][0], reverse=True)
    print(f"   {len(organes)} organes, {len(semaines)} semaines publiées, {len(a_lire)} à lire")
    if plafond:
        a_lire = a_lire[:plafond]
    documents = []
    for uid in a_lire:
        lundi, code, organe = semaines[uid]
        url = f"{URL_SENAT}/compte-rendu-commissions/{lundi}/{code}.html"
        contenu = lecteur.page(url)
        if contenu is None:
            continue
        debut = datetime.datetime.strptime(lundi, "%Y%m%d").date()
        if not relire and (en_base.get(uid) or {}).get("empreinte") == hashlib.sha256(contenu).hexdigest() \
                and en_base[uid]["version_analyse"] >= VERSION_ANALYSE:
            continue  # relue, inchangée
        page = decoder(contenu)
        paragraphes = analyser_cr_senat(page, debut, annuaire)
        documents.append(document(uid, "SEN", organe, url, debut, contenu, page, paragraphes, debut))
    return documents


def annuaire_depuis_base() -> Annuaire:
    with connexion() as conn:
        return Annuaire(lire(conn, "SELECT uid, nom, prenom, matricule_senat FROM acteurs ORDER BY uid"))


def main() -> int:
    parser = argparse.ArgumentParser(description="Interventions des élus en commission.")
    parser.add_argument("--chambre", choices=("an", "sen", "toutes"), default="toutes")
    parser.add_argument("--plafond", type=int, default=PLAFOND_PAGES,
                        help="pages lues au plus par chambre (0 : sans limite)")
    parser.add_argument("--rattrapage", action="store_true",
                        help="lit aussi les organes du Sénat inactifs et les archives des listes")
    parser.add_argument("--cache", type=Path, help="dossier où garder les pages lues")
    parser.add_argument("--relire", action="store_true",
                        help="réanalyse toutes les pages, même inchangées (double passe, parseur corrigé)")
    args = parser.parse_args()

    lecteur = Lecteur(args.cache)
    annuaire = annuaire_depuis_base()
    echecs = 0
    for chambre in ("an", "sen"):
        if args.chambre not in (chambre, "toutes"):
            continue
        documents = (passe_an(lecteur, annuaire, args.plafond, args.relire) if chambre == "an"
                     else passe_senat(lecteur, annuaire, args.plafond, args.rattrapage, args.relire))
        rattaches, probables = taux_rattachement(documents)
        taux = rattaches / probables if probables else 1.0
        print(f"   {len(documents)} page(s) analysée(s), {sum(len(d['paragraphes']) for d in documents)} "
              f"paragraphes d'orateur ; rattachement {rattaches}/{probables} ({100 * taux:.1f} %)")
        if probables >= EFFECTIF_MIN_ALERTE and taux < SEUIL_RATTACHEMENT:
            signaler_anomalie("interventions-commission",
                              f"{chambre.upper()} : rattachement des orateurs à {100 * taux:.1f} % "
                              f"({rattaches}/{probables}), sous {100 * SEUIL_RATTACHEMENT:.0f} %")
        verifier_pages_vides(chambre, documents)
        ecrites, perdues = ecrire_documents(documents)
        print(f"   {ecrites} ligne(s) écrite(s), {perdues} page(s) en échec d'écriture")
        echecs += perdues
    print(f"\n   {lecteur.lues} page(s) téléchargée(s)")

    print("\n🔄 Recalcul acteurs.nb_interventions_commission")
    with connexion() as conn, conn.transaction():
        (n,) = conn.execute("SELECT public.recalc_nb_interventions_commission()").fetchone()
    print(f"   {n} compteur(s) modifié(s)")
    if echecs or lecteur.echecs:
        print(f"❌ {echecs} page(s) non écrite(s), {lecteur.echecs} non téléchargée(s) : relues la nuit prochaine.")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""
figer_bilan_annuel.py
Fige dans `bilans_annuels` le bilan d'une année de chaque parlementaire, lu par la page
« Mon année N au Parlement » (`/les-elus/[uid]/[annee]`, `src/lib/bilan-annuel.ts`).

Usage : `python3 -P pipeline/figer_bilan_annuel.py --annee 2026 [--forcer]`

Pourquoi : les cartes du bilan sont partagées sur les réseaux et y restent ; leurs
chiffres ne doivent plus bouger, alors que `activite_elus_annee_mv` se recalcule chaque
nuit. Le script prend une photographie, datée du jour (`fige_le`), écrite sur chaque
carte. Lancé à la main, jamais par le cron (voir `migrations/2026-12-01_bilans_annuels.sql`).

Une ligne par élu présent dans `activite_elus_annee_mv` pour l'année, classé ou non (un
président de chambre ou de groupe a son bilan, sans classement). `donnees` garde les
données brutes, la mise en forme se fait au rendu :

    {
      "version": 1,
      "elu": {uid, civ, prenom, nom, num_departement, departement, url_profil_officiel,
              groupe: {uid, libelle, libelle_abrege} | null},
      "activite": <la ligne de activite_elus_annee_mv>,
      "mesures": {<suffixe>: {valeur, rang, ex_aequo, n}},   # suffixes de SUFFIXE_COLONNE
      "fonctions": {legiferer|deliberer|controler|commission: {score, rang, ex_aequo, n}},
      "classement": {score, rang, ex_aequo, n},
      "themes": [3 thèmes bruts au plus, dans l'ordre : méthode de themes_elus_mv sur l'année],
      "textes": [{uid, titre, titre_en, interventions, amendements, reunions,
                  rapporteur, auteur}]  # 3 au plus
    }

`rang` suit `RANK()` (D-029) : `ex_aequo` est la taille du bloc qui partage ce rang, `n`
le nombre d'élus classés sur la mesure dans la chambre et l'année. Ces trois nombres
suffisent à calculer la part honnête, (rang + ex_aequo − 1) / n, dont `bilan-annuel.ts`
tire les paliers. Le bilan ne montre que des paliers, jamais un rang ni un effectif
(Alex, 2026-12-01).

Textes de l'année, par dossier, tout daté dans l'année : les interventions en séance
(mêmes filtres que la vue `dossier_orateurs`, datées par `debat_seances`), les
amendements déposés (`dossier_amendements_elus.deposes_par_annee`), les réunions de
commission sur le texte (vue `dossier_presences_elus` recopiée, Assemblée seule), et deux
rôles : rapporteur (rapport ou avis déposé) et auteur (premier signataire du texte
déposé). Hors lois de finances et de financement de la sécurité sociale (tous les élus y
interviennent), hors procédures de contrôle (missions, commissions d'enquête : seuls les
`TEXTES`) et hors dossiers `hors_liste`. Tri par interventions + amendements + réunions
décroissant, puis uid du dossier ; les rôles s'affichent sans compter (retours d'Alex du
2026-12-01).

Écriture : tout se calcule et s'écrit côté Postgres, en une requête et une transaction,
sans que les données ne transitent par la machine qui lance le script. Seules les lignes
qui changent sont écrites (`IS DISTINCT FROM`, `fige_le` compris : un second passage le
même jour écrit 0 ligne). Une année déjà figée n'est réécrite qu'avec `--forcer`, qui
retire aussi les élus sortis depuis le premier gel. Garde-fou : un calcul qui rend moins
de la moitié des lignes déjà figées n'écrit rien (vue vide ou à moitié rafraîchie).

Prérequis : les variables `PG*` (voir `_db.py`), les migrations
`2026-12-01_bilans_annuels.sql` et `2026-12-01_amendements_elus_par_annee.sql`, et un
passage d'`import_amendements.py` après la seconde (sinon aucun amendement ne compte
dans les textes de l'année).
"""

import argparse
import sys
from pathlib import Path

from dotenv import load_dotenv

from _db import connexion

load_dotenv(dotenv_path=Path(__file__).resolve().parent.parent / ".env.local")

# Suffixe de colonne de chaque mesure (`rang_<suffixe>` dans la vue) → colonne de sa
# valeur affichée. Mêmes suffixes que `SUFFIXE_COLONNE` de `src/lib/activite-weights.ts`.
MESURES = {
    "part": "taux_participation_votes_finaux",
    "doss": "nb_dossiers_inities",
    "cosign": "nb_textes_cosignes",
    "rapp": "nb_rapporteur",
    "rapp_ctrl": "nb_rapports_controle",
    "amend_auteur": "nb_amendements_auteur",
    "amend_cosign": "nb_amendements_cosignataire",
    "quest_o": "nb_questions_orales",
    "quest_e": "nb_questions_ecrites",
    "prises_parole": "nb_prises_parole",
    "comm_pres": "nb_commission_presences",
    # Au Sénat seulement dans le score (LOI-124) : à l'Assemblée, valeur écrite sans rang.
    "interv": "nb_interventions_commission",
}
FONCTIONS = ("legiferer", "deliberer", "controler", "commission")

# Les procédures qui font un texte, au sens de la carte « les textes qui m'ont le plus
# mobilisé » : lois et résolutions. Ni contrôle (missions et rapports d'information,
# commissions d'enquête), ni lois financières, sur lesquelles tous les élus interviennent.
TEXTES = (
    "Proposition de loi ordinaire",
    "Projet de loi ordinaire",
    "Projet ou proposition de loi constitutionnelle",
    "Projet ou proposition de loi organique",
    "Projet de ratification des traités et conventions",
    "Proposition de loi présentée en application de l'article 11 de la Constitution",
    "Résolution",
    "Résolution Article 34-1",
)


def _rang(score: str, rang: str) -> str:
    """Objet {score|valeur, rang, ex_aequo, n} d'une colonne de rang de la vue. Les deux
    noms viennent du code. `ex_aequo` n'a de sens que pour un rang non nul : les élus hors
    classement partagent sinon un même « bloc » NULL."""
    fenetre = "PARTITION BY v.chambre, v.annee"
    return (
        f"jsonb_build_object('{score[0]}', v.{score[1]}, 'rang', v.{rang}, "
        f"'ex_aequo', CASE WHEN v.{rang} IS NULL THEN NULL "
        f"ELSE count(*) OVER ({fenetre}, v.{rang}) END, "
        f"'n', count(v.{rang}) OVER ({fenetre}))"
    )


MESURES_SQL = ", ".join(
    f"'{k}', {_rang(('valeur', col), f'rang_{k}')}" for k, col in MESURES.items()
)
FONCTIONS_SQL = ", ".join(
    f"'{f}', {_rang(('score', f'score_{f}'), f'rang_{f}')}" for f in FONCTIONS
)

REQUETE = f"""
WITH vue AS (
  SELECT
    v.uid,
    v.chambre,
    to_jsonb(v) AS activite,
    jsonb_build_object({MESURES_SQL}) AS mesures,
    jsonb_build_object({FONCTIONS_SQL}) AS fonctions,
    {_rang(('score', 'score'), 'rang_chambre')} AS classement
  FROM public.activite_elus_annee_mv v
  WHERE v.annee = %(annee)s
),
-- Mêmes filtres que la vue `dossier_orateurs`, plus l'année de la séance.
interventions AS (
  SELECT i.dossier_uid, i.acteur_uid, count(*)::int AS n
  FROM public.debat_interventions i
  JOIN public.debat_seances s ON s.uid = i.seance_uid
  WHERE s.date_seance >= make_date(%(annee)s, 1, 1)
    AND s.date_seance < make_date(%(annee)s + 1, 1, 1)
    AND i.dossier_uid IS NOT NULL
    AND i.acteur_uid IS NOT NULL
    AND COALESCE(i.role_debat, '') <> 'president'
    AND COALESCE(i.orateur_qualite, '') <> ALL (ARRAY['président de séance', 'didascalie'])
    AND NOT (COALESCE(i.orateur_qualite, '') ILIKE 'ministre%%'
          OR COALESCE(i.orateur_qualite, '') ILIKE 'premier ministre%%'
          OR COALESCE(i.orateur_qualite, '') ILIKE 'première ministre%%'
          OR COALESCE(i.orateur_qualite, '') ILIKE 'garde des sceaux%%'
          OR COALESCE(i.orateur_qualite, '') ILIKE 'secrétaire d%%tat%%'
          OR COALESCE(i.orateur_qualite, '') = 'secrétaire d')
    AND i.nb_mots > 20
  GROUP BY 1, 2
),
amendements AS (
  SELECT a.dossier_uid, a.acteur_uid, sum((a.deposes_par_annee ->> %(annee)s::text)::int)::int AS n
  FROM public.dossier_amendements_elus a
  WHERE a.deposes_par_annee ? %(annee)s::text
  GROUP BY 1, 2
),
-- Rapports (et avis) déposés dans l'année, filtres du compteur `nb_rapporteur` de la vue
-- annuelle (`2026-11-29_activite_par_annee.sql`), annexes exclues.
rapporteurs AS (
  SELECT DISTINCT r.dossier_uid, r.acteur_uid
  FROM (
    SELECT t.dossier_ref AS dossier_uid, unnest(t.rapporteurs_refs) AS acteur_uid
    FROM public.textes t
    WHERE t.rapporteurs_refs IS NOT NULL
      AND t.dossier_ref IS NOT NULL
      AND (t.type_libelle ILIKE '%%rapport%%' OR t.type_libelle = 'Avis')
      AND t.denomination NOT ILIKE 'Annexe%%'
      AND t.date_depot >= make_date(%(annee)s, 1, 1)
      AND t.date_depot < make_date(%(annee)s + 1, 1, 1)
  ) r
),
-- Textes dont l'élu est l'auteur (premier signataire), déposés dans l'année.
auteurs AS (
  SELECT d.uid AS dossier_uid, d.initiateur_acteur_ref AS acteur_uid
  FROM public.dossiers_legislatifs d
  WHERE d.initiateur_acteur_ref IS NOT NULL
    AND d.date_depot >= make_date(%(annee)s, 1, 1)
    AND d.date_depot < make_date(%(annee)s + 1, 1, 1)
),
-- Réunions de commission sur le texte dans l'année : la vue `dossier_presences_elus`
-- recopiée (mêmes deux sources de rattachement, même exclusion des sénateurs en CMP),
-- avec la date de la réunion en plus. Assemblée seule : le Sénat ne publie pas ces présences.
reunions_dossiers AS (
  SELECT rd.reunion_uid, rd.dossier_uid
  FROM public.commission_reunions_dossiers rd
  UNION
  SELECT r.uid, a.dossier_uid
  FROM public.actes_legislatifs a
  JOIN public.commission_reunions r ON r.organe_ref = a.organe_ref AND r.chambre = 'AN'
  WHERE a.organe_ref IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.actes_legislatifs b
                    WHERE b.organe_ref = a.organe_ref AND b.dossier_uid <> a.dossier_uid)
),
commission AS (
  SELECT x.dossier_uid, p.acteur_uid, count(*)::int AS n
  FROM reunions_dossiers x
  JOIN public.commission_presences p ON p.reunion_uid = x.reunion_uid AND p.statut = 'present'
  JOIN public.commission_reunions r ON r.uid = x.reunion_uid
  LEFT JOIN public.acteurs e ON e.uid = p.acteur_uid
  WHERE r.date_reunion >= make_date(%(annee)s, 1, 1)
    AND r.date_reunion < make_date(%(annee)s + 1, 1, 1)
    AND NOT (e.matricule_senat IS NOT NULL AND NOT COALESCE(e.est_depute_actuel, false)
             AND EXISTS (SELECT 1 FROM public.organes g WHERE g.uid = r.organe_ref AND g.code_type = 'CMP'))
  GROUP BY 1, 2
),
cles AS (
  SELECT dossier_uid, acteur_uid FROM interventions
  UNION SELECT dossier_uid, acteur_uid FROM amendements
  UNION SELECT dossier_uid, acteur_uid FROM commission
  UNION SELECT dossier_uid, acteur_uid FROM rapporteurs
  UNION SELECT dossier_uid, acteur_uid FROM auteurs
),
par_dossier AS (
  SELECT
    k.acteur_uid,
    k.dossier_uid,
    COALESCE(i.n, 0) AS interventions,
    COALESCE(a.n, 0) AS amendements,
    COALESCE(c.n, 0) AS reunions,
    (r.acteur_uid IS NOT NULL) AS rapporteur,
    (au.acteur_uid IS NOT NULL) AS auteur
  FROM cles k
  LEFT JOIN interventions i USING (dossier_uid, acteur_uid)
  LEFT JOIN amendements a USING (dossier_uid, acteur_uid)
  LEFT JOIN commission c USING (dossier_uid, acteur_uid)
  LEFT JOIN rapporteurs r USING (dossier_uid, acteur_uid)
  LEFT JOIN auteurs au USING (dossier_uid, acteur_uid)
),
-- Les réunions de commission rattachées à une résolution sont celles de la commission
-- d'enquête qu'elle crée (titres « sur les causes et les conséquences de… ») : du
-- contrôle, pas l'examen d'un texte. Elles ne comptent que pour une loi.
retenus AS (
  SELECT p.*, d.titre, d.titre_en,
         CASE WHEN d.procedure_libelle LIKE 'Résolution%%' THEN 0 ELSE p.reunions END AS reunions_texte
  FROM par_dossier p
  JOIN public.dossiers_legislatifs d ON d.uid = p.dossier_uid
  WHERE NOT COALESCE(d.hors_liste, false)
    AND d.procedure_libelle = ANY (%(textes)s)
    -- La loi d'approbation des comptes de la sécurité sociale arrive en « Projet de loi
    -- ordinaire » ; elle est de la famille des lois de financement, déjà écartées.
    AND d.titre NOT ILIKE '%%approbation des comptes de la sécurité sociale%%'
    AND p.acteur_uid IN (SELECT uid FROM vue)
),
classes AS (
  SELECT
    p.acteur_uid,
    p.dossier_uid AS uid,
    p.titre,
    p.titre_en,
    p.interventions,
    p.amendements,
    p.reunions_texte AS reunions,
    p.rapporteur,
    p.auteur,
    -- Tri par le travail fait sur le texte ; les rôles s'affichent sans compter. Faire
    -- passer un rôle devant écartait le texte le plus travaillé (Bazin : « Fin de vie »,
    -- 265 actions, derrière un texte rapporté sans activité en 2026), et aucune
    -- équivalence entre un rôle et un nombre d'actions ne s'explique (Alex, 2026-12-01).
    row_number() OVER (
      PARTITION BY p.acteur_uid
      ORDER BY p.interventions + p.amendements + p.reunions_texte DESC, p.dossier_uid
    ) AS ordre
  FROM retenus p
  -- Un texte sans activité retenue ni rôle (seulement des auditions d'enquête) n'est pas
  -- « un texte qui m'a mobilisé ».
  WHERE p.interventions + p.amendements + p.reunions_texte > 0 OR p.rapporteur OR p.auteur
),
-- Sujets de prédilection de l'année : la méthode de `themes_elus_mv`
-- (`2026-10-27_themes_elus.sql`, six sources, poids égal par source, écart à la moyenne de
-- la chambre, plancher de 5 éléments, rangs 1 à 3) recopiée, chaque source bornée à
-- l'année au lieu du mandat (Alex, 2026-12-02 : la vue mêlait 2024 à 2026). Amendements
-- datés par `deposes_par_annee`, présences en commission par la date de la réunion
-- (`commission`, plus haut). Toute modification de la vue se reporte ici.
th_elus AS (
  SELECT vue.uid, vue.chambre FROM vue
),
th_gouv AS (
  SELECT dl.uid FROM public.dossiers_legislatifs dl
  WHERE EXISTS (SELECT 1 FROM unnest(dl.textes_associes_refs) r(r) WHERE r.r LIKE 'PRJL%%' OR r.r LIKE 'DECL%%')
),
th_activite AS (
  SELECT x.uid, 'depot' AS source, x.dossier_uid
  FROM (
    SELECT dl.initiateur_acteur_ref AS uid, dl.uid AS dossier_uid, dl.date_depot
    FROM public.dossiers_legislatifs dl
    WHERE dl.initiateur_acteur_ref IS NOT NULL AND NOT EXISTS (SELECT 1 FROM th_gouv g WHERE g.uid = dl.uid)
    UNION
    SELECT unnest(t.auteurs_refs), t.dossier_ref, dl.date_depot
    FROM public.textes t JOIN public.dossiers_legislatifs dl ON dl.uid = t.dossier_ref
    WHERE t.auteurs_refs IS NOT NULL AND t.depot_code = 'INITDEP'
      AND dl.procedure_libelle <> 'Responsabilité pénale du président de la république'
      AND NOT EXISTS (SELECT 1 FROM th_gouv g WHERE g.uid = dl.uid)
  ) x
  JOIN th_elus e ON e.uid = x.uid
  WHERE x.date_depot >= make_date(%(annee)s, 1, 1) AND x.date_depot < make_date(%(annee)s + 1, 1, 1)
  UNION ALL
  SELECT r.acteur_uid, 'rapport', r.dossier_uid FROM rapporteurs r JOIN th_elus e ON e.uid = r.acteur_uid
  UNION ALL
  SELECT a.acteur_uid, 'amendement', a.dossier_uid
  FROM public.dossier_amendements_elus a JOIN th_elus e ON e.uid = a.acteur_uid AND e.chambre = a.chambre
  WHERE a.deposes_par_annee ? %(annee)s::text
  UNION ALL
  SELECT DISTINCT i.acteur_uid, 'parole', i.dossier_uid
  FROM public.debat_interventions i
  JOIN public.debat_seances s ON s.uid = i.seance_uid
  JOIN th_elus e ON e.uid = i.acteur_uid AND e.chambre = CASE WHEN i.seance_uid LIKE 'SEN:%%' THEN 'SN' ELSE 'AN' END
  WHERE i.dossier_uid IS NOT NULL
    AND s.date_seance >= make_date(%(annee)s, 1, 1) AND s.date_seance < make_date(%(annee)s + 1, 1, 1)
    AND COALESCE(i.role_debat, '') <> 'president'
    AND COALESCE(i.orateur_qualite, '') <> ALL (ARRAY['président de séance', 'didascalie'])
    AND NOT (COALESCE(i.orateur_qualite, '') ILIKE 'ministre%%'
          OR COALESCE(i.orateur_qualite, '') ILIKE 'premier ministre%%'
          OR COALESCE(i.orateur_qualite, '') ILIKE 'première ministre%%'
          OR COALESCE(i.orateur_qualite, '') ILIKE 'garde des sceaux%%'
          OR COALESCE(i.orateur_qualite, '') ILIKE 'secrétaire d%%tat%%'
          OR COALESCE(i.orateur_qualite, '') = 'secrétaire d')
    AND i.nb_mots > 20
  UNION ALL
  SELECT c.acteur_uid, 'commission', c.dossier_uid
  FROM commission c JOIN th_elus e ON e.uid = c.acteur_uid AND e.chambre = 'AN'
),
th_elements AS (
  SELECT DISTINCT e.uid, e.chambre, a.source, a.dossier_uid AS objet, th.theme
  FROM th_activite a
  JOIN th_elus e ON e.uid = a.uid
  JOIN public.dossiers_legislatifs d ON d.uid = a.dossier_uid
  CROSS JOIN LATERAL unnest(d.themes) th(theme)
  UNION ALL
  SELECT e.uid, e.chambre, 'question', q.uid, r.theme
  FROM public.questions q
  JOIN th_elus e ON e.uid = q.uid_auteur
    AND e.chambre = CASE q.chambre WHEN 'AN' THEN 'AN' WHEN 'SENAT' THEN 'SN' END
  JOIN public.questions_rubriques_themes r ON r.rubrique = q.rubrique
  WHERE q.date_jo >= make_date(%(annee)s, 1, 1) AND q.date_jo < make_date(%(annee)s + 1, 1, 1)
),
th_comptes AS (
  SELECT uid, chambre, source, theme, count(*) AS n FROM th_elements GROUP BY 1, 2, 3, 4
),
th_profils AS (
  SELECT p.uid, p.chambre, p.theme,
         sum(p.n::float8 / p.total) / max(s.nb)::float8 AS part,
         sum(p.n) AS nb_elements
  FROM (SELECT c.*, sum(c.n) OVER (PARTITION BY c.uid, c.source) AS total FROM th_comptes c) p
  JOIN (SELECT uid, count(DISTINCT source) AS nb FROM th_comptes GROUP BY uid) s USING (uid)
  GROUP BY p.uid, p.chambre, p.theme
),
th_moyennes AS (
  SELECT p.chambre, p.theme, sum(p.part) / max(n.nb)::float8 AS part_moyenne
  FROM th_profils p
  JOIN (SELECT chambre, count(DISTINCT uid) AS nb FROM th_profils GROUP BY chambre) n USING (chambre)
  GROUP BY p.chambre, p.theme
),
th_classes AS (
  SELECT p.uid, p.theme,
         row_number() OVER (PARTITION BY p.uid ORDER BY p.part / m.part_moyenne DESC, p.theme COLLATE "C") AS rang
  FROM th_profils p JOIN th_moyennes m USING (chambre, theme)
  WHERE p.nb_elements >= 5
),
calcul AS (
  SELECT
    vue.uid,
    %(annee)s::smallint AS annee,
    vue.chambre,
    jsonb_build_object(
      'version', 1,
      'elu', jsonb_build_object(
        'uid', ac.uid,
        'civ', ac.civ,
        'prenom', ac.prenom,
        'nom', ac.nom,
        'num_departement', ac.num_departement,
        'departement', ac.departement_election,
        'url_profil_officiel', ac.url_profil_officiel,
        'groupe', (SELECT jsonb_build_object('uid', o.uid, 'libelle', o.libelle,
                                             'libelle_abrege', o.libelle_abrege)
                   FROM public.organes o WHERE o.uid = ac.groupe)
      ),
      'activite', vue.activite,
      'mesures', vue.mesures,
      'fonctions', vue.fonctions,
      'classement', vue.classement,
      'themes', COALESCE((SELECT jsonb_agg(t.theme ORDER BY t.rang, t.theme)
                          FROM th_classes t WHERE t.uid = vue.uid AND t.rang <= 3), '[]'::jsonb),
      'textes', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                            'uid', c.uid, 'titre', c.titre, 'titre_en', c.titre_en,
                            'interventions', c.interventions, 'amendements', c.amendements,
                            'reunions', c.reunions, 'rapporteur', c.rapporteur, 'auteur', c.auteur)
                          ORDER BY c.ordre)
                          FROM classes c WHERE c.acteur_uid = vue.uid AND c.ordre <= 3), '[]'::jsonb)
    ) AS donnees,
    current_date AS fige_le
  FROM vue
  JOIN public.acteurs ac ON ac.uid = vue.uid
),
garde AS (
  -- Vrai quand le calcul rend au moins la moitié des lignes déjà figées de l'année.
  SELECT (SELECT count(*) FROM calcul) * 2
         >= (SELECT count(*) FROM public.bilans_annuels WHERE annee = %(annee)s) AS ok
),
ecrites AS (
  INSERT INTO public.bilans_annuels AS t (uid, annee, chambre, donnees, fige_le)
  SELECT uid, annee, chambre, donnees, fige_le FROM calcul
  WHERE (SELECT ok FROM garde)
  ON CONFLICT (uid, annee) DO UPDATE
    SET chambre = EXCLUDED.chambre, donnees = EXCLUDED.donnees, fige_le = EXCLUDED.fige_le
    WHERE (t.chambre, t.donnees, t.fige_le)
          IS DISTINCT FROM (EXCLUDED.chambre, EXCLUDED.donnees, EXCLUDED.fige_le)
  RETURNING 1
),
retirees AS (
  DELETE FROM public.bilans_annuels t
  WHERE t.annee = %(annee)s
    AND (SELECT ok FROM garde)
    AND NOT EXISTS (SELECT 1 FROM calcul c WHERE c.uid = t.uid)
  RETURNING 1
)
SELECT (SELECT count(*) FROM calcul), (SELECT count(*) FROM ecrites),
       (SELECT count(*) FROM retirees), (SELECT ok FROM garde)
"""


def main() -> int:
    """Fige l'année demandée ; code de sortie 1 si l'année est déjà figée sans
    `--forcer`, ou si le garde-fou refuse d'écrire."""
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[2])
    parser.add_argument("--annee", type=int, required=True)
    parser.add_argument("--forcer", action="store_true",
                        help="réécrire une année déjà figée")
    args = parser.parse_args()

    with connexion() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT count(*), min(fige_le) FROM public.bilans_annuels WHERE annee = %s",
                        (args.annee,))
            deja, date_gel = cur.fetchone()
        if deja and not args.forcer:
            print(f"❌ {args.annee} est déjà figée ({deja} bilans au {date_gel}). "
                  "Relancer avec --forcer pour la réécrire.")
            return 1
        with conn.transaction(), conn.cursor() as cur:
            cur.execute("SET LOCAL statement_timeout = 0")
            cur.execute(REQUETE, {"annee": args.annee, "textes": list(TEXTES)})
            calcules, ecrites, retirees, ok = cur.fetchone()

    if not ok:
        print(f"❌ {calcules} bilans calculés, moins de la moitié des {deja} déjà figés : "
              "rien n'est écrit (vue vide ou incomplète ?).")
        return 1
    print(f"✅ {args.annee} : {calcules} bilans calculés, {ecrites} écrits, {retirees} retirés.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

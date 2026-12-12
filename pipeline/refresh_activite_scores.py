"""
refresh_activite_scores.py
Rafraîchit la vue matérialisée `activite_elus_mv` qui contient le score
d'activité (centiles + score composite + rang) des parlementaires, puis
`activite_elus_annee_mv`, le même classement année par année, puis
`themes_elus_mv`, leurs trois sujets de prédilection.

À exécuter en fin de cron nightly, après tous les imports qui alimentent
les compteurs sources (acteurs, dossiers, textes, amendements, questions,
prises de parole, présences en commission).

Après les deux premières vues, vérifie que la somme des années de chaque compteur
redonne le cumul (`comparer_annees_au_cumul`) et signale tout écart en anomalie, sans
faire échouer le job.

Le script pose `SET statement_timeout = 0` pour la session : un délai de requête
ferait échouer le rafraîchissement en cas de pic de charge.

Prérequis :
- Variables `PG*` (voir `_db.py`).
"""

import sys
from pathlib import Path
from dotenv import load_dotenv

from _alertes import signaler_anomalie
from _db import connexion

load_dotenv(dotenv_path=Path(__file__).resolve().parent.parent / ".env.local")

# Les onze compteurs que les deux vues partagent. La participation n'y est pas : c'est un
# taux, dont les termes par année sont vérifiés à l'écriture (`import_scrutins_cloud.py`,
# `sync_senat.py`).
COMPTEURS = (
    "nb_dossiers_inities", "nb_textes_cosignes", "nb_rapporteur", "nb_rapports_controle",
    "nb_amendements_auteur", "nb_amendements_cosignataire", "nb_questions_orales",
    "nb_questions_ecrites", "nb_prises_parole", "nb_commission_presences",
    "nb_interventions_commission",
)


def comparer_annees_au_cumul(cur) -> None:
    """Signale chaque élu dont la somme des années d'un compteur diffère du cumul.

    Un élu sans aucun jour de mandat (élu le jour même) n'a pas de ligne annuelle et
    n'est pas comparé.
    """
    sommes = ", ".join(f"sum(a.{c}) as {c}" for c in COMPTEURS)
    ecarts = ", ".join(f"case when s.{c} is distinct from c.{c} then '{c}' end" for c in COMPTEURS)
    cur.execute(f"""
        with s as (select a.uid, {sommes} from activite_elus_annee_mv a group by a.uid)
        select c.uid, c.prenom, c.nom, array_remove(array[{ecarts}], null) as colonnes
        from activite_elus_mv c join s on s.uid = c.uid
        where c.jours_actifs > 0
        order by c.uid
    """)
    lignes = [r for r in cur.fetchall() if r[3]]
    if not lignes:
        print(f"✅ Somme des années = cumul, pour les {len(COMPTEURS)} compteurs")
        return
    exemples = "; ".join(f"{p} {n} ({u}) : {', '.join(cols)}" for u, p, n, cols in lignes[:10])
    signaler_anomalie(
        "refresh_activite_scores",
        f"{len(lignes)} élu(s) dont la somme des années diffère du cumul. {exemples}",
    )


print("⏳ Rafraîchissement de activite_elus_mv…")
try:
    conn = connexion(autocommit=True)
except Exception as e:
    print(f"❌ Connexion Postgres impossible : {e}", file=sys.stderr)
    sys.exit(1)

with conn:
    with conn.cursor() as cur:
        cur.execute("SET statement_timeout = 0")
        cur.execute("REFRESH MATERIALIZED VIEW CONCURRENTLY public.activite_elus_mv")
    print("✅ activite_elus_mv rafraîchie")

    # Le classement par année lit les mêmes sources que le cumul, plus les deux
    # détails par année d'`acteurs` : rafraîchi juste après lui, le même jour, pour que
    # les jours de mandat des deux vues se comparent.
    # Une panne ici (vue absente, migration pas encore appliquée) ne doit pas priver
    # `themes_elus_mv` de son rafraîchissement : l'erreur est gardée, puis relevée à la
    # fin, pour que le job sorte quand même en échec.
    print("⏳ Rafraîchissement de activite_elus_annee_mv…")
    erreur_annee = None
    try:
        with conn.cursor() as cur:
            cur.execute("REFRESH MATERIALIZED VIEW CONCURRENTLY public.activite_elus_annee_mv")
            print("✅ activite_elus_annee_mv rafraîchie")
            comparer_annees_au_cumul(cur)
    except Exception as e:
        print(f"❌ activite_elus_annee_mv : {e}", file=sys.stderr)
        erreur_annee = e

    # Sujets de prédilection de la fiche élu : la vue lit les amendements, prises de
    # parole et présences par dossier, que les imports de la nuit viennent d'écrire.
    # En dernier : une vue absente (migration pas encore appliquée) ou en échec fait
    # échouer le job, après que `activite_elus_mv` a déjà été rafraîchie.
    print("⏳ Rafraîchissement de themes_elus_mv…")
    with conn.cursor() as cur:
        cur.execute("REFRESH MATERIALIZED VIEW CONCURRENTLY public.themes_elus_mv")
    print("✅ themes_elus_mv rafraîchie")

    if erreur_annee is not None:
        raise erreur_annee

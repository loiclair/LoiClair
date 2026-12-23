"""Tests de la commande de relance du bilan. Sans base ni réseau.

Exécuter avec : PYTHONPATH=pipeline python3 -P -m unittest test_bilan_nightly
"""

import unittest

from bilan_nightly import ALIMENTENT_LE_SCORE, commande_de_relance
from nightly import ETAPES

# Étapes qui n'écrivent rien de ce que lit `activite_elus_mv`. `legifrance` et
# `application-lois` écrivent dans `textes`, mais ni auteurs, ni cosignataires, ni
# rapporteurs, les seules lignes que la vue compte ; `actes` n'y ajoute que des uid.
HORS_DU_SCORE = {
    "wikipedia", "actes", "elections", "traduire-titres", "cache-debats", "legifrance",
    "application-lois", "decouper-textes", "exposes", "classer-impacts", "presse", "hatvp",
    "transparence-an", "transparence-senat", "score-activite", "cc-decisions",
    "search-summaries",
}


def etapes_relancees(*echecs: str) -> list[str]:
    commande = commande_de_relance({e: 1 for e in echecs})
    return commande.split("etapes=")[1].split(",")


class AlimententLeScore(unittest.TestCase):
    def test_chaque_etape_est_classee_une_fois(self):
        self.assertEqual({id_ for id_, _ in ETAPES}, ALIMENTENT_LE_SCORE | HORS_DU_SCORE)
        self.assertEqual(set(), ALIMENTENT_LE_SCORE & HORS_DU_SCORE)

    def test_le_score_passe_apres_ce_qui_l_alimente(self):
        ids = [id_ for id_, _ in ETAPES]
        apres = set(ids[ids.index("score-activite"):])
        self.assertEqual(set(), ALIMENTENT_LE_SCORE & apres)


class CommandeDeRelance(unittest.TestCase):
    def test_relance_le_score_avec_ce_qui_l_alimente(self):
        for etape in ("missions-flash", "interventions-commission", "scrutins", "dossiers"):
            with self.subTest(etape):
                self.assertEqual([etape, "score-activite"], etapes_relancees(etape))

    def test_actes_entraine_les_dossiers_donc_le_score(self):
        self.assertEqual(["dossiers", "actes", "score-activite"], etapes_relancees("actes"))

    def test_une_etape_hors_du_score_se_relance_seule(self):
        self.assertEqual(["presse"], etapes_relancees("presse"))


if __name__ == "__main__":
    unittest.main()

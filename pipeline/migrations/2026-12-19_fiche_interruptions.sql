-- 2026-12-19 : nuits de suite où la fiche courte d'un dossier a été interrompue (LOI-50)
--
-- POURQUOI. `generate_search_summaries.py` relit plus loin un gros rapport dont le début
-- n'est qu'un sommaire, jusqu'à trois essais. Quand une erreur du modèle, une réponse
-- coupée ou un refus arrêtait le 2ᵉ ou le 3ᵉ essai, le texte était quand même noté lu
-- (`search_source_texte_uid`) et le dossier restait sans résumé. Il repasse désormais la
-- nuit suivante ; cette colonne compte ces nuits pour borner les relances, chaque appel
-- étant payant (plafond `NB_NUITS_INTERROMPUES` du script).
--
-- Écrite et lue par `generate_search_summaries.py` seul, remise à 0 dès que le texte est
-- noté lu. À appliquer avant de pousser le script : sa sélection lit la colonne.
--
-- Valeur par défaut constante : l'ajout ne réécrit pas la table (Postgres 11 et plus).
--
-- CONTRÔLE APRÈS :
--   SELECT count(*) FROM dossiers_legislatifs WHERE fiche_interruptions <> 0;  -- 0

BEGIN;

-- `ALTER TABLE` demande un verrou exclusif, qui fait attendre derrière lui toutes les
-- lectures du site : mieux vaut échouer et relancer.
SET LOCAL lock_timeout = '5s';

ALTER TABLE dossiers_legislatifs
  ADD COLUMN IF NOT EXISTS fiche_interruptions smallint NOT NULL DEFAULT 0;

COMMIT;

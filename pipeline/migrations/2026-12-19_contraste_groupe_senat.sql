-- 2026-12-19 : votes finaux des sénateurs, avec et sans groupe (LOI-39)
--
-- POURQUOI. /Facts/participation recomptait ces votes en SQL depuis
-- `scrutins.votes_nominatifs`, alors que `compute_senateur_stats` (`pipeline/sync_senat.py`)
-- les compte déjà chaque nuit. Deux règles d'exclusion vivaient côte à côte : le
-- 2026-11-07, le président du Sénat était compté absent d'un côté et exclu de l'autre.
--
-- FORME. Par sénateur et non par groupe : la page compte aussi les personnes de chaque
-- camp, et celles qui ont assez de votes possibles. Un sénateur passé par les deux
-- situations a des valeurs dans les deux camps. Le groupe est celui du jour du scrutin.
-- Pas de valeur par défaut : NULL veut dire « jamais calculé » (un député), 0 « aucun
-- vote dans ce camp ».
--
-- SCORE. `activite_elus_mv` ne lit pas ces colonnes : `ACTIVITE_METHODE_MAJ` ne bouge pas.
--
-- ORDRE : appliquer AVANT de pousser `sync_senat.py`, qui écrit ces colonnes chaque nuit ;
-- puis laisser passer un import du Sénat AVANT le `/release` du site. Les colonnes sont NULL
-- jusque-là, et /Facts/participation masquerait sans erreur le graphique avec ou sans
-- groupe et les phrases qui le citent.
-- CONTRÔLE AVANT `/release` (attendu : 0, sauf sénateur que l'import ne rapproche pas par nom) :
--   SELECT count(*) FROM acteurs
--   WHERE en_exercice AND est_senateur_actuel AND scrutins_finaux_avec_groupe IS NULL;
-- RETOUR ARRIÈRE : retirer le code, puis `DROP COLUMN` sur les quatre colonnes.

BEGIN;

-- `ALTER TABLE acteurs` demande un verrou exclusif, qui fait attendre derrière lui toutes
-- les lectures du site : mieux vaut échouer et relancer.
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.acteurs
  ADD COLUMN IF NOT EXISTS votes_finaux_avec_groupe integer,
  ADD COLUMN IF NOT EXISTS scrutins_finaux_avec_groupe integer,
  ADD COLUMN IF NOT EXISTS votes_finaux_sans_groupe integer,
  ADD COLUMN IF NOT EXISTS scrutins_finaux_sans_groupe integer;

COMMENT ON COLUMN public.acteurs.votes_finaux_avec_groupe IS
  'Sénat : votes finaux émis (pour, contre, abstention) un jour où le sénateur avait un groupe. Écrit par sync_senat.py.';
COMMENT ON COLUMN public.acteurs.scrutins_finaux_avec_groupe IS
  'Sénat : votes finaux possibles (votes émis et absences) un jour où le sénateur avait un groupe. Mêmes exclusions que scrutins_finaux_pendant_mandat.';
COMMENT ON COLUMN public.acteurs.votes_finaux_sans_groupe IS
  'Sénat : votes finaux émis un jour où le sénateur était non-inscrit. Écrit par sync_senat.py.';
COMMENT ON COLUMN public.acteurs.scrutins_finaux_sans_groupe IS
  'Sénat : votes finaux possibles un jour où le sénateur était non-inscrit. Mêmes exclusions que scrutins_finaux_pendant_mandat.';

COMMIT;

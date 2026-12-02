-- 2026-12-01 : détail par année des amendements de chaque élu sur chaque dossier (LOI-96)
--
-- POURQUOI. Le bilan annuel d'un élu (« Mon année 2026 au Parlement ») montre les textes
-- qui l'ont le plus mobilisé dans l'année : ses interventions, datées par `debat_seances`,
-- et ses amendements. `dossier_amendements_elus.nb_deposes` compte ces derniers sur toute
-- la vie du dossier, sans date : un dossier déposé en 2025 et amendé surtout en 2025
-- remonterait dans le bilan 2026.
--
-- LA COLONNE. `deposes_par_annee` détaille `nb_deposes` par année civile de dépôt,
-- `{"2025": 12, "2026": 3}`. `import_amendements.py` connaît déjà cette année (elle sert à
-- `acteurs.amendements_par_annee`) : il l'écrit dans le même passage que `nb_deposes`.
-- Un amendement du Sénat sans `datdep` compte dans `nb_deposes` et pas dans le détail,
-- dont la somme peut donc être inférieure au total. `nb_deposes` ne change pas, et ses
-- lecteurs (`elus-actifs.ts`) non plus.
--
-- APRÈS. La colonne reste NULL jusqu'au prochain passage de l'import, qui réécrit alors
-- toutes les lignes une fois (le détail passe de NULL à sa valeur), puis seulement
-- celles qui changent.
--
-- CONTRÔLE APRÈS L'IMPORT :
--   SELECT count(*) FILTER (WHERE deposes_par_annee IS NULL), count(*) FROM dossier_amendements_elus;
--   SELECT count(*) FROM dossier_amendements_elus
--   WHERE (SELECT sum(value::int) FROM jsonb_each_text(deposes_par_annee)) > nb_deposes;  -- 0 attendu

ALTER TABLE public.dossier_amendements_elus ADD COLUMN IF NOT EXISTS deposes_par_annee jsonb;

COMMENT ON COLUMN public.dossier_amendements_elus.deposes_par_annee IS
  'nb_deposes par année civile de dépôt, {"2026": n} ; somme <= nb_deposes (un amendement du Sénat sans date n''y figure pas). Écrit par import_amendements.py, lu par figer_bilan_annuel.py.';

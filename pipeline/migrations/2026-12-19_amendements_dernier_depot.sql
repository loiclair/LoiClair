-- 2026-12-19 (1/2) : date du dernier amendement de chaque élu sur chaque dossier (LOI-66)
--
-- POURQUOI. `themes_elus_mv` ne doit compter que le mandat en cours, mais
-- `dossier_amendements_elus` n'avait pas de date précise et ses lignes du Sénat remontent
-- à 2011. Le détail par année (`deposes_par_annee`) ne suffit pas : les mandats
-- commencent en cours d'année (2 octobre 2023 au Sénat, 18 juillet 2024 à l'Assemblée).
--
-- LA COLONNE. Jour du dernier amendement déposé par l'élu, comme auteur principal, sur
-- le dossier. La vue compte un dossier une fois, quel que soit le nombre d'amendements :
-- cette date dit exactement si l'élu en a déposé au moins un depuis une date donnée.
-- NULL si aucun amendement du couple n'est daté par la source.
--
-- ORDRE. 1. ce fichier ; 2. un passage de `ecrire_amendements_elus`
-- (`import_amendements.py`), qui remplit la colonne ; 3. `2026-12-19_themes_elus_dernier_depot.sql`.
-- La vue recréée sur une colonne vide perdrait tous les amendements.
--
-- CONTRÔLE APRÈS L'IMPORT :
--   SELECT chambre, count(*) FILTER (WHERE dernier_depot IS NULL), count(*)
--   FROM dossier_amendements_elus GROUP BY 1;

ALTER TABLE public.dossier_amendements_elus ADD COLUMN IF NOT EXISTS dernier_depot date;

COMMENT ON COLUMN public.dossier_amendements_elus.dernier_depot IS
  'Jour du dernier amendement déposé par l''élu (auteur principal) sur le dossier ; NULL si aucun n''est daté. Écrit par import_amendements.py, lu par themes_elus_mv.';

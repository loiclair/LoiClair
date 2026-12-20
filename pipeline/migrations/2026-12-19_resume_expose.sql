-- 2026-12-19 : résumé IA de l'exposé des motifs, sur la ligne du dossier (LOI-55)
--
-- POURQUOI. L'exposé (`dossiers_legislatifs.expose`, migration 2026-11-11) n'était affiché
-- nulle part. La fiche en montre désormais un résumé, écrit par `/api/resume-expose` à la
-- première ouverture, puis servi à tous les lecteurs.
--
-- FORME. Comme les résumés de débats, déjà sur cette table : une colonne de texte et une
-- colonne de version par langue, parce que les prompts français et anglais n'ont pas la
-- même empreinte (voir 2026-09-09_versions_prompt_par_langue.sql).
--   - `resume_expose_ia`, `_en` : l'objet JSON rendu par le modèle (SCHEMA_RESUME_EXPOSE).
--   - `resume_expose_version`, `_en` : empreinte du prompt et empreinte de l'exposé lu,
--     « <prompt>-<exposé> ». L'une ou l'autre change : le résumé est réécrit à la visite
--     suivante.
--   - `resume_expose_created_at` : date de la dernière écriture, les deux langues confondues.
-- Écrites par `/api/resume-expose` seul ; aucun import ne les touche.
--
-- ORDRE : appliquer AVANT le code qui lit ces colonnes, la fiche les demande dans sa requête.
-- Additive, sans valeur par défaut : la table n'est pas réécrite, aucune ligne ne change.
-- RETOUR ARRIÈRE : retirer le code, puis `DROP COLUMN` sur les cinq colonnes.

BEGIN;

-- `ALTER TABLE` demande un verrou exclusif, qui fait attendre derrière lui toutes les
-- lectures du site : mieux vaut échouer et relancer.
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.dossiers_legislatifs
  ADD COLUMN IF NOT EXISTS resume_expose_ia text,
  ADD COLUMN IF NOT EXISTS resume_expose_ia_en text,
  ADD COLUMN IF NOT EXISTS resume_expose_version text,
  ADD COLUMN IF NOT EXISTS resume_expose_version_en text,
  ADD COLUMN IF NOT EXISTS resume_expose_created_at timestamptz;

COMMENT ON COLUMN public.dossiers_legislatifs.resume_expose_ia IS
  'Résumé IA de l''exposé des motifs, en français (JSON, SCHEMA_RESUME_EXPOSE). Écrit par /api/resume-expose.';
COMMENT ON COLUMN public.dossiers_legislatifs.resume_expose_ia_en IS
  'Résumé IA de l''exposé des motifs, en anglais (même forme).';
COMMENT ON COLUMN public.dossiers_legislatifs.resume_expose_version IS
  'Version du résumé français : empreinte du prompt, tiret, empreinte de l''exposé lu.';
COMMENT ON COLUMN public.dossiers_legislatifs.resume_expose_version_en IS
  'Version du résumé anglais : empreinte du prompt, tiret, empreinte de l''exposé lu.';

COMMIT;

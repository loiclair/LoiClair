-- 2026-12-02 : jours au Gouvernement avec siège, retirés des jours comptés (LOI-108, D-382)
-- À appliquer après `2026-12-02_presidences_groupe.sql` et avant
-- `2026-12-02_activite_anciens_presidents_groupe.sql`.
--
-- POURQUOI. Un parlementaire nommé au Gouvernement garde son siège un mois, et les vues
-- d'activité ne le déduisaient qu'à la perte du siège : au 2026-12-02, Bruno Retailleau,
-- une fois sa présidence de groupe retirée, aurait été classé en 2024 sur 20 jours passés
-- au ministère de l'Intérieur.
--
-- LA RÈGLE. Sont retirés les jours d'un mandat `GOUVERNEMENT` **commencé après** la période
-- de siège qu'il recouvre. Un ministre démissionnaire élu député (été 2024) a commencé au
-- Gouvernement avant son siège et a siégé : ses jours restent comptés, comme ceux de ses
-- collègues.
--
-- COLONNES sur `acteurs` :
--   - `periodes_gouvernement` : [{debut, fin}], dates au jour, `fin` incluse et NULL si en
--     cours, pour les mandats qui touchent les fenêtres d'activité. Écrite par
--     `import_acteurs_organes_cloud.py`.
--   - les deux détails `*_hors_presidence` prennent le nom de ce qu'ils portent désormais,
--     `participation_jours_comptes` et `amendements_jours_comptes`. Aucun code en ligne ne
--     les lit : renommer ne coûte rien avant le push.
--
-- LA VUE `activite_jours_comptes` reste la seule définition des jours comptés. Elle a une
-- ligne pour un élu en exercice, hors président de groupe en fonction, qui perd au moins un
-- jour de son mandat :
--   - `jours` : le mandat moins `jours_retires` ;
--   - `jours_retires` : présidences, raccords (voir la migration précédente) et jours au
--     Gouvernement après nomination ;
--   - `presidence` : la part des jours de mandat retirée pour présidence, raccords compris.
--     Vide pour un élu retiré seulement pour le Gouvernement : c'est elle qui fait un
--     « ancien président de groupe ».
--
-- ORDRE D'APPLICATION : avant le push sur `main` du code des imports, que le cron lit.
-- Aucun chiffre publié ne change : seules les vues matérialisées de la migration suivante
-- lisent cette vue.
--
-- CONTRÔLES APRÈS L'IMPORT DES ACTEURS :
--   SELECT a.nom, j.jours, j.presidence FROM activite_jours_comptes j
--   JOIN acteurs a USING (uid) ORDER BY 1;
--   -- Retailleau (PA2538) : aucun jour compté en 2024.

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.acteurs ADD COLUMN IF NOT EXISTS periodes_gouvernement jsonb;
ALTER TABLE public.acteurs RENAME COLUMN participation_hors_presidence TO participation_jours_comptes;
ALTER TABLE public.acteurs RENAME COLUMN amendements_hors_presidence TO amendements_jours_comptes;

COMMENT ON COLUMN public.acteurs.periodes_gouvernement IS
  'Mandats GOUVERNEMENT lus dans l''AMO30 qui touchent les fenêtres d''activité : [{debut, fin}], fin incluse, NULL si en cours. Écrit par import_acteurs_organes_cloud.py.';

CREATE OR REPLACE VIEW public.activite_jours_comptes AS
WITH concernes AS (
  SELECT
    a.uid,
    CASE WHEN a.est_depute_actuel THEN DATE '2024-07-18' ELSE DATE '2023-10-02' END AS borne,
    a.periodes_mandat_assemblee,
    a.date_debut_mandat,
    a.periodes_president_groupe,
    a.periodes_gouvernement
  FROM public.acteurs a
  WHERE (a.est_depute_actuel OR a.est_senateur_actuel)
    AND (a.periodes_president_groupe IS NOT NULL OR a.periodes_gouvernement IS NOT NULL)
    -- Même détection de la présidence en cours que les vues d'activité.
    AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(a.mandats) m
      WHERE m->>'typeOrgane' IN ('GP', 'GROUPESENAT')
        AND m->'infosQualite'->>'codeQualite' = 'Président'
        AND m->>'dateFin' IS NULL
    )
),
plages AS (
  SELECT
    x.uid,
    x.periodes_gouvernement,
    -- Même union de périodes que `activite_elus_mv`, repli compris.
    COALESCE(
      (
        SELECT range_agg(daterange(
          GREATEST((p->>'debut')::date, x.borne),
          LEAST(COALESCE((p->>'fin')::date, CURRENT_DATE), CURRENT_DATE),
          '[)'
        ))
        FROM jsonb_array_elements(x.periodes_mandat_assemblee) p
        WHERE LEAST(COALESCE((p->>'fin')::date, CURRENT_DATE), CURRENT_DATE) > x.borne
      ),
      CASE WHEN GREATEST(x.date_debut_mandat, x.borne) < CURRENT_DATE
           THEN datemultirange(daterange(GREATEST(x.date_debut_mandat, x.borne), CURRENT_DATE, '[)'))
           ELSE '{}'::datemultirange
      END
    ) AS mandat,
    COALESCE(
      (
        SELECT range_agg(daterange((p->>'debut')::date, (p->>'fin')::date, '[]'))
        FROM jsonb_array_elements(x.periodes_president_groupe) p
      ),
      '{}'::datemultirange
    ) AS presidence
  FROM concernes x
),
ministere AS (
  SELECT
    pl.uid,
    pl.mandat,
    pl.presidence,
    -- Nomination postérieure au début du siège. Le début d'une période de mandat rognée à
    -- la borne de la chambre vaut la borne : un mandat de ministre antérieur reste compté.
    COALESCE(
      (
        SELECT range_agg(r * daterange((g->>'debut')::date, (g->>'fin')::date, '[]'))
        FROM jsonb_array_elements(pl.periodes_gouvernement) g
        CROSS JOIN LATERAL unnest(pl.mandat) AS r
        WHERE (g->>'debut')::date > lower(r)
          AND r && daterange((g->>'debut')::date, (g->>'fin')::date, '[]')
      ),
      '{}'::datemultirange
    ) AS gouvernement
  FROM plages pl
),
retraits AS (
  SELECT
    mi.uid,
    mi.mandat,
    mi.presidence,
    mi.gouvernement,
    COALESCE(
      (
        SELECT range_agg(r)
        FROM unnest(mi.mandat - (mi.presidence + mi.gouvernement)) AS r
        WHERE upper(r) < CURRENT_DATE
          AND upper(r) - lower(r) < 7
          AND EXISTS (SELECT 1 FROM unnest(mi.presidence) AS pr WHERE pr -|- r)
      ),
      '{}'::datemultirange
    ) AS raccords
  FROM ministere mi
  WHERE mi.mandat && (mi.presidence + mi.gouvernement)
)
SELECT
  uid,
  mandat - (presidence + gouvernement + raccords) AS jours,
  presidence + gouvernement + raccords AS jours_retires,
  mandat * (presidence + raccords) AS presidence
FROM retraits;

COMMENT ON VIEW public.activite_jours_comptes IS
  'Jours comptés dans le score d''activité d''un parlementaire en exercice qui en perd : mandat moins présidences de groupe passées, raccords et jours au Gouvernement après nomination. Seule définition, lue par les deux vues d''activité et les imports.';
COMMENT ON COLUMN public.acteurs.participation_jours_comptes IS
  'participation_par_annee restreinte aux jours comptés (vue activite_jours_comptes) ; NULL hors de cette vue. Écrit par import_scrutins_cloud.py et sync_senat.py.';
COMMENT ON COLUMN public.acteurs.amendements_jours_comptes IS
  'amendements_par_annee restreint aux jours comptés (vue activite_jours_comptes) ; NULL hors de cette vue. Écrit par import_amendements.py.';

COMMIT;

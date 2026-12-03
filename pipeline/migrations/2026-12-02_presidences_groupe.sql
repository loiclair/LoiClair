-- 2026-12-02 : présidences de groupe et jours comptés d'un ancien président (LOI-108, D-382)
--
-- POURQUOI. Les vues d'activité n'écartent un président de groupe que pendant sa fonction.
-- Dès qu'il la quitte, il est noté sur tout son mandat, jours de présidence compris, alors
-- que son travail de président n'entre dans aucun compteur. L'AMO30 garde les présidences
-- closes : c'est notre import qui les perdait (`mandats` ne garde que les mandats en cours
-- et une partie des autres). Aucune saisie à la main.
--
-- TROIS COLONNES sur `acteurs` :
--   - `periodes_president_groupe` : [{debut, fin, groupe}], dates au jour, `fin` incluse et
--     NULL si en cours. Écrite par `import_acteurs_organes_cloud.py`.
--   - `participation_hors_presidence` : {"2025": {"votes": n, "scrutins": m}}, les termes du
--     taux de participation hors des jours retirés. Écrite par `import_scrutins_cloud.py` et
--     `sync_senat.py`, pour les seuls élus de la vue ci-dessous ; NULL pour les autres.
--   - `amendements_hors_presidence` : {"2025": {"auteur": n, "cosign": m}}, idem, écrite par
--     `import_amendements.py`.
--
-- LA VUE `activite_jours_comptes` est la seule définition des jours comptés. Elle n'a de
-- ligne que pour un élu en exercice, **ancien** président de groupe (aucune présidence en
-- cours : un président en fonction reste exclu en bloc, ses compteurs inchangés), dont
-- au moins un jour de présidence tombe dans le mandat de sa chambre actuelle.
--   - `jours` : l'union des périodes de mandat, bornée comme dans le cumul (AN 2024-07-18,
--     Sénat 2023-10-02, aujourd'hui), moins les présidences et les raccords.
--   - `jours_retires` : présidences et raccords. Les compteurs écartent un événement daté
--     d'un de ces jours, et rien d'autre : hors de là, ils gardent la règle de tout le monde.
--   - Raccord : un tronçon hors présidence **terminé** de moins de 7 jours, accolé à une
--     présidence, compte comme présidence (le 2024-07-18, veille de la constitution des
--     groupes ; les quelques jours d'un renouvellement sénatorial). Le tronçon en cours
--     compte dès son premier jour.
--
-- ORDRE D'APPLICATION : avant le push sur `main` du code des imports, que le cron lit.
-- Les colonnes sont vides jusqu'au passage des trois imports. Aucun chiffre publié ne
-- change : seules les vues matérialisées de la migration suivante lisent cette vue.
--
-- CONTRÔLES APRÈS L'IMPORT DES ACTEURS :
--   SELECT a.nom, j.jours FROM activite_jours_comptes j JOIN acteurs a USING (uid) ORDER BY 1;
--   -- Le Pen (PA720614) : des jours depuis le 2026-10-28, aucun en 2024.

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.acteurs ADD COLUMN IF NOT EXISTS periodes_president_groupe jsonb;
ALTER TABLE public.acteurs ADD COLUMN IF NOT EXISTS participation_hors_presidence jsonb;
ALTER TABLE public.acteurs ADD COLUMN IF NOT EXISTS amendements_hors_presidence jsonb;

COMMENT ON COLUMN public.acteurs.periodes_president_groupe IS
  'Présidences de groupe politique (GP, GROUPESENAT) lues dans l''AMO30, closes comprises : [{debut, fin, groupe}], fin incluse, NULL si en cours. Écrit par import_acteurs_organes_cloud.py.';
COMMENT ON COLUMN public.acteurs.participation_hors_presidence IS
  'participation_par_annee restreinte aux jours comptés (vue activite_jours_comptes) ; NULL hors de cette vue. Écrit par import_scrutins_cloud.py et sync_senat.py.';
COMMENT ON COLUMN public.acteurs.amendements_hors_presidence IS
  'amendements_par_annee restreint aux jours comptés (vue activite_jours_comptes) ; NULL hors de cette vue. Écrit par import_amendements.py.';

CREATE OR REPLACE VIEW public.activite_jours_comptes AS
WITH anciens AS (
  SELECT
    a.uid,
    CASE WHEN a.est_depute_actuel THEN DATE '2024-07-18' ELSE DATE '2023-10-02' END AS borne,
    a.periodes_mandat_assemblee,
    a.date_debut_mandat,
    a.periodes_president_groupe
  FROM public.acteurs a
  WHERE (a.est_depute_actuel OR a.est_senateur_actuel)
    AND a.periodes_president_groupe IS NOT NULL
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
    (
      SELECT range_agg(daterange((p->>'debut')::date, (p->>'fin')::date, '[]'))
      FROM jsonb_array_elements(x.periodes_president_groupe) p
    ) AS presidence
  FROM anciens x
),
retraits AS (
  SELECT
    pl.uid,
    pl.mandat,
    pl.presidence + COALESCE(
      (
        SELECT range_agg(r)
        FROM unnest(pl.mandat - pl.presidence) AS r
        WHERE upper(r) < CURRENT_DATE
          AND upper(r) - lower(r) < 7
          AND EXISTS (SELECT 1 FROM unnest(pl.presidence) AS pr WHERE pr -|- r)
      ),
      '{}'::datemultirange
    ) AS jours_retires
  FROM plages pl
  WHERE pl.mandat && pl.presidence
)
SELECT
  uid,
  mandat - jours_retires AS jours,
  jours_retires
FROM retraits;

COMMENT ON VIEW public.activite_jours_comptes IS
  'Jours comptés dans le score d''activité d''un ancien président de groupe en exercice : mandat moins présidences et raccords. Seule définition, lue par les deux vues d''activité et les imports.';

GRANT SELECT ON public.activite_jours_comptes TO essai_lecture;

COMMIT;

-- 2026-12-19 (2/2) : les sujets de prédilection bornés sur la date des amendements (LOI-66)
--
-- POURQUOI. La source « amendement » de `themes_elus_mv` gardait un couple (élu, dossier)
-- dès que le dossier avait un acte pendant le mandat, même si l'élu ne l'avait amendé
-- qu'avant. Elle lit maintenant `dossier_amendements_elus.dernier_depot` : le couple
-- compte si l'élu y a déposé au moins un amendement depuis `debut_fenetre`.
--
-- La définition est celle de `2026-10-27_themes_elus.sql`, qui explique la méthode, à
-- cette seule condition près.
--
-- À appliquer à la main, APRÈS `2026-12-19_amendements_dernier_depot.sql` et un passage
-- de l'import : `dernier_depot` vide, la source « amendement » disparaîtrait.
--
-- CONTRÔLE APRÈS :
--   SELECT chambre, count(DISTINCT uid), count(*) FROM themes_elus_mv GROUP BY 1;
--
-- RETOUR ARRIÈRE : rejouer la vue de `2026-10-27_themes_elus.sql`.

BEGIN;

SET LOCAL statement_timeout = 0;

DROP MATERIALIZED VIEW IF EXISTS public.themes_elus_mv;

CREATE MATERIALIZED VIEW public.themes_elus_mv AS
-- Population et fenêtre recopiées d'`active_acteurs` dans `activite_elus_mv` : élus en
-- exercice hors ministres, mandat compté depuis `debut_fenetre`.
WITH elus AS (
  SELECT a.uid,
         CASE WHEN a.est_depute_actuel THEN 'AN' ELSE 'SN' END AS chambre,
         GREATEST(
           CASE WHEN a.est_depute_actuel THEN DATE '2024-07-18' ELSE DATE '2023-10-02' END,
           COALESCE(
             (SELECT min((p->>'debut')::date) FROM jsonb_array_elements(a.periodes_mandat_assemblee) p),
             a.date_debut_mandat
           )
         ) AS debut_fenetre
  FROM public.acteurs a
  WHERE (a.est_depute_actuel OR a.est_senateur_actuel)
    AND a.est_ministre_actuel IS NOT TRUE
),
-- Même règle que `dossiers_gouvernement` du score (D-152).
dossiers_gouvernement AS (
  SELECT dl.uid
  FROM public.dossiers_legislatifs dl
  WHERE EXISTS (
    SELECT 1 FROM unnest(dl.textes_associes_refs) r
    WHERE r LIKE 'PRJL%' OR r LIKE 'DECL%'
  )
),
-- (élu, source, dossier), chacune déjà bornée au mandat en cours de l'élu.
activite_dossiers AS (
  -- Dépôts : `initiateurs` du score.
  SELECT x.uid, 'depot' AS source, x.dossier_uid
  FROM (
    SELECT dl.initiateur_acteur_ref AS uid, dl.uid AS dossier_uid, dl.date_depot
    FROM public.dossiers_legislatifs dl
    WHERE dl.initiateur_acteur_ref IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM dossiers_gouvernement g WHERE g.uid = dl.uid)
    UNION
    SELECT unnest(t.auteurs_refs), t.dossier_ref, dl.date_depot
    FROM public.textes t
    JOIN public.dossiers_legislatifs dl ON dl.uid = t.dossier_ref
    WHERE t.auteurs_refs IS NOT NULL
      AND t.depot_code = 'INITDEP'
      AND dl.procedure_libelle <> 'Responsabilité pénale du président de la république'
      AND NOT EXISTS (SELECT 1 FROM dossiers_gouvernement g WHERE g.uid = dl.uid)
  ) x
  JOIN elus e ON e.uid = x.uid
  WHERE x.date_depot >= e.debut_fenetre
  UNION ALL
  -- Rapports : `rapports_portes` du score, législatifs et de contrôle confondus.
  SELECT x.uid, 'rapport', x.dossier_uid
  FROM (
    SELECT unnest(t.rapporteurs_refs) AS uid, t.dossier_ref AS dossier_uid, t.date_depot
    FROM public.textes t
    WHERE t.rapporteurs_refs IS NOT NULL
      AND t.dossier_ref IS NOT NULL
      AND (t.type_libelle ILIKE '%rapport%' OR t.type_libelle = 'Avis')
      AND t.denomination NOT ILIKE 'Annexe%'
  ) x
  JOIN elus e ON e.uid = x.uid
  WHERE x.date_depot >= e.debut_fenetre
  UNION ALL
  SELECT x.acteur_uid, 'amendement', x.dossier_uid
  FROM public.dossier_amendements_elus x
  JOIN elus e ON e.uid = x.acteur_uid AND e.chambre = x.chambre
  WHERE x.dernier_depot >= e.debut_fenetre
  UNION ALL
  -- Prises de parole : filtres de `dossier_orateurs` (2026-10-26_elus_actifs_dossier.sql).
  SELECT DISTINCT i.acteur_uid, 'parole', i.dossier_uid
  FROM public.debat_interventions i
  JOIN public.debat_seances s ON s.uid = i.seance_uid
  JOIN elus e
    ON e.uid = i.acteur_uid
   AND e.chambre = CASE WHEN i.seance_uid LIKE 'SEN:%' THEN 'SN' ELSE 'AN' END
  WHERE i.dossier_uid IS NOT NULL
    AND s.date_seance >= e.debut_fenetre
    AND coalesce(i.role_debat, '') <> 'president'
    AND coalesce(i.orateur_qualite, '') NOT IN ('président de séance', 'didascalie')
    AND NOT (
      coalesce(i.orateur_qualite, '') ILIKE 'ministre%'
      OR coalesce(i.orateur_qualite, '') ILIKE 'premier ministre%'
      OR coalesce(i.orateur_qualite, '') ILIKE 'première ministre%'
      OR coalesce(i.orateur_qualite, '') ILIKE 'garde des sceaux%'
      OR coalesce(i.orateur_qualite, '') ILIKE 'secrétaire d%tat%'
      OR coalesce(i.orateur_qualite, '') = 'secrétaire d'
    )
    AND i.nb_mots > 20
  UNION ALL
  SELECT x.acteur_uid, 'commission', x.dossier_uid
  FROM public.dossier_presences_elus x
  JOIN elus e ON e.uid = x.acteur_uid AND e.chambre = 'AN'
),
-- Un élément = (élu, source, objet, thème), compté une fois.
elements AS (
  SELECT DISTINCT e.uid, e.chambre, a.source, a.dossier_uid AS objet, th.theme
  FROM activite_dossiers a
  JOIN elus e ON e.uid = a.uid
  JOIN public.dossiers_legislatifs d ON d.uid = a.dossier_uid
  CROSS JOIN LATERAL unnest(d.themes) AS th(theme)
  UNION ALL
  SELECT e.uid, e.chambre, 'question', q.uid, r.theme
  FROM public.questions q
  JOIN elus e
    ON e.uid = q.uid_auteur
   AND e.chambre = CASE q.chambre WHEN 'AN' THEN 'AN' WHEN 'SENAT' THEN 'SN' END
  JOIN public.questions_rubriques_themes r ON r.rubrique = q.rubrique
  WHERE q.date_jo >= e.debut_fenetre
),
comptes AS (
  SELECT uid, chambre, source, theme, count(*) AS n
  FROM elements
  GROUP BY 1, 2, 3, 4
),
par_source AS (
  SELECT c.*,
         sum(n) OVER (PARTITION BY uid, source) AS total_source
  FROM comptes c
),
nb_sources AS (
  SELECT uid, count(DISTINCT source) AS nb FROM comptes GROUP BY uid
),
-- Part d'un thème dans l'activité de l'élu, chaque source pesant autant.
profils AS (
  SELECT p.uid, p.chambre, p.theme,
         sum(p.n::double precision / p.total_source) / max(s.nb) AS part,
         sum(p.n) AS nb_elements
  FROM par_source p
  JOIN nb_sources s USING (uid)
  GROUP BY 1, 2, 3
),
-- Moyenne de la chambre : somme des parts ÷ nombre d'élus de la chambre qui ont une
-- activité, ce qui compte à zéro ceux qui n'ont rien sur le thème.
population AS (
  SELECT chambre, count(DISTINCT uid) AS nb_elus FROM profils GROUP BY 1
),
moyennes AS (
  SELECT p.chambre, p.theme, sum(p.part) / max(n.nb_elus) AS part_moyenne
  FROM profils p
  JOIN population n USING (chambre)
  GROUP BY 1, 2
),
classes AS (
  SELECT p.uid, p.chambre, p.theme,
         row_number() OVER (
           PARTITION BY p.uid
           ORDER BY p.part / m.part_moyenne DESC, p.theme COLLATE "C"
         ) AS rang
  FROM profils p
  JOIN moyennes m USING (chambre, theme)
  WHERE p.nb_elements >= 5
)
SELECT uid, chambre, rang::int AS rang, theme
FROM classes
WHERE rang <= 3;

-- Unique pour `REFRESH … CONCURRENTLY`, et lu par la fiche (`uid = …`).
CREATE UNIQUE INDEX themes_elus_mv_uid_rang ON public.themes_elus_mv (uid, rang);

COMMIT;

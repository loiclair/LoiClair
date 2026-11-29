-- 2026-11-29 : classement d'activité par année civile (LOI-97, D-376)
--
-- POURQUOI. `activite_elus_mv` ne donne qu'un cumul depuis le début du mandat. `/Activite`
-- et la fiche d'un élu proposent désormais de choisir une année, avec un classement
-- recalculé sur cette seule année.
--
-- LA RÈGLE (D-376). Même formule que le cumul (D-031) : chaque compte de l'année est
-- divisé par les jours de mandat actif de l'élu dans l'année, puis centilé dans sa
-- chambre. Deux différences seulement :
--   - pas de seuil de jours : tout élu qui a au moins un jour de mandat dans l'année est
--     classé (le seuil des 180 jours du cumul ne s'applique pas) ;
--   - centiles et rangs se calculent par (chambre, année).
-- Population inchangée : élus en exercice aujourd'hui, hors ministres ; présidents de
-- chambre et de groupe hors classement (D-123). Un élu à 0 jour de mandat dans une
-- année n'a pas de ligne pour cette année.
--
-- L'ANNÉE. Du 1er janvier au 31 décembre, bornée par le début de la fenêtre de la
-- chambre (AN 2024-07-18, Sénat 2023-10-02) et par la date du jour. Les jours actifs
-- d'une année sont l'intersection de la même union de périodes que le cumul
-- (`range_agg`) avec l'année : la somme des années redonne `jours_actifs` du cumul.
--
-- CHAQUE MESURE reprend la règle du cumul, avec l'année de sa date en plus :
--   - participation : `acteurs.participation_par_annee` (votes et scrutins finaux de
--     l'année, écrits par `import_scrutins_cloud.py` et `sync_senat.py` avec les mêmes
--     exclusions que le taux), taux = votes ÷ scrutins, arrondi à 2 décimales comme le
--     taux du mandat ;
--   - amendements : `acteurs.amendements_par_annee` (`import_amendements.py`, année de
--     dépôt) ;
--   - dossiers initiés : année de `dossiers_legislatifs.date_depot` ;
--   - textes cosignés : la première année de mandat de l'élu à partir de l'année de
--     `textes.date_depot`. La date de dépôt ne date pas une cosignature : à l'Assemblée,
--     un député peut cosigner un texte déposé avant son arrivée (97 cosignatures de 43
--     députés au 2026-11-28), ou pendant une absence comme ministre (1 au 2026-11-29),
--     et la cosignature tomberait sinon sur une année à 0 jour ;
--   - rapports (législatifs et de contrôle) : un dossier compte une fois par
--     rapporteur, comme dans le cumul, dans l'année de son premier rapport sur ce
--     dossier. Compter chaque année où il en dépose un ferait dépasser le cumul ;
--   - questions : année de `questions.date_jo`, chambre actuelle seulement, comme
--     `import_questions.update_counters` ;
--   - prises de parole : filtres de `recalc_nb_prises_parole()` (migration
--     `2026-11-29_prises_parole_periodes_mandat.sql`, séance pendant une période du
--     mandat), année de la séance ;
--   - présences en commission : année de la réunion, chambre actuelle seulement (les
--     réunions `SEN:` pour un sénateur, les autres pour un député), comme
--     `import_reunions_an.py` et `sync_senat.py`. Sans ce filtre, les présences à
--     l'Assemblée de 17 anciens députés élus sénateurs en 2026 tombaient sur leurs
--     années de sénateur. Un élu sans commission (compteur du cumul NULL, D-033) reste
--     NULL chaque année.
-- La somme des années de chaque compteur est égale au cumul : `refresh_activite_scores.py`
-- le vérifie après chaque rafraîchissement et signale tout écart. Les prises de parole
-- supposent `2026-11-29_prises_parole_periodes_mandat.sql` appliquée : avant elle, le
-- cumul comptait des interventions faites hors mandat (sept anciens ministres).
--
-- `activite_elus_mv` n'est pas touchée : aucun chiffre publié du cumul ne change.
-- `ACTIVITE_METHODE_MAJ` change quand même, une manière de classer étant ajoutée.
--
-- ORDRE D'APPLICATION : hors du cron nocturne, après
-- `2026-11-29_prises_parole_periodes_mandat.sql` (même règle de mandat pour les prises
-- de parole, sans quoi la somme des années diffère du cumul). Les deux colonnes jsonb doivent être
-- remplies (un passage des trois imports) pour que participation et amendements
-- comptent ; vides, elles rendent ces deux mesures NULL et la vue reste valide.
-- `CREATE MATERIALIZED VIEW` remplit la vue, sans `REFRESH` à lancer.
--
-- CONTRÔLES APRÈS :
--   - SELECT chambre, annee, count(*), count(score) FROM activite_elus_annee_mv GROUP BY 1, 2 ORDER BY 1, 2;
--   - `REFRESH MATERIALIZED VIEW CONCURRENTLY public.activite_elus_annee_mv;` passe.
--   - PYTHONPATH=pipeline python3 -P pipeline/refresh_activite_scores.py : aucun écart signalé.

BEGIN;

SET LOCAL statement_timeout = 0;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.acteurs ADD COLUMN IF NOT EXISTS amendements_par_annee jsonb;
ALTER TABLE public.acteurs ADD COLUMN IF NOT EXISTS participation_par_annee jsonb;

COMMENT ON COLUMN public.acteurs.amendements_par_annee IS
  'Amendements par année civile de dépôt, {"2025": {"auteur": n, "cosign": m}} ; somme = nb_amendements_auteur et nb_amendements_cosignataire. Écrit par import_amendements.py.';
COMMENT ON COLUMN public.acteurs.participation_par_annee IS
  'Termes du taux de participation aux votes finaux par année civile, {"2025": {"votes": n, "scrutins": m}} ; NULL quand le taux est NULL. Écrit par import_scrutins_cloud.py et sync_senat.py.';

DROP MATERIALIZED VIEW IF EXISTS public.activite_elus_annee_mv;

CREATE MATERIALIZED VIEW public.activite_elus_annee_mv AS
WITH active_acteurs AS (
  -- Recopié de `activite_elus_mv` (migration `2026-10-29_activite_motions_hors_cosignature.sql`),
  -- plus la borne de la chambre et les deux détails par année.
  SELECT
    a.uid,
    a.prenom,
    a.nom,
    a.groupe,
    CASE WHEN a.est_depute_actuel THEN 'AN' ELSE 'SN' END AS chambre,
    CASE WHEN a.est_depute_actuel THEN DATE '2024-07-18' ELSE DATE '2023-10-02' END AS borne,
    a.amendements_par_annee,
    a.participation_par_annee,
    a.nb_commission_presences,
    a.date_debut_mandat,
    a.periodes_mandat_assemblee,
    GREATEST(
      CASE WHEN a.est_depute_actuel THEN DATE '2024-07-18' ELSE DATE '2023-10-02' END,
      COALESCE(
        (SELECT min((p->>'debut')::date) FROM jsonb_array_elements(a.periodes_mandat_assemblee) p),
        a.date_debut_mandat
      )
    ) AS debut_fenetre,
    (
      EXISTS (
        SELECT 1 FROM jsonb_array_elements(a.mandats) m
        WHERE m->>'typeOrgane' = 'BUREAU'
          AND m->'infosQualite'->>'codeQualite' = 'Président'
          AND m->>'dateFin' IS NULL
      )
      OR a.periodes_president_senat IS NOT NULL
    ) AS est_president_chambre,
    EXISTS (
      SELECT 1 FROM jsonb_array_elements(a.mandats) m
      WHERE m->>'typeOrgane' IN ('GP', 'GROUPESENAT')
        AND m->'infosQualite'->>'codeQualite' = 'Président'
        AND m->>'dateFin' IS NULL
    ) AS est_president_groupe
  FROM acteurs a
  WHERE (a.est_depute_actuel = true OR a.est_senateur_actuel = true)
    AND (a.est_ministre_actuel IS NULL OR a.est_ministre_actuel = false)
),
-- Les jours de mandat de l'élu, en un multirange : l'union des périodes du cumul, ou, à
-- défaut de période valable, l'intervalle de repli du cumul (`date_debut_mandat`).
mandat AS (
  SELECT
    aa.uid,
    COALESCE(
      (
        SELECT range_agg(daterange(
          GREATEST((p->>'debut')::date, aa.borne),
          LEAST(COALESCE((p->>'fin')::date, CURRENT_DATE), CURRENT_DATE),
          '[)'
        ))
        FROM jsonb_array_elements(aa.periodes_mandat_assemblee) p
        WHERE LEAST(COALESCE((p->>'fin')::date, CURRENT_DATE), CURRENT_DATE) > aa.borne
      ),
      CASE WHEN GREATEST(aa.date_debut_mandat, aa.borne) < CURRENT_DATE
           THEN datemultirange(daterange(GREATEST(aa.date_debut_mandat, aa.borne), CURRENT_DATE, '[)'))
           ELSE '{}'::datemultirange
      END
    ) AS periodes
  FROM active_acteurs aa
),
-- Une ligne par (élu, année) où il a au moins un jour de mandat.
elu_annees AS (
  SELECT ea.*
  FROM (
    SELECT
      aa.*,
      y AS annee,
      COALESCE((
        SELECT SUM(upper(r) - lower(r))::int
        FROM unnest(m.periodes * datemultirange(daterange(make_date(y, 1, 1), make_date(y + 1, 1, 1), '[)'))) AS r
      ), 0) AS jours_actifs
    FROM active_acteurs aa
    JOIN mandat m ON m.uid = aa.uid
    CROSS JOIN LATERAL generate_series(
      extract(year FROM aa.borne)::int, extract(year FROM CURRENT_DATE)::int
    ) AS y
  ) ea
  WHERE ea.jours_actifs > 0
),
dossiers_gouvernement AS (
  SELECT dl.uid
  FROM dossiers_legislatifs dl
  WHERE EXISTS (
    SELECT 1 FROM unnest(dl.textes_associes_refs) r
    WHERE r LIKE 'PRJL%' OR r LIKE 'DECL%'
  )
),
initiateurs AS (
  SELECT dl.initiateur_acteur_ref AS acteur_uid, dl.uid AS dossier_uid, dl.date_depot
  FROM dossiers_legislatifs dl
  WHERE dl.initiateur_acteur_ref IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM dossiers_gouvernement g WHERE g.uid = dl.uid)
  UNION
  SELECT unnest(t.auteurs_refs) AS acteur_uid, t.dossier_ref AS dossier_uid, dl.date_depot
  FROM textes t
  INNER JOIN dossiers_legislatifs dl ON dl.uid = t.dossier_ref
  WHERE t.auteurs_refs IS NOT NULL
    AND t.depot_code = 'INITDEP'
    AND dl.procedure_libelle <> 'Responsabilité pénale du président de la république'
    AND NOT EXISTS (SELECT 1 FROM dossiers_gouvernement g WHERE g.uid = dl.uid)
),
-- Un dossier n'a qu'une date de dépôt : il tombe dans une seule année.
dossiers_count AS (
  SELECT i.acteur_uid AS uid, extract(year FROM i.date_depot)::int AS annee,
         COUNT(DISTINCT i.dossier_uid) AS cnt
  FROM initiateurs i
  INNER JOIN active_acteurs aa ON aa.uid = i.acteur_uid
  WHERE i.date_depot >= aa.debut_fenetre
  GROUP BY 1, 2
),
initiated_pairs AS (
  SELECT i.acteur_uid, i.dossier_uid
  FROM initiateurs i
  WHERE i.acteur_uid IN (SELECT uid FROM active_acteurs)
),
cosignatures AS (
  SELECT exp.a_uid, extract(year FROM exp.date_depot)::int AS annee_depot
  FROM (
    SELECT unnest(t.cosignataires_refs) AS a_uid, t.uid AS texte_uid, t.dossier_ref, t.depot_code, t.chambre, t.date_depot
    FROM textes t
    WHERE t.cosignataires_refs IS NOT NULL
      AND (
        (t.chambre = 'Sénat' AND t.date_depot >= DATE '2023-10-02')
        OR (t.chambre <> 'Sénat' AND t.date_depot >= DATE '2024-07-18')
      )
    UNION
    SELECT unnest(t.auteurs_refs) AS a_uid, t.uid AS texte_uid, t.dossier_ref, t.depot_code, t.chambre, t.date_depot
    FROM textes t
    WHERE t.auteurs_refs IS NOT NULL
      AND (
        (t.chambre = 'Sénat' AND t.date_depot >= DATE '2023-10-02')
        OR (t.chambre <> 'Sénat' AND t.date_depot >= DATE '2024-07-18')
      )
  ) exp
  INNER JOIN active_acteurs aa ON aa.uid = exp.a_uid
  WHERE (aa.chambre = 'SN') = (exp.chambre = 'Sénat')
    AND NOT EXISTS (
      SELECT 1 FROM initiated_pairs ip
      WHERE ip.acteur_uid = exp.a_uid
        AND ip.dossier_uid = exp.dossier_ref
    )
    AND COALESCE(exp.depot_code, '') NOT LIKE 'MOTION%'
    AND NOT EXISTS (SELECT 1 FROM dossiers_gouvernement g WHERE g.uid = exp.dossier_ref)
),
-- Une cosignature compte dans la première année de mandat de l'élu à partir de l'année
-- du dépôt du texte (en-tête).
cosigned_count AS (
  SELECT c.a_uid,
         (SELECT min(ea.annee) FROM elu_annees ea
          WHERE ea.uid = c.a_uid AND ea.annee >= c.annee_depot) AS annee,
         COUNT(*) AS cnt
  FROM cosignatures c
  GROUP BY 1, 2
),
rapports_portes AS (
  SELECT exp.a_uid,
         exp.dossier_ref,
         exp.date_depot,
         d.procedure_libelle IN (
           'Rapport d''information sans mission',
           'Mission d''information',
           'Commission d''enquête',
           'Pétitions'
         ) AS est_controle
  FROM (
    SELECT unnest(t.rapporteurs_refs) AS a_uid, t.dossier_ref, t.date_depot
    FROM textes t
    WHERE t.rapporteurs_refs IS NOT NULL
      AND (t.type_libelle ILIKE '%rapport%' OR t.type_libelle = 'Avis')
      AND t.denomination NOT ILIKE 'Annexe%'
      AND (
        (t.chambre = 'Sénat' AND t.date_depot >= DATE '2023-10-02')
        OR (t.chambre <> 'Sénat' AND t.date_depot >= DATE '2024-07-18')
      )
  ) exp
  INNER JOIN active_acteurs aa ON aa.uid = exp.a_uid
  INNER JOIN dossiers_legislatifs d ON d.uid = exp.dossier_ref
  WHERE exp.date_depot >= aa.debut_fenetre
),
-- Le dossier compte dans l'année du premier rapport de l'élu sur ce dossier (en-tête).
-- `est_controle` ne dépend que du dossier : une seule valeur par couple.
premiers_rapports AS (
  SELECT rp.a_uid, rp.dossier_ref, rp.est_controle,
         extract(year FROM min(rp.date_depot))::int AS annee
  FROM rapports_portes rp
  GROUP BY 1, 2, 3
),
rapports_count AS (
  SELECT pr.a_uid, pr.annee,
         COUNT(*) FILTER (WHERE NOT pr.est_controle) AS cnt_rapp,
         COUNT(*) FILTER (WHERE pr.est_controle) AS cnt_ctrl
  FROM premiers_rapports pr
  GROUP BY 1, 2
),
-- Chambre actuelle seulement, comme `import_questions.update_counters` : `questions.chambre`
-- vaut 'AN' ou 'SENAT'.
questions_count AS (
  SELECT q.uid_auteur AS uid, extract(year FROM q.date_jo)::int AS annee,
         COUNT(*) FILTER (WHERE q.type IN ('QG', 'QOSD', 'QO')) AS cnt_orales,
         COUNT(*) FILTER (WHERE q.type = 'QE') AS cnt_ecrites
  FROM questions q
  INNER JOIN active_acteurs aa ON aa.uid = q.uid_auteur
  WHERE (q.chambre = 'AN') = (aa.chambre = 'AN')
  GROUP BY 1, 2
),
-- Filtres de `recalc_nb_prises_parole()`, recopiés tels quels, plus l'année de la séance.
-- La règle de chambre actuelle s'écrit ici par la chambre de la vue, la population étant
-- celle des élus en exercice.
prises_parole_count AS (
  SELECT i.acteur_uid AS uid, extract(year FROM s.date_seance)::int AS annee, COUNT(*) AS cnt
  FROM debat_interventions i
  JOIN debat_seances s ON s.uid = i.seance_uid
  JOIN active_acteurs aa ON aa.uid = i.acteur_uid
  WHERE coalesce(i.role_debat, '') <> 'president'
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
    AND NOT EXISTS (
      SELECT 1 FROM debat_interventions p
      WHERE p.seance_uid = i.seance_uid
        AND p.ordre BETWEEN i.ordre - 3 AND i.ordre - 1
        AND p.acteur_uid = i.acteur_uid
        AND p.texte = i.texte
    )
    AND (s.chambre <> 'SEN' OR s.date_seance >= DATE '2023-10-02')
    AND (s.chambre <> 'AN' OR s.date_seance >= DATE '2024-07-18')
    AND s.chambre = CASE aa.chambre WHEN 'AN' THEN 'AN' ELSE 'SEN' END
    -- Pendant une période du mandat seulement, comme `recalc_nb_prises_parole()`
    -- (migration `2026-11-29_prises_parole_periodes_mandat.sql`).
    AND (
      (aa.periodes_mandat_assemblee IS NOT NULL AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(aa.periodes_mandat_assemblee) pm
        WHERE s.date_seance >= (pm->>'debut')::date
          AND (pm->>'fin' IS NULL OR s.date_seance <= (pm->>'fin')::date)))
      OR (aa.periodes_mandat_assemblee IS NULL AND s.date_seance >= aa.date_debut_mandat)
    )
  GROUP BY 1, 2
),
-- Chambre actuelle seulement : `commission_reunions.chambre` vaut 'AN' ou 'SEN'.
presences_count AS (
  SELECT p.acteur_uid AS uid, extract(year FROM r.date_reunion)::int AS annee, COUNT(*) AS cnt
  FROM commission_presences p
  JOIN commission_reunions r ON r.uid = p.reunion_uid
  JOIN active_acteurs aa ON aa.uid = p.acteur_uid
  WHERE p.statut = 'present'
    AND r.chambre = CASE aa.chambre WHEN 'AN' THEN 'AN' ELSE 'SEN' END
  GROUP BY 1, 2
),
brut AS (
  SELECT
    ea.uid,
    ea.annee,
    ea.prenom,
    ea.nom,
    ea.groupe,
    ea.chambre,
    -- Taux de l'année, arrondi comme le taux du mandat (`round(…, 2)` des imports).
    ROUND(
      (ea.participation_par_annee -> ea.annee::text ->> 'votes')::numeric * 100
      / NULLIF((ea.participation_par_annee -> ea.annee::text ->> 'scrutins')::numeric, 0),
      2
    ) AS taux_participation_votes_finaux,
    COALESCE(dc.cnt, 0)::bigint                AS nb_dossiers_inities,
    COALESCE(cc.cnt, 0)::bigint                AS nb_textes_cosignes,
    COALESCE(rc.cnt_rapp, 0)::bigint           AS nb_rapporteur,
    COALESCE(rc.cnt_ctrl, 0)::bigint           AS nb_rapports_controle,
    COALESCE((ea.amendements_par_annee -> ea.annee::text ->> 'auteur')::int, 0) AS nb_amendements_auteur,
    COALESCE((ea.amendements_par_annee -> ea.annee::text ->> 'cosign')::int, 0) AS nb_amendements_cosignataire,
    COALESCE(qc.cnt_orales, 0)::int            AS nb_questions_orales,
    COALESCE(qc.cnt_ecrites, 0)::int           AS nb_questions_ecrites,
    COALESCE(pc.cnt, 0)::int                   AS nb_prises_parole,
    -- NULL veut dire « pas de commission » (D-033), comme dans le cumul.
    CASE WHEN ea.nb_commission_presences IS NULL THEN NULL
         ELSE COALESCE(prc.cnt, 0)::int
    END AS nb_commission_presences,
    ea.date_debut_mandat,
    ea.est_president_chambre,
    ea.est_president_groupe,
    ea.jours_actifs
  FROM elu_annees ea
  LEFT JOIN dossiers_count      dc  ON dc.uid   = ea.uid AND dc.annee  = ea.annee
  LEFT JOIN cosigned_count      cc  ON cc.a_uid = ea.uid AND cc.annee  = ea.annee
  LEFT JOIN rapports_count      rc  ON rc.a_uid = ea.uid AND rc.annee  = ea.annee
  LEFT JOIN questions_count     qc  ON qc.uid   = ea.uid AND qc.annee  = ea.annee
  LEFT JOIN prises_parole_count pc  ON pc.uid   = ea.uid AND pc.annee  = ea.annee
  LEFT JOIN presences_count     prc ON prc.uid  = ea.uid AND prc.annee = ea.annee
),
taux AS (
  SELECT
    b.*,
    b.nb_dossiers_inities::numeric         / NULLIF(b.jours_actifs, 0) AS taux_doss,
    b.nb_textes_cosignes::numeric          / NULLIF(b.jours_actifs, 0) AS taux_cosign,
    b.nb_rapporteur::numeric               / NULLIF(b.jours_actifs, 0) AS taux_rapp,
    b.nb_rapports_controle::numeric        / NULLIF(b.jours_actifs, 0) AS taux_rapp_ctrl,
    b.nb_amendements_auteur::numeric       / NULLIF(b.jours_actifs, 0) AS taux_amend_auteur,
    b.nb_amendements_cosignataire::numeric / NULLIF(b.jours_actifs, 0) AS taux_amend_cosign,
    b.nb_questions_orales::numeric         / NULLIF(b.jours_actifs, 0) AS taux_quest_o,
    b.nb_questions_ecrites::numeric        / NULLIF(b.jours_actifs, 0) AS taux_quest_e,
    b.nb_prises_parole::numeric            / NULLIF(b.jours_actifs, 0) AS taux_prises_parole,
    b.nb_commission_presences::numeric     / NULLIF(b.jours_actifs, 0) AS taux_comm_pres
  FROM brut b
),
-- Sans seuil de jours (en-tête) : seuls les présidents sortent du classement.
eligible AS (
  SELECT * FROM taux
  WHERE NOT est_president_chambre AND NOT est_president_groupe
),
-- Centile du milieu du bloc d'ex-aequo (D-112), fenêtre (chambre, année). Participation
-- et présences en commission sortent de la fenêtre quand elles ne s'appliquent pas,
-- comme dans le cumul.
centiles_part AS (
  SELECT
    e.uid, e.annee,
    FLOOR(((PERCENT_RANK() OVER w + CUME_DIST() OVER w) / 2) * 100 + 0.5)::int AS cp_part,
    RANK() OVER (PARTITION BY e.chambre, e.annee ORDER BY e.taux_participation_votes_finaux DESC)::int AS rang_part
  FROM eligible e
  WHERE e.taux_participation_votes_finaux IS NOT NULL
  WINDOW w AS (PARTITION BY e.chambre, e.annee ORDER BY e.taux_participation_votes_finaux)
),
centiles_comm AS (
  SELECT
    e.uid, e.annee,
    FLOOR(((PERCENT_RANK() OVER w + CUME_DIST() OVER w) / 2) * 100 + 0.5)::int AS cp_comm_pres,
    RANK() OVER (PARTITION BY e.chambre, e.annee ORDER BY e.taux_comm_pres DESC)::int AS rang_comm_pres
  FROM eligible e
  WHERE e.nb_commission_presences IS NOT NULL
  WINDOW w AS (PARTITION BY e.chambre, e.annee ORDER BY e.taux_comm_pres)
),
centiles AS (
  SELECT
    e.uid,
    e.annee,
    cp.cp_part,
    cp.rang_part,
    RANK() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_doss, 0) DESC)::int AS rang_doss,
    RANK() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_cosign, 0) DESC)::int AS rang_cosign,
    RANK() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_rapp, 0) DESC)::int AS rang_rapp,
    RANK() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_rapp_ctrl, 0) DESC)::int AS rang_rapp_ctrl,
    RANK() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_amend_auteur, 0) DESC)::int AS rang_amend_auteur,
    RANK() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_amend_cosign, 0) DESC)::int AS rang_amend_cosign,
    RANK() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_quest_o, 0) DESC)::int AS rang_quest_o,
    RANK() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_quest_e, 0) DESC)::int AS rang_quest_e,
    RANK() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_prises_parole, 0) DESC)::int AS rang_prises_parole,
    FLOOR(((PERCENT_RANK() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_doss, 0)) + CUME_DIST() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_doss, 0))) / 2) * 100 + 0.5)::int AS cp_doss,
    FLOOR(((PERCENT_RANK() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_cosign, 0)) + CUME_DIST() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_cosign, 0))) / 2) * 100 + 0.5)::int AS cp_cosign,
    FLOOR(((PERCENT_RANK() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_rapp, 0)) + CUME_DIST() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_rapp, 0))) / 2) * 100 + 0.5)::int AS cp_rapp,
    FLOOR(((PERCENT_RANK() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_rapp_ctrl, 0)) + CUME_DIST() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_rapp_ctrl, 0))) / 2) * 100 + 0.5)::int AS cp_rapp_ctrl,
    FLOOR(((PERCENT_RANK() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_amend_auteur, 0)) + CUME_DIST() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_amend_auteur, 0))) / 2) * 100 + 0.5)::int AS cp_amend_auteur,
    FLOOR(((PERCENT_RANK() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_amend_cosign, 0)) + CUME_DIST() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_amend_cosign, 0))) / 2) * 100 + 0.5)::int AS cp_amend_cosign,
    FLOOR(((PERCENT_RANK() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_quest_o, 0)) + CUME_DIST() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_quest_o, 0))) / 2) * 100 + 0.5)::int AS cp_quest_o,
    FLOOR(((PERCENT_RANK() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_quest_e, 0)) + CUME_DIST() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_quest_e, 0))) / 2) * 100 + 0.5)::int AS cp_quest_e,
    FLOOR(((PERCENT_RANK() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_prises_parole, 0)) + CUME_DIST() OVER (PARTITION BY e.chambre, e.annee ORDER BY COALESCE(e.taux_prises_parole, 0))) / 2) * 100 + 0.5)::int AS cp_prises_parole,
    cc.cp_comm_pres,
    cc.rang_comm_pres
  FROM eligible e
  LEFT JOIN centiles_part cp ON cp.uid = e.uid AND cp.annee = e.annee
  LEFT JOIN centiles_comm cc ON cc.uid = e.uid AND cc.annee = e.annee
),
scored AS (
  SELECT
    t.uid,
    t.annee,
    t.prenom,
    t.nom,
    t.groupe,
    t.chambre,
    t.taux_participation_votes_finaux,
    t.nb_dossiers_inities,
    t.nb_textes_cosignes,
    t.nb_rapporteur,
    t.nb_rapports_controle,
    t.nb_amendements_auteur,
    t.nb_amendements_cosignataire,
    t.nb_questions_orales,
    t.nb_questions_ecrites,
    t.nb_prises_parole,
    t.nb_commission_presences,
    t.date_debut_mandat,
    t.jours_actifs,
    t.est_president_chambre,
    t.est_president_groupe,
    c.cp_part, c.cp_doss, c.cp_cosign, c.cp_rapp, c.cp_rapp_ctrl, c.cp_amend_auteur,
    c.cp_amend_cosign, c.cp_quest_o, c.cp_quest_e, c.cp_prises_parole, c.cp_comm_pres,
    c.rang_part, c.rang_doss, c.rang_cosign, c.rang_rapp, c.rang_rapp_ctrl, c.rang_amend_auteur,
    c.rang_amend_cosign, c.rang_quest_o, c.rang_quest_e, c.rang_prises_parole, c.rang_comm_pres,
    -- Sous-scores et score : formules et poids du cumul, alignés sur
    -- `src/lib/activite-weights.ts`. Un président n'a pas de ligne dans `centiles` : la
    -- condition est écrite quand même, comme dans le cumul.
    CASE WHEN t.est_president_chambre OR t.est_president_groupe THEN NULL
    ELSE (
      SELECT ROUND((SUM(v * w) / NULLIF(SUM(w), 0))::numeric, 1)
      FROM (VALUES
        (c.cp_doss, 1.25::numeric),
        (c.cp_amend_auteur, 0.75::numeric),
        (c.cp_cosign, 0.3::numeric),
        (c.cp_amend_cosign, 0.2::numeric)
      ) AS pondere(v, w)
      WHERE v IS NOT NULL
    )
    END AS score_legiferer,
    CASE WHEN t.est_president_chambre OR t.est_president_groupe THEN NULL
    ELSE (
      SELECT ROUND((SUM(v * w) / NULLIF(SUM(w), 0))::numeric, 1)
      FROM (VALUES
        (c.cp_part, 1.25::numeric),
        (c.cp_prises_parole, 0.75::numeric)
      ) AS pondere(v, w)
      WHERE v IS NOT NULL
    )
    END AS score_deliberer,
    CASE WHEN t.est_president_chambre OR t.est_president_groupe THEN NULL
    ELSE (
      SELECT ROUND((SUM(v * w) / NULLIF(SUM(w), 0))::numeric, 1)
      FROM (VALUES
        (c.cp_rapp_ctrl, 1.75::numeric),
        (c.cp_quest_o, 0.5::numeric),
        (c.cp_quest_e, 0.25::numeric)
      ) AS pondere(v, w)
      WHERE v IS NOT NULL
    )
    END AS score_controler,
    CASE WHEN t.est_president_chambre OR t.est_president_groupe THEN NULL
    ELSE (
      SELECT ROUND((SUM(v * w) / NULLIF(SUM(w), 0))::numeric, 1)
      FROM (VALUES
        (c.cp_rapp, 1.75::numeric),
        (c.cp_comm_pres, 1.25::numeric)
      ) AS pondere(v, w)
      WHERE v IS NOT NULL
    )
    END AS score_commission,
    CASE WHEN t.est_president_chambre OR t.est_president_groupe THEN NULL
    ELSE (
      SELECT ROUND((SUM(v * w) / NULLIF(SUM(w), 0))::numeric, 1)
      FROM (VALUES
        (c.cp_doss,           1.25::numeric),
        (c.cp_amend_auteur,   0.75::numeric),
        (c.cp_cosign,         0.3::numeric),
        (c.cp_amend_cosign,   0.2::numeric),
        (c.cp_part,           1.25::numeric),
        (c.cp_prises_parole,  0.75::numeric),
        (c.cp_rapp_ctrl,      1.75::numeric),
        (c.cp_quest_o,        0.5::numeric),
        (c.cp_quest_e,        0.25::numeric),
        (c.cp_rapp,           1.75::numeric),
        (c.cp_comm_pres,      1.25::numeric)
      ) AS pondere(v, w)
      WHERE v IS NOT NULL
    )
    END AS score
  FROM taux t
  LEFT JOIN centiles c ON c.uid = t.uid AND c.annee = t.annee
)
SELECT
  s.*,
  CASE WHEN s.score IS NULL THEN NULL
       ELSE RANK() OVER (PARTITION BY s.chambre, s.annee ORDER BY s.score DESC NULLS LAST)::int
  END AS rang_chambre,
  CASE WHEN s.score_legiferer IS NULL THEN NULL
       ELSE RANK() OVER (PARTITION BY s.chambre, s.annee ORDER BY s.score_legiferer DESC NULLS LAST)::int
  END AS rang_legiferer,
  CASE WHEN s.score_deliberer IS NULL THEN NULL
       ELSE RANK() OVER (PARTITION BY s.chambre, s.annee ORDER BY s.score_deliberer DESC NULLS LAST)::int
  END AS rang_deliberer,
  CASE WHEN s.score_controler IS NULL THEN NULL
       ELSE RANK() OVER (PARTITION BY s.chambre, s.annee ORDER BY s.score_controler DESC NULLS LAST)::int
  END AS rang_controler,
  CASE WHEN s.score_commission IS NULL THEN NULL
       ELSE RANK() OVER (PARTITION BY s.chambre, s.annee ORDER BY s.score_commission DESC NULLS LAST)::int
  END AS rang_commission
FROM scored s
ORDER BY s.annee, s.nom, s.prenom, s.uid;

CREATE UNIQUE INDEX activite_elus_annee_mv_uid_annee_idx
  ON public.activite_elus_annee_mv (uid, annee);

CREATE INDEX activite_elus_annee_mv_chambre_annee_score_idx
  ON public.activite_elus_annee_mv (chambre, annee, score DESC NULLS LAST);

COMMIT;

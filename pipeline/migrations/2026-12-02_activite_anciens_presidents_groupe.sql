-- 2026-12-02 : un ancien président de groupe n'est noté que hors de sa présidence, et un
-- parlementaire nommé au Gouvernement n'est plus noté le mois où il garde son siège
-- (LOI-108, D-382)
--
-- POURQUOI. Les deux vues écartent un président de groupe pendant sa fonction seulement.
-- Dès qu'il la quittait, il était noté sur tout son mandat, jours de présidence compris :
-- Marine Le Pen revenait à 22,7, 531e de l'Assemblée, sur 865 jours dont 27 mois de
-- présidence.
--
-- LA RÈGLE. Les jours comptés sont ceux de `activite_jours_comptes`
-- (`2026-12-02_jours_gouvernement.sql` ; le raccord est dit par
-- `2026-12-02_presidences_groupe.sql`). Pour les seuls élus de cette vue :
--   - `jours_actifs` ne compte que les jours comptés ;
--   - chaque compteur écarte les événements datés d'un jour retiré : dépôt (dossiers,
--     rapports, textes cosignés), `date_jo` (questions), séance (prises de parole),
--     réunion (présences) ; participation et amendements viennent des colonnes
--     `*_jours_comptes`, que les imports tirent de la même vue ;
--   - le seuil des 180 jours du cumul s'applique aux jours comptés ; le classement annuel
--     reste sans seuil, et une année entièrement présidée n'a pas de ligne.
-- Un président en fonction reste exclu en bloc, ses chiffres inchangés.
--
-- COLONNES. `ancien_president_groupe` : des jours de mandat (cumul) ou de l'année (annuel)
-- sont retirés pour une présidence ; le site s'en sert pour nommer le motif d'exclusion et
-- le périmètre du score. `jours_ecartes` : des jours sont retirés, quelle qu'en soit la
-- raison ; la fiche cesse alors de lire sur `acteurs` la participation du score, et d'écrire
-- depuis le score ses comptes « sur le mandat ». `ancien_membre_gouvernement` : des jours
-- au Gouvernement de la fenêtre (cumul) ou de l'année (annuel) ne sont pas comptés, que
-- l'élu ait alors gardé son siège ou non ; le site en tire la pastille et sa phrase. Un
-- ministre démissionnaire élu député à l'été 2024 et jamais renommé ne l'est donc pas.
-- `periodes_comptees` : chez les élus que l'une de ces colonnes signale, les périodes sur
-- lesquelles portent les chiffres, `[{debut, fin}]` avec `fin` incluse, NULL quand la
-- période court toujours ; le site les écrit en toutes lettres.
--
-- Le reste des deux vues est recopié de `2026-10-29_activite_motions_hors_cosignature.sql`
-- et de `2026-11-29_activite_par_annee.sql`, dont les en-têtes disent les autres règles.
-- La méthode change : `ACTIVITE_METHODE_MAJ`.
--
-- ORDRE D'APPLICATION : hors du cron nocturne, après `2026-12-02_jours_gouvernement.sql` et
-- les quatre imports qui remplissent `periodes_president_groupe`, `periodes_gouvernement`
-- et les colonnes `*_jours_comptes`, et juste après le `/release` du site qui nomme le
-- nouveau motif : elle change des chiffres publiés.
--
-- CONTRÔLES APRÈS :
--   - SELECT chambre, count(*), count(score), count(*) FILTER (WHERE ancien_president_groupe)
--     FROM activite_elus_mv GROUP BY chambre;
--   - PYTHONPATH=pipeline python3 -P pipeline/refresh_activite_scores.py : aucun écart.

BEGIN;

SET LOCAL statement_timeout = 0;
SET LOCAL lock_timeout = '5s';

DROP MATERIALIZED VIEW public.activite_elus_mv;

-- Les jours au Gouvernement, depuis la borne de la chambre, qui ne sont pas comptés dans
-- l'activité d'un parlementaire en exercice : hors de son siège, ou retirés par
-- `activite_jours_comptes`. Une ligne par élu concerné, lue par les deux vues.
CREATE OR REPLACE VIEW public.activite_jours_gouvernement AS
WITH x AS (
  SELECT
    a.uid,
    CASE WHEN a.est_depute_actuel THEN DATE '2024-07-18' ELSE DATE '2023-10-02' END AS borne,
    a.periodes_mandat_assemblee,
    a.date_debut_mandat,
    a.periodes_gouvernement
  FROM public.acteurs a
  WHERE (a.est_depute_actuel OR a.est_senateur_actuel) AND a.periodes_gouvernement IS NOT NULL
),
y AS (
  SELECT
    x.uid,
    COALESCE(
      (
        SELECT range_agg(daterange(
          GREATEST((p->>'debut')::date, x.borne),
          LEAST(COALESCE((p->>'fin')::date + 1, CURRENT_DATE), CURRENT_DATE),
          '[)'
        ))
        FROM jsonb_array_elements(x.periodes_gouvernement) p
        WHERE COALESCE((p->>'fin')::date, CURRENT_DATE) >= x.borne
          AND (p->>'debut')::date < CURRENT_DATE
      ),
      '{}'::datemultirange
    ) AS gouvernement,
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
    ) AS mandat
  FROM x
)
SELECT y.uid, y.gouvernement - COALESCE(j.jours, y.mandat) AS jours,
       COALESCE(j.jours, y.mandat) AS comptes
FROM y
LEFT JOIN public.activite_jours_comptes j ON j.uid = y.uid
WHERE NOT isempty(y.gouvernement - COALESCE(j.jours, y.mandat));

COMMENT ON VIEW public.activite_jours_gouvernement IS
  'Jours au Gouvernement non comptés dans l''activité d''un parlementaire en exercice, depuis la borne de sa chambre. Lue par les deux vues d''activité.';
GRANT SELECT ON public.activite_jours_gouvernement TO essai_lecture;

CREATE MATERIALIZED VIEW public.activite_elus_mv AS
WITH active_acteurs AS (
  SELECT
    a.uid,
    a.prenom,
    a.nom,
    a.groupe,
    CASE WHEN a.est_depute_actuel THEN 'AN' ELSE 'SN' END AS chambre,
    a.taux_participation_votes_finaux,
    a.nb_amendements_auteur,
    a.nb_amendements_cosignataire,
    a.nb_questions_orales,
    a.nb_questions_ecrites,
    a.nb_prises_parole,
    a.nb_commission_presences,
    a.date_debut_mandat,
    a.periodes_mandat_assemblee,
    -- Élu à qui des jours sont retirés (`activite_jours_comptes`) : ses jours comptés, les
    -- jours retirés (NULL pour tous les autres), la part due à une présidence et ses deux
    -- détails sur les jours comptés.
    j.jours AS jours_comptes,
    j.jours_retires,
    j.presidence,
    g.jours AS jours_gouvernement,
    -- Les jours à écrire en toutes lettres, chez les seuls élus à jours écartés.
    COALESCE(j.jours, g.comptes) AS jours_dits,
    a.participation_jours_comptes,
    a.amendements_jours_comptes,
    -- Début de la fenêtre de l'élu pour les dossiers, textes et rapports : voir
    -- l'en-tête de `2026-10-15_activite_mandat_chambre_actuelle.sql`. `GREATEST` ignore un NULL, donc un élu sans période ni date de début
    -- garde la borne de sa chambre.
    GREATEST(
      CASE WHEN a.est_depute_actuel THEN DATE '2024-07-18' ELSE DATE '2023-10-02' END,
      COALESCE(
        (SELECT min((p->>'debut')::date) FROM jsonb_array_elements(a.periodes_mandat_assemblee) p),
        a.date_debut_mandat
      )
    ) AS debut_fenetre,
    -- Président de l'Assemblée ou du Sénat : reconnu par sa fonction, jamais par son
    -- nom. Le mandat `BUREAU` porte `codeQualite = 'Président'` pour le seul président
    -- de l'Assemblée ; les autres membres du Bureau y siègent sous une qualité
    -- différente. `dateFin IS NULL` retient le titulaire du moment.
    (
      EXISTS (
        SELECT 1 FROM jsonb_array_elements(a.mandats) m
        WHERE m->>'typeOrgane' = 'BUREAU'
          AND m->'infosQualite'->>'codeQualite' = 'Président'
          AND m->>'dateFin' IS NULL
      )
      OR a.periodes_president_senat IS NOT NULL
    ) AS est_president_chambre,
    -- Président d'un groupe politique, à l'Assemblée (`GP`) comme au Sénat
    -- (`GROUPESENAT`) : même lecture que pour la présidence de chambre, par la
    -- fonction et jamais par le nom. Vérifié au 2026-09-15 : 11 présidents à
    -- l'Assemblée, 7 au Sénat, les membres du bureau d'un groupe y siégeant sous une
    -- autre qualité. Un `mandats` NULL rend `false`, pas NULL.
    EXISTS (
      SELECT 1 FROM jsonb_array_elements(a.mandats) m
      WHERE m->>'typeOrgane' IN ('GP', 'GROUPESENAT')
        AND m->'infosQualite'->>'codeQualite' = 'Président'
        AND m->>'dateFin' IS NULL
    ) AS est_president_groupe
  FROM acteurs a
  LEFT JOIN activite_jours_comptes j ON j.uid = a.uid
  LEFT JOIN activite_jours_gouvernement g ON g.uid = a.uid
  WHERE (a.est_depute_actuel = true OR a.est_senateur_actuel = true)
    AND (a.est_ministre_actuel IS NULL OR a.est_ministre_actuel = false)
),
-- Dossiers du Gouvernement : ceux qui portent un projet de loi (`PRJL`) ou une
-- déclaration du Gouvernement (`DECL`), la même règle que D-152 dans
-- `import_dossiers_cloud.py`. Un élu qui les a signés l'a fait comme ministre : ce
-- travail ne se crédite ni en initiative ni en cosignature. Vérifié au 2026-09-15 :
-- aucun de ces dossiers ne porte aussi une proposition de loi (`PION`, `PNRE`).
dossiers_gouvernement AS (
  SELECT dl.uid
  FROM dossiers_legislatifs dl
  WHERE EXISTS (
    SELECT 1 FROM unnest(dl.textes_associes_refs) r
    WHERE r LIKE 'PRJL%' OR r LIKE 'DECL%'
  )
),
-- Un couple (élu, dossier) par acte d'initiative : l'initiateur déclaré du dossier, et
-- les auteurs du texte de dépôt initial. Le UNION dédoublonne le cas courant où les deux
-- désignent la même personne.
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
    -- Haute Cour : l'article 68 impose la signature d'un dixième des membres, et la
    -- source les liste tous comme initiateurs. Seul le premier signataire compte.
    AND dl.procedure_libelle <> 'Responsabilité pénale du président de la république'
    AND NOT EXISTS (SELECT 1 FROM dossiers_gouvernement g WHERE g.uid = dl.uid)
),
dossiers_count AS (
  SELECT i.acteur_uid AS uid, COUNT(DISTINCT i.dossier_uid) AS cnt
  FROM initiateurs i
  INNER JOIN active_acteurs aa ON aa.uid = i.acteur_uid
  WHERE i.date_depot >= aa.debut_fenetre
    AND (aa.jours_retires IS NULL OR NOT aa.jours_retires @> i.date_depot)
  GROUP BY i.acteur_uid
),
-- Ce qu'un élu a initié ne compte pas une seconde fois en cosignature.
initiated_pairs AS (
  SELECT i.acteur_uid, i.dossier_uid
  FROM initiateurs i
  WHERE i.acteur_uid IN (SELECT uid FROM active_acteurs)
),
-- Un texte compte une fois par cosignataire. Le UNION dédoublonne le cas où un élu
-- figurerait à la fois dans les signataires et dans les cosignataires du même texte ;
-- deux versions successives d'un même dossier restent deux cosignatures.
--
-- Les textes d'un dossier du Gouvernement sortent aussi d'ici. Sans ce filtre, les
-- retirer de `initiateurs` les faisait basculer en cosignature, puisque
-- `initiated_pairs` ne les écartait plus : mesuré au 2026-09-15, 18 textes pour
-- Barnier (projets de loi, études d'impact, accords) et 7 pour Attal.
--
-- Les motions de censure (`depot_code` MOTION49-2 et MOTION49-3) sortent aussi : elles
-- ne sont pas un texte que l'on cosigne, mais un acte unique dont la source ne donne
-- que le premier signataire. Elles créditaient jusqu'au 2026-10-29 une cosignature à
-- cet unique auteur (24 motions, 7 députés, Marine Le Pen : 6).
cosigned_count AS (
  SELECT exp.a_uid, COUNT(*) AS cnt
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
  -- Textes de la chambre actuelle seulement, et non bornés sur la date de dépôt : à
  -- l'Assemblée, un député peut rejoindre les cosignataires d'un texte déposé avant son
  -- arrivée. Mesuré le 2026-10-15, une borne sur la date retirait ainsi à 53 élus des
  -- cosignatures faites pendant leur mandat.
  WHERE (aa.chambre = 'SN') = (exp.chambre = 'Sénat')
    AND NOT EXISTS (
    SELECT 1 FROM initiated_pairs ip
    WHERE ip.acteur_uid = exp.a_uid
      AND ip.dossier_uid = exp.dossier_ref
  )
    -- Une cosignature n'est pas datée : la date de dépôt du texte en tient lieu pour un
    -- élu à jours retirés.
    AND (aa.jours_retires IS NULL OR NOT aa.jours_retires @> exp.date_depot::date)
    AND COALESCE(exp.depot_code, '') NOT LIKE 'MOTION%'
    AND NOT EXISTS (SELECT 1 FROM dossiers_gouvernement g WHERE g.uid = exp.dossier_ref)
  GROUP BY exp.a_uid
),
-- Tous les rapports portés par un élu, chacun étiqueté selon la procédure de son
-- dossier. C'est la procédure qui sépare les deux familles, jamais le type du texte :
-- à l'Assemblée, un rapport de commission d'enquête est typé « Rapport » comme un
-- rapport législatif, et 17 rapports d'information le sont aussi.
--
-- Le filtre de type accepte « Avis » en plus de « rapport » : un rapporteur pour avis
-- signe un document de type Avis, et ces 164 charges resteraient invisibles sinon.
rapports_portes AS (
  SELECT exp.a_uid,
         exp.dossier_ref,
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
  -- Borné sur la date et non sur la chambre, au contraire des cosignatures : un rapport
  -- se dépose une fois écrit, donc jamais avant l'arrivée de son rapporteur, et un
  -- organe commun aux deux chambres publie côté Assemblée des rapports de sénateurs.
  -- Mesuré le 2026-10-15, une règle par chambre retirait ainsi des rapports de contrôle
  -- à 7 sénateurs.
  WHERE exp.date_depot >= aa.debut_fenetre
    AND (aa.jours_retires IS NULL OR NOT aa.jours_retires @> exp.date_depot::date)
),
rapporteur_count AS (
  SELECT rp.a_uid, COUNT(DISTINCT rp.dossier_ref) AS cnt
  FROM rapports_portes rp
  WHERE NOT rp.est_controle
  GROUP BY rp.a_uid
),
rapport_controle_count AS (
  SELECT rp.a_uid, COUNT(DISTINCT rp.dossier_ref) AS cnt
  FROM rapports_portes rp
  WHERE rp.est_controle
  GROUP BY rp.a_uid
),
-- Les trois mesures suivantes ne sont recomptées que pour les élus à jours retirés ; les
-- autres élus lisent le compteur d'`acteurs`.
-- Chambre actuelle seulement, comme `import_questions.update_counters` : `questions.chambre`
-- vaut 'AN' ou 'SENAT'.
questions_recomptees AS (
  SELECT q.uid_auteur AS uid,
         COUNT(*) FILTER (WHERE q.type IN ('QG', 'QOSD', 'QO')) AS cnt_orales,
         COUNT(*) FILTER (WHERE q.type = 'QE') AS cnt_ecrites
  FROM questions q
  INNER JOIN active_acteurs aa ON aa.uid = q.uid_auteur
  WHERE (q.chambre = 'AN') = (aa.chambre = 'AN')
    AND aa.jours_retires IS NOT NULL AND NOT aa.jours_retires @> q.date_jo
  GROUP BY 1
),
-- Filtres de `recalc_nb_prises_parole()`, recopiés tels quels, pour les élus à jours retirés.
-- La règle de chambre actuelle s'écrit ici par la chambre de la vue, la population étant
-- celle des élus en exercice.
prises_parole_recomptees AS (
  SELECT i.acteur_uid AS uid, COUNT(*) AS cnt
  FROM debat_interventions i
  JOIN debat_seances s ON s.uid = i.seance_uid
  JOIN active_acteurs aa ON aa.uid = i.acteur_uid
  WHERE aa.jours_retires IS NOT NULL AND NOT aa.jours_retires @> s.date_seance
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
  GROUP BY 1
),
-- Chambre actuelle seulement : `commission_reunions.chambre` vaut 'AN' ou 'SEN'.
presences_recomptees AS (
  SELECT p.acteur_uid AS uid, COUNT(*) AS cnt
  FROM commission_presences p
  JOIN commission_reunions r ON r.uid = p.reunion_uid
  JOIN active_acteurs aa ON aa.uid = p.acteur_uid
  WHERE p.statut = 'present'
    AND aa.jours_retires IS NOT NULL AND NOT aa.jours_retires @> r.date_reunion
    AND r.chambre = CASE aa.chambre WHEN 'AN' THEN 'AN' ELSE 'SEN' END
  GROUP BY 1
),
brut AS (
  SELECT
    aa.uid,
    aa.prenom,
    aa.nom,
    aa.groupe,
    aa.chambre,
    CASE WHEN aa.jours_retires IS NULL THEN aa.taux_participation_votes_finaux
         ELSE (
           SELECT ROUND(SUM((v ->> 'votes')::numeric) * 100 / NULLIF(SUM((v ->> 'scrutins')::numeric), 0), 2)
           FROM jsonb_each(aa.participation_jours_comptes) AS e(k, v)
         )
    END::numeric(5, 2) AS taux_participation_votes_finaux,
    COALESCE(dc.cnt, 0)::bigint            AS nb_dossiers_inities,
    COALESCE(cc.cnt, 0)::bigint            AS nb_textes_cosignes,
    COALESCE(rc.cnt, 0)::bigint            AS nb_rapporteur,
    COALESCE(rcc.cnt, 0)::bigint           AS nb_rapports_controle,
    CASE WHEN aa.jours_retires IS NULL THEN aa.nb_amendements_auteur
         ELSE (SELECT COALESCE(SUM((v ->> 'auteur')::int), 0)::int
               FROM jsonb_each(aa.amendements_jours_comptes) AS e(k, v))
    END AS nb_amendements_auteur,
    CASE WHEN aa.jours_retires IS NULL THEN aa.nb_amendements_cosignataire
         ELSE (SELECT COALESCE(SUM((v ->> 'cosign')::int), 0)::int
               FROM jsonb_each(aa.amendements_jours_comptes) AS e(k, v))
    END AS nb_amendements_cosignataire,
    CASE WHEN aa.jours_retires IS NULL THEN aa.nb_questions_orales
         ELSE COALESCE(qa.cnt_orales, 0)::int
    END AS nb_questions_orales,
    CASE WHEN aa.jours_retires IS NULL THEN aa.nb_questions_ecrites
         ELSE COALESCE(qa.cnt_ecrites, 0)::int
    END AS nb_questions_ecrites,
    CASE WHEN aa.jours_retires IS NULL THEN aa.nb_prises_parole
         ELSE COALESCE(ppa.cnt, 0)::int
    END AS nb_prises_parole,
    -- NULL veut dire « pas de commission » (D-033), jours retirés ou non.
    CASE WHEN aa.jours_retires IS NULL OR aa.nb_commission_presences IS NULL THEN aa.nb_commission_presences
         ELSE COALESCE(pra.cnt, 0)::int
    END AS nb_commission_presences,
    aa.date_debut_mandat,
    COALESCE(NOT isempty(aa.presidence), false) AS ancien_president_groupe,
    aa.jours_retires IS NOT NULL AS jours_ecartes,
    aa.jours_gouvernement IS NOT NULL AS ancien_membre_gouvernement,
    (
      SELECT jsonb_agg(jsonb_build_object(
        'debut', lower(r), 'fin', CASE WHEN upper(r) < CURRENT_DATE THEN upper(r) - 1 END
      ) ORDER BY lower(r))
      FROM unnest(aa.jours_dits) AS r
    ) AS periodes_comptees,
    aa.est_president_chambre,
    aa.est_president_groupe,
    -- Union des périodes, jamais leur somme : deux mandats SENAT qui se recouvrent
    -- décrivent le même siège, pas deux fois plus de jours de mandat. `range_agg`
    -- rend un multirange déjà fusionné, `unnest` en mesure chaque morceau.
    CASE WHEN aa.jours_retires IS NOT NULL THEN
      COALESCE((SELECT SUM(upper(r) - lower(r))::int FROM unnest(aa.jours_comptes) AS r), 0)
    ELSE COALESCE(
      (
        SELECT SUM(upper(r) - lower(r))::int
        FROM unnest((
          SELECT range_agg(daterange(
            GREATEST(
              (p->>'debut')::date,
              CASE aa.chambre WHEN 'AN' THEN DATE '2024-07-18' ELSE DATE '2023-10-02' END
            ),
            LEAST(COALESCE((p->>'fin')::date, CURRENT_DATE), CURRENT_DATE),
            '[)'
          ))
          FROM jsonb_array_elements(aa.periodes_mandat_assemblee) p
          -- Une période close avant la borne de la chambre donnerait un intervalle
          -- dont le début dépasse la fin : Postgres lève (22000) et tout le
          -- refresh échoue. L'import écarte déjà ce cas (député ancien sénateur),
          -- la vue ne doit pas en dépendre.
          WHERE LEAST(COALESCE((p->>'fin')::date, CURRENT_DATE), CURRENT_DATE)
            > CASE aa.chambre WHEN 'AN' THEN DATE '2024-07-18' ELSE DATE '2023-10-02' END
        )) AS r
      ),
      GREATEST(0, (CURRENT_DATE - GREATEST(
        aa.date_debut_mandat,
        CASE aa.chambre WHEN 'AN' THEN DATE '2024-07-18' ELSE DATE '2023-10-02' END
      ))::int)
    )::int
    END AS jours_actifs
  FROM active_acteurs aa
  LEFT JOIN dossiers_count   dc ON dc.uid   = aa.uid
  LEFT JOIN cosigned_count   cc ON cc.a_uid = aa.uid
  LEFT JOIN rapporteur_count rc ON rc.a_uid = aa.uid
  LEFT JOIN rapport_controle_count rcc ON rcc.a_uid = aa.uid
  LEFT JOIN questions_recomptees     qa  ON qa.uid  = aa.uid
  LEFT JOIN prises_parole_recomptees ppa ON ppa.uid = aa.uid
  LEFT JOIN presences_recomptees     pra ON pra.uid = aa.uid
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
-- `eligible` définit la population qui reçoit un score **et** celle qui sert de
-- référence aux centiles : en sortir, c'est sortir des deux à la fois. Un président
-- de groupe en sort comme un président de chambre : resté dans la file, il y
-- occuperait les dernières places sur les métriques que sa fonction remplace, et
-- gonflerait le centile des autres.
eligible AS (
  SELECT * FROM taux
  WHERE jours_actifs >= 180 AND NOT est_president_chambre AND NOT est_president_groupe
),
-- Le centile est celui du milieu du bloc d'ex-aequo, pas de son sommet : voir
-- l'en-tête de `2026-08-31_centile_midrank.sql` (D-112).
--
-- Deux métriques peuvent être « non applicables » plutôt que nulles : la
-- participation aux votes pour le Président du Sénat, la présence en commission
-- pour un élu qui n'y siège pas. Ces élus doivent sortir de la **fenêtre**, pas
-- seulement recevoir un NULL en sortie : dans la fenêtre, ils occupent la
-- dernière place et augmentent le centile de tous les autres.
centiles_part AS (
  SELECT
    e.uid,
    FLOOR(((PERCENT_RANK() OVER (PARTITION BY e.chambre ORDER BY e.taux_participation_votes_finaux) + CUME_DIST() OVER (PARTITION BY e.chambre ORDER BY e.taux_participation_votes_finaux)) / 2) * 100 + 0.5)::int AS cp_part,
    RANK() OVER (PARTITION BY e.chambre ORDER BY e.taux_participation_votes_finaux DESC)::int AS rang_part
  FROM eligible e
  WHERE e.taux_participation_votes_finaux IS NOT NULL
),
centiles_comm AS (
  SELECT
    e.uid,
    FLOOR(((PERCENT_RANK() OVER (PARTITION BY e.chambre ORDER BY e.taux_comm_pres) + CUME_DIST() OVER (PARTITION BY e.chambre ORDER BY e.taux_comm_pres)) / 2) * 100 + 0.5)::int AS cp_comm_pres,
    RANK() OVER (PARTITION BY e.chambre ORDER BY e.taux_comm_pres DESC)::int AS rang_comm_pres
  FROM eligible e
  WHERE e.nb_commission_presences IS NOT NULL
),
centiles AS (
  SELECT
    e.uid,
    cp.cp_part,
    cp.rang_part,
    -- Le rang de chaque mesure, dans l'ordre inverse de son centile : le 1er est le
    -- plus actif, et les ex-aequo partagent leur rang (RANK, D-029).
    RANK() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_doss, 0) DESC)::int AS rang_doss,
    RANK() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_cosign, 0) DESC)::int AS rang_cosign,
    RANK() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_rapp, 0) DESC)::int AS rang_rapp,
    RANK() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_rapp_ctrl, 0) DESC)::int AS rang_rapp_ctrl,
    RANK() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_amend_auteur, 0) DESC)::int AS rang_amend_auteur,
    RANK() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_amend_cosign, 0) DESC)::int AS rang_amend_cosign,
    RANK() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_quest_o, 0) DESC)::int AS rang_quest_o,
    RANK() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_quest_e, 0) DESC)::int AS rang_quest_e,
    RANK() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_prises_parole, 0) DESC)::int AS rang_prises_parole,
    FLOOR(((PERCENT_RANK() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_doss, 0)) + CUME_DIST() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_doss, 0))) / 2)         * 100 + 0.5)::int AS cp_doss,
    FLOOR(((PERCENT_RANK() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_cosign, 0)) + CUME_DIST() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_cosign, 0))) / 2)       * 100 + 0.5)::int AS cp_cosign,
    FLOOR(((PERCENT_RANK() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_rapp, 0)) + CUME_DIST() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_rapp, 0))) / 2)         * 100 + 0.5)::int AS cp_rapp,
    FLOOR(((PERCENT_RANK() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_rapp_ctrl, 0)) + CUME_DIST() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_rapp_ctrl, 0))) / 2)         * 100 + 0.5)::int AS cp_rapp_ctrl,
    FLOOR(((PERCENT_RANK() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_amend_auteur, 0)) + CUME_DIST() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_amend_auteur, 0))) / 2) * 100 + 0.5)::int AS cp_amend_auteur,
    FLOOR(((PERCENT_RANK() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_amend_cosign, 0)) + CUME_DIST() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_amend_cosign, 0))) / 2) * 100 + 0.5)::int AS cp_amend_cosign,
    FLOOR(((PERCENT_RANK() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_quest_o, 0)) + CUME_DIST() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_quest_o, 0))) / 2)      * 100 + 0.5)::int AS cp_quest_o,
    FLOOR(((PERCENT_RANK() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_quest_e, 0)) + CUME_DIST() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_quest_e, 0))) / 2)      * 100 + 0.5)::int AS cp_quest_e,
    FLOOR(((PERCENT_RANK() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_prises_parole, 0)) + CUME_DIST() OVER (PARTITION BY e.chambre ORDER BY COALESCE(e.taux_prises_parole, 0))) / 2) * 100 + 0.5)::int AS cp_prises_parole,
    cc.cp_comm_pres,
    cc.rang_comm_pres
  FROM eligible e
  LEFT JOIN centiles_part cp ON cp.uid = e.uid
  LEFT JOIN centiles_comm cc ON cc.uid = e.uid
),
scored AS (
  SELECT
    t.uid,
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
    t.ancien_president_groupe,
    t.jours_ecartes,
    t.ancien_membre_gouvernement,
    t.periodes_comptees,
    c.cp_part,
    c.cp_doss,
    c.cp_cosign,
    c.cp_rapp,
    c.cp_rapp_ctrl,
    c.cp_amend_auteur,
    c.cp_amend_cosign,
    c.cp_quest_o,
    c.cp_quest_e,
    c.cp_prises_parole,
    c.cp_comm_pres,
    c.rang_part,
    c.rang_doss,
    c.rang_cosign,
    c.rang_rapp,
    c.rang_rapp_ctrl,
    c.rang_amend_auteur,
    c.rang_amend_cosign,
    c.rang_quest_o,
    c.rang_quest_e,
    c.rang_prises_parole,
    c.rang_comm_pres,
    -- Sous-score de chaque fonction : la formule du score global, restreinte aux
    -- mesures de la fonction, avec les mêmes poids.
    CASE WHEN t.jours_actifs < 180 OR t.est_president_chambre OR t.est_president_groupe THEN NULL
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
    CASE WHEN t.jours_actifs < 180 OR t.est_president_chambre OR t.est_president_groupe THEN NULL
    ELSE (
      SELECT ROUND((SUM(v * w) / NULLIF(SUM(w), 0))::numeric, 1)
      FROM (VALUES
        (c.cp_part, 1.25::numeric),
        (c.cp_prises_parole, 0.75::numeric)
      ) AS pondere(v, w)
      WHERE v IS NOT NULL
    )
    END AS score_deliberer,
    CASE WHEN t.jours_actifs < 180 OR t.est_president_chambre OR t.est_president_groupe THEN NULL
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
    CASE WHEN t.jours_actifs < 180 OR t.est_president_chambre OR t.est_president_groupe THEN NULL
    ELSE (
      SELECT ROUND((SUM(v * w) / NULLIF(SUM(w), 0))::numeric, 1)
      FROM (VALUES
        (c.cp_rapp, 1.75::numeric),
        (c.cp_comm_pres, 1.25::numeric)
      ) AS pondere(v, w)
      WHERE v IS NOT NULL
    )
    END AS score_commission,
    -- Le LEFT JOIN sur `centiles` rendrait déjà NULL partout pour un président, donc
    -- un score NULL par somme de poids vide. La condition est écrite quand même :
    -- l'absence de score est une règle, pas un effet de bord de la jointure.
    CASE WHEN t.jours_actifs < 180 OR t.est_president_chambre OR t.est_president_groupe THEN NULL
    ELSE (
      SELECT ROUND((SUM(v * w) / NULLIF(SUM(w), 0))::numeric, 1)
      -- Poids strictement alignés sur `src/lib/activite-weights.ts` : si l'un change,
      -- l'autre change dans le même geste. Total de 10 points, réparti selon
      -- l'investissement que demande chaque acte : Légiférer 2,5 (25 %), Délibérer 2,0
      -- (20 %), Contrôler 2,5 (25 %), Examiner les textes 3,0 (30 %).
      FROM (VALUES
        -- Légiférer
        (c.cp_doss,           1.25::numeric),
        (c.cp_amend_auteur,   0.75::numeric),
        (c.cp_cosign,         0.3::numeric),
        (c.cp_amend_cosign,   0.2::numeric),
        -- Délibérer
        (c.cp_part,           1.25::numeric),
        (c.cp_prises_parole,  0.75::numeric),
        -- Contrôler
        (c.cp_rapp_ctrl,      1.75::numeric),
        (c.cp_quest_o,        0.5::numeric),
        (c.cp_quest_e,        0.25::numeric),
        -- Examiner les textes
        (c.cp_rapp,           1.75::numeric),
        (c.cp_comm_pres,      1.25::numeric)
      ) AS pondere(v, w)
      WHERE v IS NOT NULL
    )
    END AS score
  FROM taux t
  LEFT JOIN centiles c ON c.uid = t.uid
)
SELECT
  s.uid,
  s.prenom,
  s.nom,
  s.groupe,
  s.chambre,
  s.taux_participation_votes_finaux,
  s.nb_dossiers_inities,
  s.nb_textes_cosignes,
  s.nb_rapporteur,
  s.nb_rapports_controle,
  s.nb_amendements_auteur,
  s.nb_amendements_cosignataire,
  s.nb_questions_orales,
  s.nb_questions_ecrites,
  s.nb_prises_parole,
  s.nb_commission_presences,
  s.cp_part,
  s.cp_doss,
  s.cp_cosign,
  s.cp_rapp,
  s.cp_rapp_ctrl,
  s.cp_amend_auteur,
  s.cp_amend_cosign,
  s.cp_quest_o,
  s.cp_quest_e,
  s.cp_prises_parole,
  s.cp_comm_pres,
  s.rang_part,
  s.rang_doss,
  s.rang_cosign,
  s.rang_rapp,
  s.rang_rapp_ctrl,
  s.rang_amend_auteur,
  s.rang_amend_cosign,
  s.rang_quest_o,
  s.rang_quest_e,
  s.rang_prises_parole,
  s.rang_comm_pres,
  s.score_legiferer,
  s.score_deliberer,
  s.score_controler,
  s.score_commission,
  s.score,
  s.date_debut_mandat,
  s.jours_actifs,
  s.est_president_chambre,
  s.est_president_groupe,
  CASE WHEN s.score IS NULL THEN NULL
       -- RANK et non DENSE_RANK (D-029) : les ex-aequo partagent leur rang mais
       -- consomment les numéros suivants, pour que « #N / total » se lise avec le
       -- même dénominateur des deux côtés de la barre oblique.
       ELSE RANK() OVER (PARTITION BY s.chambre ORDER BY s.score DESC NULLS LAST)::int
  END AS rang_chambre,
  CASE WHEN s.score_legiferer IS NULL THEN NULL
       ELSE RANK() OVER (PARTITION BY s.chambre ORDER BY s.score_legiferer DESC NULLS LAST)::int
  END AS rang_legiferer,
  CASE WHEN s.score_deliberer IS NULL THEN NULL
       ELSE RANK() OVER (PARTITION BY s.chambre ORDER BY s.score_deliberer DESC NULLS LAST)::int
  END AS rang_deliberer,
  CASE WHEN s.score_controler IS NULL THEN NULL
       ELSE RANK() OVER (PARTITION BY s.chambre ORDER BY s.score_controler DESC NULLS LAST)::int
  END AS rang_controler,
  CASE WHEN s.score_commission IS NULL THEN NULL
       ELSE RANK() OVER (PARTITION BY s.chambre ORDER BY s.score_commission DESC NULLS LAST)::int
  END AS rang_commission,
  s.ancien_president_groupe,
  s.jours_ecartes,
  s.ancien_membre_gouvernement,
  s.periodes_comptees
FROM scored s
ORDER BY s.nom, s.prenom;

CREATE UNIQUE INDEX activite_elus_mv_uid_idx ON public.activite_elus_mv (uid);

CREATE INDEX activite_elus_mv_chambre_score_idx
  ON public.activite_elus_mv (chambre, score DESC NULLS LAST);

GRANT SELECT ON public.activite_elus_mv TO essai_lecture;

DROP MATERIALIZED VIEW public.activite_elus_annee_mv;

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
    -- Élu à jours retirés (`activite_jours_comptes`) : ses détails sur les jours comptés
    -- remplacent les détails complets.
    CASE WHEN j.uid IS NULL THEN a.amendements_par_annee ELSE a.amendements_jours_comptes END AS amendements_par_annee,
    CASE WHEN j.uid IS NULL THEN a.participation_par_annee ELSE a.participation_jours_comptes END AS participation_par_annee,
    j.jours AS jours_comptes,
    j.jours_retires,
    j.presidence,
    g.jours AS jours_gouvernement,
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
  LEFT JOIN activite_jours_comptes j ON j.uid = a.uid
  LEFT JOIN activite_jours_gouvernement g ON g.uid = a.uid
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
        FROM unnest(COALESCE(aa.jours_comptes, m.periodes) * datemultirange(daterange(make_date(y, 1, 1), make_date(y + 1, 1, 1), '[)'))) AS r
      ), 0) AS jours_actifs,
      -- Vrais seulement si l'année a perdu des jours de mandat : à une présidence pour le
      -- premier, pour quelque raison que ce soit pour le second.
      COALESCE(NOT isempty(aa.presidence * datemultirange(daterange(make_date(y, 1, 1), make_date(y + 1, 1, 1), '[)'))), false) AS ancien_president_groupe,
      COALESCE(NOT isempty(m.periodes * aa.jours_retires * datemultirange(daterange(make_date(y, 1, 1), make_date(y + 1, 1, 1), '[)'))), false) AS jours_ecartes,
      COALESCE(NOT isempty(aa.jours_gouvernement * datemultirange(daterange(make_date(y, 1, 1), make_date(y + 1, 1, 1), '[)'))), false) AS ancien_membre_gouvernement,
      -- Les périodes comptées de l'année, quand elle a des jours écartés.
      CASE WHEN NOT isempty((COALESCE(m.periodes * aa.jours_retires, '{}'::datemultirange) + COALESCE(aa.jours_gouvernement, '{}'::datemultirange))
                            * datemultirange(daterange(make_date(y, 1, 1), make_date(y + 1, 1, 1), '[)')))
      THEN (
        SELECT jsonb_agg(jsonb_build_object(
          'debut', lower(r), 'fin', CASE WHEN upper(r) < CURRENT_DATE THEN upper(r) - 1 END
        ) ORDER BY lower(r))
        FROM unnest(COALESCE(aa.jours_comptes, m.periodes) * datemultirange(daterange(make_date(y, 1, 1), make_date(y + 1, 1, 1), '[)'))) AS r
      ) END AS periodes_comptees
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
    AND (aa.jours_retires IS NULL OR NOT aa.jours_retires @> i.date_depot)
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
    AND (aa.jours_retires IS NULL OR NOT aa.jours_retires @> exp.date_depot::date)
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
    AND (aa.jours_retires IS NULL OR NOT aa.jours_retires @> exp.date_depot::date)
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
    AND (aa.jours_retires IS NULL OR NOT aa.jours_retires @> q.date_jo)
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
  WHERE (aa.jours_retires IS NULL OR NOT aa.jours_retires @> s.date_seance)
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
    AND (aa.jours_retires IS NULL OR NOT aa.jours_retires @> r.date_reunion)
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
    ea.ancien_president_groupe,
    ea.jours_ecartes,
    ea.ancien_membre_gouvernement,
    ea.periodes_comptees,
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
    t.ancien_president_groupe,
    t.jours_ecartes,
    t.ancien_membre_gouvernement,
    t.periodes_comptees,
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

GRANT SELECT ON public.activite_elus_annee_mv TO essai_lecture;

COMMIT;

-- 2026-11-29 : une prise de parole d'un élu en exercice ne compte que pendant son mandat
--
-- POURQUOI. `recalc_nb_prises_parole()` bornait les interventions à la fenêtre de la
-- chambre (Sénat depuis le 2023-10-02, Assemblée depuis le 2024-07-18), pas aux périodes
-- de mandat de l'élu. Un sénateur redevenu sénateur après un passage au Gouvernement
-- gardait donc ses interventions de ministre dans l'hémicycle quand le compte rendu ne
-- note pas sa qualité (le filtre `ministre%` ne les voit alors pas). Mesuré le
-- 2026-11-29 : sept sénateurs, tous anciens ministres, dont Bruno Retailleau (169
-- comptées, 78 pendant son mandat), François Rebsamen (57, 3), Laurence Garnier (31, 17),
-- Sophie Primas (93, 86), Agnès Canayer (162, 156), Thani Mohamed Soilihi (112, 109) et
-- Nathalie Delattre (127, 125). Aucun député.
--
-- LA RÈGLE. Pour un élu en exercice, la séance doit tomber dans une de ses périodes de
-- `acteurs.periodes_mandat_assemblee` (chambre actuelle, hors périodes ministérielles),
-- bornes comprises, comme la participation aux votes (`in_period` de
-- `import_scrutins_cloud.py`) ; sans période, à partir de `date_debut_mandat`. Un élu qui
-- ne siège plus garde les deux chambres sans borne, comme avant. Même règle dans
-- `activite_elus_annee_mv` (migration `2026-11-29_activite_par_annee.sql`), pour que la
-- somme des années reste égale au cumul.
--
-- Change le score : `ACTIVITE_METHODE_MAJ` vaut déjà 2026-11-29 (classement annuel).
--
-- À appliquer puis `select public.recalc_nb_prises_parole();`, puis rafraîchir
-- `activite_elus_mv`. Le reste de la fonction est recopié de
-- `2026-11-05_prises_parole_paragraphe_unique.sql`.
CREATE OR REPLACE FUNCTION public.recalc_nb_prises_parole()
 RETURNS void
 LANGUAGE plpgsql
 SET statement_timeout TO '60s'
AS $function$
BEGIN
  UPDATE acteurs SET nb_prises_parole = 0 WHERE nb_prises_parole > 0;

  UPDATE acteurs a SET nb_prises_parole = sub.cnt
  FROM (
    SELECT i.acteur_uid, count(*) AS cnt
    FROM debat_interventions i
    JOIN debat_seances s ON s.uid = i.seance_uid
    JOIN acteurs e ON e.uid = i.acteur_uid
    WHERE i.acteur_uid IS NOT NULL
      AND coalesce(i.role_debat, '') <> 'president'
      AND coalesce(i.orateur_qualite, '') NOT IN ('président de séance', 'didascalie')
      -- Intervention faite comme membre du Gouvernement : voir l'en-tête de la
      -- migration du 2026-09-15. Les motifs sont ancrés au début, « rapporteur » ou
      -- « président de la commission » ne commençant par aucun d'eux. `secrétaire d`
      -- seul est une qualité tronquée à l'apostrophe dans les comptes rendus du Sénat
      -- en base (« secrétaire d'État », Olivier Dussopt en 2019).
      AND NOT (
        coalesce(i.orateur_qualite, '') ILIKE 'ministre%'
        OR coalesce(i.orateur_qualite, '') ILIKE 'premier ministre%'
        OR coalesce(i.orateur_qualite, '') ILIKE 'première ministre%'
        OR coalesce(i.orateur_qualite, '') ILIKE 'garde des sceaux%'
        OR coalesce(i.orateur_qualite, '') ILIKE 'secrétaire d%tat%'
        OR coalesce(i.orateur_qualite, '') = 'secrétaire d'
      )
      AND i.nb_mots > 20
      -- Un paragraphe rattaché à plusieurs textes ne compte qu'une fois (D-338).
      AND NOT EXISTS (
        SELECT 1 FROM debat_interventions p
        WHERE p.seance_uid = i.seance_uid
          AND p.ordre BETWEEN i.ordre - 3 AND i.ordre - 1
          AND p.acteur_uid = i.acteur_uid
          AND p.texte = i.texte
      )
      -- Fenêtre du mandat en cours, chambre par chambre : dernière élection sénatoriale
      -- pour le Sénat, ouverture de la 17ᵉ législature pour l'Assemblée.
      AND (s.chambre <> 'SEN' OR s.date_seance >= DATE '2023-10-02')
      AND (s.chambre <> 'AN' OR s.date_seance >= DATE '2024-07-18')
      -- Élu en exercice : les seules interventions de sa chambre actuelle.
      AND NOT (s.chambre = 'SEN' AND coalesce(e.est_depute_actuel, false))
      AND NOT (s.chambre = 'AN' AND coalesce(e.est_senateur_actuel, false))
      -- Élu en exercice : les seules interventions faites pendant une période de son
      -- mandat (en-tête).
      AND (
        NOT (coalesce(e.est_depute_actuel, false) OR coalesce(e.est_senateur_actuel, false))
        OR (e.periodes_mandat_assemblee IS NOT NULL AND EXISTS (
              SELECT 1 FROM jsonb_array_elements(e.periodes_mandat_assemblee) pm
              WHERE s.date_seance >= (pm->>'debut')::date
                AND (pm->>'fin' IS NULL OR s.date_seance <= (pm->>'fin')::date)))
        OR (e.periodes_mandat_assemblee IS NULL AND s.date_seance >= e.date_debut_mandat)
      )
    GROUP BY i.acteur_uid
  ) sub
  WHERE a.uid = sub.acteur_uid;
END;
$function$;

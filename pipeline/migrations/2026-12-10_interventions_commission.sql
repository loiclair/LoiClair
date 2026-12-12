-- 2026-12-10 : interventions des élus en commission (LOI-124)
--
-- POURQUOI. Le site comptait la présence en commission (`commission_presences`, D-141),
-- pas la parole : `nb_prises_parole` ne vient que de la séance publique. Aucune chambre
-- ne publie ses comptes rendus de commission en open data groupé ; on lit donc une page
-- HTML par compte rendu (Assemblée : une par réunion ; Sénat : une par semaine et par
-- organe), dans `pipeline/import_interventions_commission.py`.
--
-- PÉRIMÈTRE. Les organes dont la présence est comptée (D-141), sauf ceux qui ne publient
-- presque jamais de compte rendu : groupes d'amitié, groupes d'études et CMP, exclus dans
-- les deux chambres. Le filtre vit dans le script, pas ici.
--
-- CE QU'EST UNE INTERVENTION. Un paragraphe de compte rendu qui commence par le nom d'un
-- orateur, rattaché à un élu, de plus de 20 mots, hors présidence de la réunion : la règle
-- de `recalc_nb_prises_parole()` en séance. Les rapporteurs comptent tels quels.
-- Un compte par mandat, mêmes bornes que ce compteur : chambre actuelle, périodes de
-- mandat, Sénat depuis le 2023-10-02, Assemblée depuis le 2024-07-18 (D-035).
--
-- FORME. `commission_comptes_rendus` : un document lu, son empreinte (une page relue
--   inchangée n'écrit rien) et la version de l'analyse qui l'a lu (un parseur corrigé
--   fait relire les pages). `commission_interventions` : un paragraphe d'orateur par
--   ligne, sans le texte, que rien ne lit ; le seuil de mots et la règle de présidence
--   s'appliquent dans la fonction, et peuvent donc changer sans tout relire.
--   Une page sans orateur est normale quand elle renvoie au portail vidéo (`renvoi_video`),
--   examine des amendements en tableau (article 88) ou résume la réunion : au 2026-12-10,
--   24 des 94 pages de l'Assemblée d'un échantillon par type d'organe, dont 20 renvoient à la vidéo.
--   `empreinte` (début du sha256 du texte du paragraphe) sert au seul dédoublonnage :
--   une réunion conjointe est publiée dans le compte rendu de chaque organe, avec les
--   mêmes paragraphes, et ne doit compter qu'une fois (même logique que D-338).
--
-- SCORE. Hors score dans ce ticket : la colonne est affichée sur la fiche élu, et
-- `activite_elus_mv` ne la lit pas. `ACTIVITE_METHODE_MAJ` ne bouge pas.
--
-- ACCÈS. RLS activée sans policy, comme `commission_presences` ; `GRANT SELECT` au compte
-- de l'app d'essai, écrit pour ne pas dépendre de ses droits par défaut.
--
-- À appliquer, puis lancer le script (qui appelle `recalc_nb_interventions_commission()`).
-- CONTRÔLES APRÈS :
--   \d commission_comptes_rendus
--   \d commission_interventions
--   SELECT public.recalc_nb_interventions_commission();

BEGIN;

-- `ALTER TABLE acteurs` demande un verrou exclusif, qui attend la fin de toute requête en
-- cours sur la table, et fait attendre derrière lui toutes les lectures du site. Le
-- 2026-12-10, un essai de cette migration a ainsi bloqué les fiches élus deux minutes,
-- derrière une requête de 4 minutes d'une autre session. Mieux vaut échouer et relancer.
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.commission_comptes_rendus (
  uid              text PRIMARY KEY,   -- 'AN:CRCANR5L17S2026PO59051N067' | 'SEN:20250217/lois'
  chambre          text NOT NULL CHECK (chambre IN ('AN', 'SEN')),
  organe_ref       text,               -- PO… (AN) | comcod ou delegacod (Sénat)
  url              text NOT NULL,
  date_debut       date NOT NULL,      -- AN : jour de la réunion ; Sénat : lundi de la semaine
  empreinte        text,               -- sha256 de la page ; NULL tant que ses paragraphes ne sont pas tous écrits
  version_analyse  smallint NOT NULL,  -- VERSION_ANALYSE du script qui l'a lue
  nb_orateurs      integer NOT NULL,   -- paragraphes d'orateur trouvés, avant tout filtre
  renvoi_video     boolean NOT NULL,   -- un point au moins n'a pas de compte rendu écrit, renvoyé au portail vidéo
  lu_le            timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.commission_comptes_rendus IS
  'Compte rendu de commission lu par pipeline/import_interventions_commission.py (une réunion AN, une semaine d''un organe au Sénat).';
COMMENT ON COLUMN public.commission_comptes_rendus.renvoi_video IS
  'La page renvoie au moins un point au portail vidéo, sans compte rendu écrit : une page sans orateur est alors attendue.';
COMMENT ON COLUMN public.commission_comptes_rendus.lu_le IS
  'Dernière lecture qui a changé la ligne (une relecture inchangée ne l''écrit pas).';

CREATE INDEX IF NOT EXISTS idx_commission_comptes_rendus_chambre_date
  ON public.commission_comptes_rendus (chambre, date_debut DESC);

CREATE TABLE IF NOT EXISTS public.commission_interventions (
  compte_rendu_uid  text NOT NULL REFERENCES public.commission_comptes_rendus(uid) ON DELETE CASCADE,
  ordre             integer NOT NULL,  -- rang du paragraphe d'orateur dans la page, à partir de 1
  date_reunion      date NOT NULL,     -- Sénat : lue dans l'intertitre du jour, à défaut le lundi
  organe_ref        text,
  acteur_uid        text REFERENCES public.acteurs(uid) ON DELETE SET NULL,  -- NULL : non rattaché
  orateur           text NOT NULL,     -- libellé brut, tel qu'imprimé
  est_presidence    boolean NOT NULL,
  nb_mots           integer NOT NULL,
  empreinte         text NOT NULL,
  PRIMARY KEY (compte_rendu_uid, ordre)
);

COMMENT ON TABLE public.commission_interventions IS
  'Paragraphe d''orateur d''un compte rendu de commission, sans son texte. Compté par recalc_nb_interventions_commission().';

CREATE INDEX IF NOT EXISTS idx_commission_interventions_acteur
  ON public.commission_interventions (acteur_uid, date_reunion);

ALTER TABLE public.commission_comptes_rendus ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commission_interventions ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.commission_comptes_rendus TO essai_lecture;
GRANT SELECT ON public.commission_interventions TO essai_lecture;

ALTER TABLE public.acteurs
  ADD COLUMN IF NOT EXISTS nb_interventions_commission integer NOT NULL DEFAULT 0;

-- Calquée sur `recalc_nb_prises_parole()` (migration 2026-11-29_prises_parole_periodes_mandat.sql)
-- pour le filtre et les bornes de mandat. Deux différences : une seule requête qui
-- n'écrit que les compteurs qui changent (la remise à zéro préalable réécrivait chaque
-- nuit toutes les lignes comptées, et déclenchait `acteurs_search_trigger` sur chacune),
-- et un paragraphe compté une fois par (élu, jour, empreinte), pour les réunions
-- conjointes publiées par chaque organe.
CREATE OR REPLACE FUNCTION public.recalc_nb_interventions_commission()
 RETURNS integer
 LANGUAGE plpgsql
 SET statement_timeout TO '60s'
AS $function$
DECLARE
  n integer;
BEGIN
  WITH comptes AS (
    SELECT i.acteur_uid, count(DISTINCT (i.date_reunion, i.empreinte)) AS cnt
    FROM commission_interventions i
    JOIN commission_comptes_rendus d ON d.uid = i.compte_rendu_uid
    JOIN acteurs e ON e.uid = i.acteur_uid
    WHERE i.acteur_uid IS NOT NULL
      AND NOT i.est_presidence
      AND i.nb_mots > 20
      -- Fenêtre du mandat en cours, chambre par chambre.
      AND (d.chambre <> 'SEN' OR i.date_reunion >= DATE '2023-10-02')
      AND (d.chambre <> 'AN' OR i.date_reunion >= DATE '2024-07-18')
      -- Élu en exercice : les seules interventions de sa chambre actuelle.
      AND NOT (d.chambre = 'SEN' AND coalesce(e.est_depute_actuel, false))
      AND NOT (d.chambre = 'AN' AND coalesce(e.est_senateur_actuel, false))
      -- Élu en exercice : les seules interventions faites pendant une période de son mandat.
      AND (
        NOT (coalesce(e.est_depute_actuel, false) OR coalesce(e.est_senateur_actuel, false))
        OR (e.periodes_mandat_assemblee IS NOT NULL AND EXISTS (
              SELECT 1 FROM jsonb_array_elements(e.periodes_mandat_assemblee) pm
              WHERE i.date_reunion >= (pm->>'debut')::date
                AND (pm->>'fin' IS NULL OR i.date_reunion <= (pm->>'fin')::date)))
        OR (e.periodes_mandat_assemblee IS NULL AND i.date_reunion >= e.date_debut_mandat)
      )
    GROUP BY i.acteur_uid
  )
  UPDATE acteurs a SET nb_interventions_commission = coalesce(c.cnt, 0)
  FROM acteurs x LEFT JOIN comptes c ON c.acteur_uid = x.uid
  WHERE x.uid = a.uid
    AND a.nb_interventions_commission IS DISTINCT FROM coalesce(c.cnt, 0);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$function$;

COMMIT;

-- 2026-12-01 : `bilans_annuels`, le bilan figé de l'année de chaque parlementaire (LOI-96)
--
-- POURQUOI. « Mon année 2026 au Parlement » est une suite de cartes partageables : un élu
-- la poste sur ses réseaux, ses images circulent des semaines. Les chiffres qu'elle montre
-- ne doivent donc plus bouger une fois publiés, alors que `activite_elus_annee_mv` se
-- recalcule chaque nuit (un amendement de plus, un élu qui arrive, et tous les rangs
-- glissent). Le bilan est une photographie, prise à une date et écrite sur chaque carte
-- (« Données au 15 décembre 2026 »).
--
-- UN MOTIF NOUVEAU. Aucune autre table n'est figée à une date : celle-ci n'est écrite que
-- par `pipeline/figer_bilan_annuel.py --annee N`, lancé à la main, jamais par le cron.
-- Une année déjà figée n'est réécrite qu'avec `--forcer`, et seules les lignes qui
-- changent sont écrites.
--
-- FORME. Une ligne par (élu, année). `donnees` garde les données brutes de l'année, sans
-- mise en forme : la ligne de `activite_elus_annee_mv`, rang, ex æquo et effectif de
-- chaque mesure et de chaque fonction, thèmes, textes de l'année, champs du portrait.
-- Les cartes se construisent au rendu (`src/lib/bilan-annuel.ts`) : un libellé corrigé ou
-- une carte retouchée ne demande pas de refiger. La forme exacte est décrite dans
-- l'en-tête du script.
--
-- ACCÈS. RLS activée sans policy, comme les autres tables lues par le serveur seul. Le
-- compte `essai_lecture` de l'app d'essai lit toutes les tables (`BYPASSRLS`, droits par
-- défaut) ; le `GRANT` est écrit quand même pour ne pas dépendre de ce défaut.
--
-- CONTRÔLES APRÈS :
--   \d bilans_annuels
--   SET ROLE essai_lecture; SELECT count(*) FROM bilans_annuels; RESET ROLE;

BEGIN;

CREATE TABLE IF NOT EXISTS public.bilans_annuels (
  uid      text     NOT NULL,
  annee    smallint NOT NULL,
  chambre  text     NOT NULL CHECK (chambre IN ('AN', 'SN')),
  donnees  jsonb    NOT NULL,
  fige_le  date     NOT NULL,
  PRIMARY KEY (uid, annee)
);

COMMENT ON TABLE public.bilans_annuels IS
  'Bilan annuel figé d''un parlementaire (« Mon année N au Parlement »), écrit à la main par pipeline/figer_bilan_annuel.py, lu par src/lib/bilan-annuel.ts.';
COMMENT ON COLUMN public.bilans_annuels.donnees IS
  'Données brutes de l''année au jour du gel (forme : en-tête de figer_bilan_annuel.py).';
COMMENT ON COLUMN public.bilans_annuels.fige_le IS
  'Jour du gel, écrit sur chaque carte (« Données au … »).';

ALTER TABLE public.bilans_annuels ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.bilans_annuels TO essai_lecture;

COMMIT;

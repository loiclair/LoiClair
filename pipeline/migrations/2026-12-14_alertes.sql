-- 2026-12-14 : tables des alertes de l'app iOS (LOI-138, D-396)
--
-- POURQUOI. L'app iOS permet de suivre un dossier ou un élu et d'être prévenu, une fois par
-- nuit, quand il bouge. Le tri se fait sur le serveur, contre un jeton APNs sans identité
-- (D-396) : ni compte, ni email, ni IP, ni heure plus précise que le jour. D'où le type
-- `date` (et non `timestamptz`) sur toutes les colonnes de temps.
--
-- TROIS TABLES.
--   * `alertes_appareils` : un jeton APNs, sa langue, son jour d'inscription et le dernier
--     jour où l'app a renvoyé son état (au moins chaque semaine où elle est ouverte). Écrit par
--     `PUT /api/alertes/appareil`, effacé par `DELETE` (bouton « Tout effacer »), par un PUT
--     sans suivi, par l'envoi quand APNs dit le jeton mort, et par la passe de nuit après six
--     mois sans nouvelles de l'app.
--   * `alertes_suivis` : ce que suit chaque jeton, avec les catégories d'alerte choisies au
--     moment du suivi. Effacé avec son appareil (cascade).
--   * `alertes_evenements_vus` : l'instantané des événements déjà vus par le moteur de
--     détection (`src/lib/alertes/detection.ts`). Les tables de base n'ont pas de date
--     d'import et les dumps publient en retard : une clé absente de cette table est une
--     nouveauté, quelle que soit la date de l'événement. Données publiques, sans lien avec
--     les appareils.
--
-- ACCÈS. RLS activée sans policy, comme les autres tables lues par le serveur seul. Le
-- compte `essai_lecture` de l'app d'essai reçoit SELECT sur toute table par défaut : on le
-- lui retire sur les deux tables qui portent des jetons, comme pour `newsletter_subscribers`.
-- L'instantané des événements reste lisible (données publiques).
--
-- CONTRÔLES APRÈS :
--   \d alertes_appareils
--   \d alertes_suivis
--   \d alertes_evenements_vus
--   SET ROLE essai_lecture; SELECT count(*) FROM alertes_suivis; RESET ROLE;  -- refusé

BEGIN;

CREATE TABLE IF NOT EXISTS public.alertes_appareils (
  jeton      text NOT NULL PRIMARY KEY CHECK (jeton ~ '^[0-9a-f]{64,200}$'),  -- longueur variable selon Apple
  langue     text NOT NULL CHECK (langue IN ('fr', 'en')),
  inscrit_le date NOT NULL DEFAULT current_date,
  vu_le      date NOT NULL DEFAULT current_date,
  -- Vrai pour un build lancé depuis Xcode, dont le jeton ne vaut que pour le bac à sable
  -- d'APNs ; faux pour TestFlight et l'App Store. Envoyé vers le mauvais serveur, un jeton
  -- répond `BadDeviceToken` et serait purgé à tort.
  bac_a_sable boolean NOT NULL DEFAULT false
);

COMMENT ON TABLE public.alertes_appareils IS
  'Appareils iOS abonnés aux alertes (D-396) : jeton APNs sans identité, langue, jours seulement. Écrit par /api/alertes/appareil.';

CREATE TABLE IF NOT EXISTS public.alertes_suivis (
  jeton      text   NOT NULL REFERENCES public.alertes_appareils (jeton) ON DELETE CASCADE,
  sujet_type text   NOT NULL CHECK (sujet_type IN ('dossier', 'elu')),
  sujet_uid  text   NOT NULL,
  categories text[] NOT NULL,
  PRIMARY KEY (jeton, sujet_type, sujet_uid)
);

-- La jointure nouveautés × suivis part du sujet, jamais du jeton.
CREATE INDEX IF NOT EXISTS alertes_suivis_sujet_idx
  ON public.alertes_suivis (sujet_type, sujet_uid);

COMMENT ON TABLE public.alertes_suivis IS
  'Ce que suit chaque appareil, avec les catégories d''alerte choisies au suivi. Remplacé en entier à chaque PUT de l''app.';

CREATE TABLE IF NOT EXISTS public.alertes_evenements_vus (
  cle            text NOT NULL PRIMARY KEY,
  categorie      text NOT NULL,
  sujet_type     text NOT NULL CHECK (sujet_type IN ('dossier', 'elu')),
  sujet_uid      text NOT NULL,
  libelle        text,
  date_evenement date,
  vu_le          date NOT NULL DEFAULT current_date
);

CREATE INDEX IF NOT EXISTS alertes_evenements_vus_jour_idx
  ON public.alertes_evenements_vus (vu_le);

COMMENT ON TABLE public.alertes_evenements_vus IS
  'Instantané des événements déjà vus par src/lib/alertes/detection.ts : une clé absente est une nouveauté. Données publiques.';

ALTER TABLE public.alertes_appareils      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alertes_suivis         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alertes_evenements_vus ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.alertes_appareils FROM essai_lecture;
REVOKE ALL ON public.alertes_suivis    FROM essai_lecture;
GRANT SELECT ON public.alertes_evenements_vus TO essai_lecture;

COMMIT;

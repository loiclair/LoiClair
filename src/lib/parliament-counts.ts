// Compteurs réels des parlementaires en exercice (lus depuis acteurs).
// Server-only : importe le client Postgres. Pour les constantes légales utilisables
// côté client, voir `parliament-constants.ts`.

import { sql } from "@/lib/db";
import { LEGAL_AN, LEGAL_SN, type ParliamentCounts } from "@/lib/parliament-constants";

export { LEGAL_AN, LEGAL_SN, LEGAL_TOTAL, type ParliamentCounts } from "@/lib/parliament-constants";

/**
 * Renvoie les comptes réels (depuis acteurs) et logge un warning serveur
 * si on est sous le nombre légal.
 *
 * Une panne de lecture lève (D-136) et remonte jusqu'à Next, qui ne met rien en cache :
 * une régénération sur minuterie garde la page précédente, une page marquée par
 * `/api/revalidate` rend 500 jusqu'au retour de la base (voir l'en-tête de cette route).
 * Remplacée ici par l'effectif légal, la panne figeait 577 et 348 sur la page jusqu'à
 * la régénération suivante. Appelée par `/Activite`, `/processus-legislatif` et cinq
 * pages `/Facts`.
 */
export async function getParliamentCounts(): Promise<ParliamentCounts> {
  const [[{ n: an }], [{ n: sn }]] = await Promise.all([
    sql<{ n: number }[]>`select count(*) as n from acteurs where est_depute_actuel = true`,
    sql<{ n: number }[]>`select count(*) as n from acteurs where est_senateur_actuel = true`,
  ]);

  if (an < LEGAL_AN || sn < LEGAL_SN) {
    console.warn(
      `[parliament-counts] Effectifs sous le nombre légal : AN=${an}/${LEGAL_AN}, SN=${sn}/${LEGAL_SN}. ` +
      `Vérifier l'import de la table acteurs (un parlementaire en exercice manque).`,
    );
  }

  return { an, sn, total: an + sn };
}

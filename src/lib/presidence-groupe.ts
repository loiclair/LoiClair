// Présidence de groupe passée d'un parlementaire, pour la pastille « ex-président »
// (LOI-108). Fonctions pures sur `acteurs.periodes_president_groupe` (AMO30), appelées
// par la fiche élu, l'index de recherche de /les-elus et /Activite.

import { LEGISLATURE_17_START } from '@/lib/facts-shared';

/** Une ligne de `acteurs.periodes_president_groupe` : dates au jour, `fin` incluse,
 *  null tant que la présidence est en cours ; `groupe` est l'uid de l'organe. */
export type PeriodePresidence = { debut: string; fin: string | null; groupe: string };

export type PresidenceClose = PeriodePresidence & { fin: string };

/** Une présidence close nommée pour l'affichage : sigle et nom complet du groupe. */
export type AnciennePresidence = { court: string; long: string; fin: string };

/** Début de la fenêtre de chaque chambre, celui des vues d'activité. */
const BORNE: Record<'AN' | 'SN', string> = { AN: LEGISLATURE_17_START, SN: '2023-10-02' };

/**
 * La dernière présidence close d'un élu qui touche la fenêtre de sa chambre actuelle,
 * ou l'année demandée. `null` s'il n'en a pas, ou s'il préside un groupe aujourd'hui :
 * sa pastille est alors celle de la présidence en cours.
 */
export function presidencePassee(
  periodes: PeriodePresidence[] | null | undefined,
  chambre: 'AN' | 'SN',
  annee?: number,
): PresidenceClose | null {
  if (!periodes || periodes.some((p) => p.fin === null)) return null;
  const debutAnnee = annee === undefined ? '' : `${annee}-01-01`;
  const depuis = debutAnnee > BORNE[chambre] ? debutAnnee : BORNE[chambre];
  const jusqua = annee === undefined ? '9999-12-31' : `${annee}-12-31`;
  const retenues = (periodes as PresidenceClose[]).filter((p) => p.fin >= depuis && p.debut <= jusqua);
  return retenues.reduce<PresidenceClose | null>((a, p) => (!a || p.fin > a.fin ? p : a), null);
}

/** La chambre d'un parlementaire en exercice, `null` pour un ministre ou un ancien élu,
 *  qui n'ont ni score ni pastille. */
export function chambreEnExercice(a: {
  est_depute_actuel?: boolean | null;
  est_senateur_actuel?: boolean | null;
  est_ministre_actuel?: boolean | null;
}): 'AN' | 'SN' | null {
  if (a.est_ministre_actuel) return null;
  if (a.est_depute_actuel) return 'AN';
  if (a.est_senateur_actuel) return 'SN';
  return null;
}

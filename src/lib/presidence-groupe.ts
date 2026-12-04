// Fonction quittée qui retire des jours à l'activité d'un parlementaire : présidence de
// groupe (pastille « ex-président », LOI-108) ou Gouvernement (pastille « Ex-membre du
// Gouvernement »). Fonctions pures sur `acteurs.periodes_president_groupe` et
// `acteurs.periodes_gouvernement` (AMO30), appelées par la fiche élu, l'index de
// recherche de /les-elus, /Activite et la route de la comparaison.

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

/** Une ligne de `acteurs.periodes_gouvernement` : dates au jour, `fin` incluse. */
export type PeriodeGouvernement = { debut: string; fin: string | null };

/**
 * La dernière sortie du Gouvernement parmi les périodes qui touchent la fenêtre de la
 * chambre, ou l'année demandée ; `null` sans aucune. Ne dit pas si des jours ont été
 * écartés : c'est la colonne `ancien_membre_gouvernement` des vues, à lire avant.
 */
export function gouvernementPasse(
  periodes: PeriodeGouvernement[] | null | undefined,
  chambre: 'AN' | 'SN',
  annee?: number,
): { fin: string } | null {
  const debutAnnee = annee === undefined ? '' : `${annee}-01-01`;
  const depuis = debutAnnee > BORNE[chambre] ? debutAnnee : BORNE[chambre];
  const jusqua = annee === undefined ? '9999-12-31' : `${annee}-12-31`;
  const fin = (periodes ?? []).reduce(
    (max, p) => (p.fin !== null && p.fin >= depuis && p.debut <= jusqua && p.fin > max ? p.fin : max),
    '',
  );
  return fin ? { fin } : null;
}

/**
 * La fonction à nommer là où une seule pastille tient (liste des élus, classement) :
 * celle quittée en dernier. `null` quand aucune des deux n'est donnée.
 */
export function derniereFonctionQuittee<P extends { fin: string }>(
  presidence: P | null,
  gouvernement: { fin: string } | null,
): { type: 'presidence'; periode: P } | { type: 'gouvernement'; periode: { fin: string } } | null {
  if (gouvernement && (!presidence || gouvernement.fin > presidence.fin)) {
    return { type: 'gouvernement', periode: gouvernement };
  }
  return presidence ? { type: 'presidence', periode: presidence } : null;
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

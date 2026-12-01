// src/lib/prochaine-etape.ts
//
// Ce qui suit un vote qui a modifié le texte, pour la phrase « et après » du parcours
// d'un dossier en navette (LOI-105). Appelé par `DossierBody` (fiche d'un texte,
// `resume-ia/page.tsx`) ; la phrase est rendue par `Timeline` sous la carte du vote.
// `estAdoptionModifiee` sert aussi au badge de la page d'un vote et de son image de
// partage (`scrutin-affichage.ts`, `vote-page.ts`).

/** Libellé d'un acte de décision qui dit que la chambre a adopté le texte en le
 *  modifiant (« modifié », « modifiée », « adoptée avec modifications »), et non
 *  « sans modification ». Même lecture que `lire_decision` du pipeline
 *  (`import_dossiers_cloud.py`), qui en tire le statut du dossier. */
export function estAdoptionModifiee(statutConclusion: string | null | undefined): boolean {
  const l = (statutConclusion ?? '').toLowerCase();
  return l.includes('modifi') && !l.includes('sans modification');
}

/** `cmp` : les deux chambres doivent réunir une commission mixte paritaire.
 *  `retourAN` / `retourSN` : le texte repart en deuxième lecture dans l'autre chambre. */
export type ProchaineEtape = 'cmp' | 'retourAN' | 'retourSN';

/** Statuts d'un dossier dont la navette continue (`STATUT_MAP`, `lib/statut.ts`). */
const STATUTS_EN_NAVETTE = new Set(["Adopté par le Sénat", "Adopté par l'Assemblée nationale"]);

/**
 * Étape qui suit le dernier vote d'un dossier en navette, quand ce vote a modifié le
 * texte ; null sinon, ou quand la suite ne se déduit pas sans risque.
 *
 * - `statutFinal` : `dossiers_legislatifs.statut_final`.
 * - `derniere` : la décision de chambre la plus récente (étape `AN1`, `SN2`…) et si elle
 *   a modifié le texte.
 * - `etapesAvecDecision` : les étapes du parcours qui portent une décision.
 * - `procedureAcceleree` : un acte `AN1-PROCACC` ou `SN1-PROCACC` existe.
 *
 * Règle (art. 45 de la Constitution) : en procédure accélérée, une CMP peut être réunie
 * après une seule lecture dans chaque chambre ; sinon après deux. Avant cela, le texte
 * modifié repart dans l'autre chambre. Une nouvelle lecture ou une lecture définitive
 * (après l'échec d'une CMP) rend null : la suite y dépend de ce que le Gouvernement
 * demande, et une phrase fausse vaudrait moins que pas de phrase.
 */
export function prochaineEtapeNavette(
  statutFinal: string | null,
  derniere: { etape: string; modifie: boolean } | null,
  etapesAvecDecision: ReadonlySet<string>,
  procedureAcceleree: boolean,
): ProchaineEtape | null {
  if (!statutFinal || !STATUTS_EN_NAVETTE.has(statutFinal)) return null;
  if (!derniere?.modifie) return null;
  // Une CMP déjà réunie : la suite est une nouvelle lecture, hors de cette règle.
  if (etapesAvecDecision.has('CMP')) return null;

  const { etape } = derniere;
  const autre = etape.startsWith('AN') ? 'SN' : 'AN';
  const retour: ProchaineEtape = autre === 'AN' ? 'retourAN' : 'retourSN';
  if (etape === 'AN1' || etape === 'SN1') {
    // Le texte n'a pu être « modifié » qu'en deuxième chambre : sans décision de l'autre
    // chambre en première lecture, la suite (première lecture chez elle) n'est pas l'une
    // de ces trois phrases.
    if (!etapesAvecDecision.has(`${autre}1`)) return null;
    return procedureAcceleree ? 'cmp' : retour;
  }
  if (etape === 'AN2' || etape === 'SN2') {
    // Deux lectures dans chaque chambre : la CMP devient possible.
    return etapesAvecDecision.has(`${autre}2`) ? 'cmp' : retour;
  }
  return null;
}

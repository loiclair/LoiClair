// Source unique des poids du score d'activité (v7 : au Sénat, les interventions en
// commission prennent sur la présence). Doit rester strictement aligné avec la dernière
// migration qui reconstruit `activite_elus_mv` (`2026-12-11_activite_interventions_senat.sql` ;
// poids fixés par `2026-09-15_activite_poids_vote_commission.sql`, puis par celle-ci pour
// le Sénat) : si un poids change ici, il doit changer dans la SQL et inversement.
//
// Deux chambres, deux compositions d'« Examiner les textes » (LOI-124) :
//   - Assemblée : rapports 1,75 + présence 1,25. Les interventions en commission
//     s'affichent en chiffre brut, hors score : un quart à un tiers des comptes rendus de
//     plusieurs commissions n'existent qu'en vidéo, et un député y serait classé bas faute
//     d'écrit.
//   - Sénat : rapports 1,75 + présence 0,5 + interventions 0,75, la couverture écrite y
//     étant homogène. Le total reste 3,0.
// `ACTIVITE_WEIGHTS` et `ACTIVITE_FUNCTIONS` décrivent l'Assemblée, référence des « plus
// actifs » d'un dossier (`elus-actifs.ts`) et du départage des distinctions du bilan
// annuel, que ce changement ne touche pas ; tout ce qui affiche le score d'un élu ou
// d'une chambre, mesures du bilan comprises, passe par `poidsMesure` et `mesuresDeFonction`.

export type MetricKey =
  | 'cpPart'
  | 'cpDoss'
  | 'cpCosign'
  | 'cpRapp'
  | 'cpRappCtrl'
  | 'cpAmendAuteur'
  | 'cpAmendCosign'
  | 'cpQuestO'
  | 'cpQuestE'
  | 'cpPrisesParole'
  | 'cpCommPres'
  | 'cpInterv';

export type Chambre = 'AN' | 'SN';

export const ACTIVITE_WEIGHTS: Record<MetricKey, number> = {
  cpPart: 1.25,
  cpDoss: 1.25,
  cpCosign: 0.3,
  cpRapp: 1.75,
  cpRappCtrl: 1.75,
  cpAmendAuteur: 0.75,
  cpAmendCosign: 0.2,
  cpQuestO: 0.5,
  cpQuestE: 0.25,
  cpPrisesParole: 0.75,
  cpCommPres: 1.25,
  // Poids des interventions là où elles comptent (au Sénat) ; hors score à l'Assemblée,
  // où `poidsMesure` rend null.
  cpInterv: 0.75,
};

/** Les poids qui diffèrent au Sénat de ceux de l'Assemblée (`ACTIVITE_WEIGHTS`). */
const POIDS_SENAT: Partial<Record<MetricKey, number>> = { cpCommPres: 0.5, cpInterv: 0.75 };

/**
 * Le poids d'une mesure dans le score de la chambre, ou null quand elle n'y entre pas
 * (les interventions en commission à l'Assemblée). Appelé par la carte Activité de la
 * fiche élu, `/Activite`, la comparaison d'élus et le MCP.
 */
export function poidsMesure(m: MetricKey, chambre: Chambre): number | null {
  if (chambre === 'SN') return POIDS_SENAT[m] ?? ACTIVITE_WEIGHTS[m];
  return m === 'cpInterv' ? null : ACTIVITE_WEIGHTS[m];
}

// Date de la dernière modification de la méthode, affichée par la section
// Méthodologie de /Activite. Elle se change dans le même geste qu'un poids
// ci-dessus ou que la migration jumelle : une date figée pendant que le calcul
// bouge est un mensonge sur la page dont le sujet est la fiabilité. Elle ne se
// dérive pas du journal des corrections, qui recense des erreurs de données et
// non des changements de méthode : les deux ensembles ne coïncident pas.
export const ACTIVITE_METHODE_MAJ = '2026-12-11';

export type FonctionKey = 'legiferer' | 'deliberer' | 'controler' | 'commission';

// total = somme des poids dans la fonction. Les 4 totaux somment à 10 pts,
// donc total × 10 = pourcentage de contribution au score final 0-100.
//
// Les quatre missions du mandat ne pèsent pas autant : chaque mesure porte le poids de
// l'investissement qu'elle demande, et le total d'une fonction n'est que leur somme.
// Trois conséquences voulues, à ne pas « corriger » :
//   - Délibérer vaut 20 % et Examiner les textes 30 %. Un vote se délègue (un tiers des
//     suffrages d'un scrutin solennel à l'Assemblée), la présence en commission coûte des
//     heures chaque semaine et ne se délègue pas. Les deux se rejoignent à 1,25 plutôt que
//     de s'inverser, le vote gardant une importance symbolique que son coût seul ne dit
//     pas.
//   - « dossier initié » ne vaut que 12,5 % du score.
//   - les deux lignes de rapport en valent 35 % à elles deux. C'est le prix de la
//     séparation : pour qu'un élu qui n'a qu'un type de rapport garde le poids qu'il
//     avait quand une seule ligne les mélangeait, chaque ligne doit valoir à peu près
//     autant que cette ligne unique. Être nommé rapporteur ne dépend pas que de l'élu,
//     mais le score mesure l'importance de l'acte et ce qu'il demande, pas ce que l'élu
//     contrôle : le biais se dit dans les limites de la méthodologie, il ne se pondère
//     pas.
export const ACTIVITE_FUNCTIONS: Record<FonctionKey, { total: number; percent: number; metrics: MetricKey[] }> = {
  legiferer:  { total: 2.5, percent: 25, metrics: ['cpDoss', 'cpAmendAuteur', 'cpCosign', 'cpAmendCosign'] },
  deliberer:  { total: 2.0, percent: 20, metrics: ['cpPart', 'cpPrisesParole'] },
  controler:  { total: 2.5, percent: 25, metrics: ['cpRappCtrl', 'cpQuestO', 'cpQuestE'] },
  commission: { total: 3.0, percent: 30, metrics: ['cpRapp', 'cpCommPres'] },
};

/**
 * Le poids d'une mesure pour les tableaux de `/Activite`, qui couvrent les deux
 * chambres : une seule entrée sans chambre (`chambre: null`) quand elles s'accordent,
 * sinon une par chambre où la mesure compte, que l'appelant nomme. Appelé par
 * `ActiviteFonctionsEncart` et `MesuresRecap`.
 */
export function poidsParChambre(m: MetricKey): { chambre: Chambre | null; poids: number }[] {
  const an = poidsMesure(m, 'AN');
  const sn = poidsMesure(m, 'SN');
  if (an !== null && an === sn) return [{ chambre: null, poids: an }];
  return [
    ...(an !== null ? [{ chambre: 'AN' as const, poids: an }] : []),
    ...(sn !== null ? [{ chambre: 'SN' as const, poids: sn }] : []),
  ];
}

/**
 * Les mesures qui entrent dans le score d'une fonction pour une chambre : celles
 * d'`ACTIVITE_FUNCTIONS`, plus les interventions en commission au Sénat. Le total et le
 * pourcentage de la fonction ne changent pas d'une chambre à l'autre.
 */
export function mesuresDeFonction(f: FonctionKey, chambre: Chambre): MetricKey[] {
  const base = ACTIVITE_FUNCTIONS[f].metrics;
  return chambre === 'SN' && f === 'commission' ? [...base, 'cpInterv'] : base;
}

/**
 * Le suffixe de colonne de chaque mesure dans `activite_elus_mv` : `cp_<suffixe>` pour
 * le centile, `rang_<suffixe>` pour le rang. C'est la seule correspondance entre les noms
 * de la vue et `MetricKey` : la fiche élu, `/Activite` et le MCP passent tous par
 * `mesuresDeLigne`, pour qu'une mesure ajoutée ne puisse pas manquer à l'un d'eux. Le
 * bilan annuel (`bilan-annuel.ts`) range aussi ses mesures figées sous ces suffixes.
 */
export const SUFFIXE_COLONNE: Record<MetricKey, string> = {
  cpPart: 'part',
  cpDoss: 'doss',
  cpCosign: 'cosign',
  cpRapp: 'rapp',
  cpRappCtrl: 'rapp_ctrl',
  cpAmendAuteur: 'amend_auteur',
  cpAmendCosign: 'amend_cosign',
  cpQuestO: 'quest_o',
  cpQuestE: 'quest_e',
  cpPrisesParole: 'prises_parole',
  cpCommPres: 'comm_pres',
  cpInterv: 'interv',
};

/**
 * Lit sur une ligne de `activite_elus_mv` les douze centiles (`cp_*`) ou les douze rangs
 * (`rang_*`), `cp_interv` et `rang_interv` étant NULL à l'Assemblée. Une colonne absente
 * rend null : la vue se lit en `select('*')` pour qu'un code déployé avant sa migration ne
 * casse pas, et la mesure s'affiche alors sans valeur.
 */
export function mesuresDeLigne(ligne: object, prefixe: 'cp' | 'rang'): Record<MetricKey, number | null> {
  const l = ligne as Record<string, number | null | undefined>;
  return Object.fromEntries(
    (Object.keys(SUFFIXE_COLONNE) as MetricKey[]).map((m) => [m, l[`${prefixe}_${SUFFIXE_COLONNE[m]}`] ?? null]),
  ) as Record<MetricKey, number | null>;
}

/**
 * Lit sur une ligne de `activite_elus_mv` le sous-score (`score_<fonction>`) ou le rang
 * (`rang_<fonction>`) des quatre fonctions. La vue les calcule elle-même, dans la
 * convention `RANK()` de `rang_chambre` (D-029) ; null hors classement, ou pour une
 * colonne absente comme dans `mesuresDeLigne`.
 */
export function fonctionsDeLigne(ligne: object, prefixe: 'score' | 'rang'): Record<FonctionKey, number | null> {
  const l = ligne as Record<string, number | null | undefined>;
  return Object.fromEntries(
    (Object.keys(ACTIVITE_FUNCTIONS) as FonctionKey[]).map((f) => [f, l[`${prefixe}_${f}`] ?? null]),
  ) as Record<FonctionKey, number | null>;
}

/**
 * Poids affiché à côté d'une composante (« × 0,3 » en français, « × 0.3 » en
 * anglais) : au plus deux décimales, sans zéro final. Affichage seul : ne touche
 * ni aux poids ni à `ACTIVITE_METHODE_MAJ`. Appelé par `ActiviteTable` et
 * `ActiviteFonctionsEncart`.
 */
export function formatPoids(w: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(w);
}

/** Score d'activité affiché, toujours à une décimale (« 90,2 », « 90.2 »).
 *  Appelé par `ActiviteTable` et `ActiviteSearch`. */
export function formatScore(score: number, locale: string): string {
  return new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(score);
}

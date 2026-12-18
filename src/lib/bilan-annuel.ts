// Bilan annuel d'un parlementaire, « Mon année N au Parlement » (LOI-96).
//
// Les données brutes sont figées dans `bilans_annuels` par `pipeline/figer_bilan_annuel.py`
// (forme de `donnees` : en-tête du script). Ce module les lit (`getBilan`) et en tire la
// suite de cartes (`cartesDuBilan`), par des fonctions pures, sans libellé : les
// composants (`components/bilan/BilanCarte.tsx`) et la route d'images
// (`api/og/bilan`) traduisent au rendu. Lu par la page du bilan, sa route d'images, la
// fiche élu (encart d'entrée) et `/Activite/[annee]` (lien « Son année »).
//
// Règles de la maquette v5 approuvée (`mockups/bilan-annuel/bilan-annuel-handoff.md`) :
//   - paliers 1, 5, 10, 25 et 50 %, sur la part honnête (rang + ex æquo − 1) / n : un
//     élu ex æquo ne se dit « dans les X % » que si tout son bloc y tient ;
//   - un compte à zéro ne s'affiche jamais, et aucune phrase n'est négative ;
//   - chaque chiffre n'apparaît qu'une fois dans la suite.

import type { PeriodeComptee } from '@/lib/periodes-comptees'
import { sql, auPlusUneLigne } from '@/lib/db'
import {
  ACTIVITE_FUNCTIONS,
  ACTIVITE_WEIGHTS,
  SUFFIXE_COLONNE,
  mesuresDeFonction,
  type Chambre,
  type FonctionKey,
  type MetricKey,
} from '@/lib/activite-weights'

// ─── Données figées ────────────────────────────────────────────────────────────

/** Une mesure, une fonction ou le classement, au jour du gel. `rang` suit `RANK()`
 *  (D-029), `ex_aequo` est la taille de son bloc, `n` le nombre d'élus classés. */
export type RangFige = { rang: number | null; ex_aequo: number | null; n: number }

export type BilanDonnees = {
  version: 1
  elu: {
    uid: string
    civ: string | null
    prenom: string
    nom: string
    num_departement: string | null
    departement: string | null
    url_profil_officiel: string | null
    groupe: { uid: string; libelle: string | null; libelle_abrege: string | null } | null
  }
  /** La ligne d'`activite_elus_annee_mv` au jour du gel ; seuls ces six champs sont lus.
   *  `chambre` choisit les mesures de chaque fonction (au Sénat, les interventions en
   *  commission comptent ; LOI-124).
   *  `ancien_president_groupe` et `ancien_membre_gouvernement` : des jours de l'année sont
   *  écartés pour une présidence de groupe ou un Gouvernement quittés depuis ; absents d'un
   *  gel antérieur à la migration des vues du 2026-12-02. */
  activite: {
    chambre?: Chambre
    date_debut_mandat?: string | null
    jours_actifs?: number | null
    ancien_president_groupe?: boolean
    ancien_membre_gouvernement?: boolean
    periodes_comptees?: PeriodeComptee[] | null
  }
  /** Indexé par suffixe de colonne (`SUFFIXE_COLONNE`), pas par `MetricKey`. */
  mesures: Record<string, RangFige & { valeur: number | null }>
  fonctions: Record<FonctionKey, RangFige & { score: number | null }>
  classement: RangFige & { score: number | null }
  /** Thèmes bruts de `themes_elus_mv`, à traduire par `libelleTheme`. */
  themes: string[]
  /** Les 3 textes de l'année où l'élu a été le plus actif. `reunions`, `rapporteur` et
   *  `auteur` manquent dans un gel antérieur au 2026-12-01 : lus avec un repli. */
  textes: {
    uid: string
    titre: string
    titre_en: string | null
    interventions: number
    amendements: number
    reunions?: number
    rapporteur?: boolean
    auteur?: boolean
  }[]
}

export type Bilan = {
  uid: string
  annee: number
  chambre: 'AN' | 'SN'
  /** Jour du gel, `YYYY-MM-DD`, écrit en pied de chaque carte. */
  figeLe: string
  donnees: BilanDonnees
}

/** Le bilan figé d'un élu pour une année, ou `null`. Lève sur panne (D-136). */
export async function getBilan(uid: string, annee: number): Promise<Bilan | null> {
  const ligne = await auPlusUneLigne(
    sql<{ uid: string; annee: number; chambre: 'AN' | 'SN'; fige_le: string; donnees: BilanDonnees }[]>`
      select uid, annee, chambre, fige_le, donnees
      from bilans_annuels
      where uid = ${uid} and annee = ${annee}`,
    'bilans_annuels',
  )
  if (!ligne) return null
  return { uid: ligne.uid, annee: ligne.annee, chambre: ligne.chambre, figeLe: ligne.fige_le, donnees: ligne.donnees }
}

/** Le bilan le plus récent d'un élu, ou `null`. Lu par la fiche élu pour son encart. */
export async function getDernierBilan(uid: string): Promise<Bilan | null> {
  const [ligne] = await sql<{ uid: string; annee: number; chambre: 'AN' | 'SN'; fige_le: string; donnees: BilanDonnees }[]>`
    select uid, annee, chambre, fige_le, donnees
    from bilans_annuels
    where uid = ${uid}
    order by annee desc
    limit 1`
  if (!ligne) return null
  return { uid: ligne.uid, annee: ligne.annee, chambre: ligne.chambre, figeLe: ligne.fige_le, donnees: ligne.donnees }
}

/** Dit si une année a été figée, pour proposer le lien « Son année » d'un classement. */
export async function anneeFigee(annee: number): Promise<boolean> {
  const [ligne] = await sql<{ existe: boolean }[]>`
    select exists(select 1 from bilans_annuels where annee = ${annee}) as existe`
  return ligne?.existe ?? false
}

/** Jour du gel d'une année (`YYYY-MM-DD`), ou `null` si elle n'est pas figée. Lu par
 *  `/Activite/[annee]`, qui le dit sous le classement : celui du jour peut s'écarter du
 *  palier des cartes figées (Henno, 3ᵉ en direct et « top 5 % » au gel du 12 décembre 2026). */
export async function dateGelAnnee(annee: number): Promise<string | null> {
  const [ligne] = await sql<{ fige_le: string | null }[]>`
    select to_char(max(fige_le), 'YYYY-MM-DD') as fige_le from bilans_annuels where annee = ${annee}`
  return ligne?.fige_le ?? null
}

// ─── Paliers ───────────────────────────────────────────────────────────────────

export const PALIERS = [1, 5, 10, 25, 50] as const
export type Palier = (typeof PALIERS)[number]

/** Part honnête : la place du dernier élu du bloc d'ex æquo, rapportée à l'effectif. */
export function partHonnete(r: RangFige | undefined): number | null {
  if (!r || r.rang == null || !r.ex_aequo || !r.n) return null
  return (r.rang + r.ex_aequo - 1) / r.n
}

/** Le plus petit palier qui contient la part honnête, ou `null` au-delà de 50 %. */
export function palierDe(r: RangFige | undefined): Palier | null {
  const part = partHonnete(r)
  if (part == null) return null
  return PALIERS.find((p) => part <= p / 100) ?? null
}

// ─── Cartes ────────────────────────────────────────────────────────────────────

/** Une mesure à afficher : sa clé, son chiffre (un taux pour `cpPart`) et son palier. */
export type MesureAffichee = { mesure: MetricKey; valeur: number; palier: Palier | null }

export type CarteBilan =
  | { type: 'couverture' }
  | {
      type: 'force'
      fonction: FonctionKey
      palier: Palier
      mesures: MesureAffichee[]
    }
  | { type: 'distinctions'; items: MesureAffichee[] }
  /** Le premier est le chiffre-vedette, affiché en grand. */
  | { type: 'chiffres'; items: MesureAffichee[] }
  | { type: 'sujets'; themes: string[] }
  | { type: 'textes'; textes: BilanDonnees['textes'] }
  | { type: 'recap'; gauche: RecapListe; blocs: RecapBloc[] }
  | { type: 'fin' }

export type TypeCarte = CarteBilan['type']

export type RecapListe = { type: 'distinctions' | 'chiffres'; items: MesureAffichee[] }
export type RecapBloc =
  | { type: 'classement'; palier: Palier }
  | { type: 'force'; fonction: FonctionKey }
  | { type: 'forcePalier'; palier: Palier }
  | { type: 'chiffre'; item: MesureAffichee }

/** Chambre du bilan, lue dans la ligne figée. Repli sur l'Assemblée, dont les mesures
 *  sont celles d'`ACTIVITE_FUNCTIONS`, pour une ligne qui ne la porterait pas. */
function chambreDe(d: BilanDonnees): Chambre {
  return d.activite.chambre === 'SN' ? 'SN' : 'AN'
}

/** Ordre d'affichage des chiffres bruts : par fonction, comme la méthodologie. Les
 *  interventions en commission n'y sont qu'au Sénat : à l'Assemblée, hors score, elles
 *  n'ont pas de rang, donc pas de palier (LOI-124). */
function ordreMesures(chambre: Chambre): MetricKey[] {
  return (['deliberer', 'legiferer', 'commission', 'controler'] as const).flatMap((f) => mesuresDeFonction(f, chambre))
}

/** Les cosignatures ne font pas une distinction : c'est le geste le moins coûteux du
 *  score (poids 0,2 et 0,3), et un élu qui cosigne beaucoup ne s'en distingue pas. Elles
 *  restent dans les chiffres bruts. Règle de la maquette v5 (Daubresse : rapporteur,
 *  amendements et questions écrites, et non ses 15 textes cosignés au même palier). */
const HORS_DISTINCTIONS = new Set<MetricKey>(['cpCosign', 'cpAmendCosign'])

const MAX_DISTINCTIONS = 3
const MAX_CHIFFRES = 6
/** Les 3 textes où l'élu a été le plus actif (retour d'Alex du 2026-12-01 : 5 chargeaient la carte). */
const MAX_TEXTES = 3

function mesureAffichee(d: BilanDonnees, mesure: MetricKey): MesureAffichee | null {
  const m = d.mesures[SUFFIXE_COLONNE[mesure]]
  if (!m || m.valeur == null || m.valeur <= 0) return null
  return { mesure, valeur: m.valeur, palier: palierDe(m) }
}

/** Compare deux mesures à palier : meilleur palier, puis poids le plus fort, puis part
 *  la plus faible, puis clé (ordre stable). Le départage lit `ACTIVITE_WEIGHTS`, sans
 *  chambre : les poids du Sénat de LOI-124 (présence 0,5) réordonneraient les
 *  distinctions des bilans déjà figés, qui ne doivent plus bouger. */
function comparerMesures(d: BilanDonnees) {
  return (a: MesureAffichee, b: MesureAffichee) =>
    (a.palier ?? 100) - (b.palier ?? 100) ||
    ACTIVITE_WEIGHTS[b.mesure] - ACTIVITE_WEIGHTS[a.mesure] ||
    (partHonnete(d.mesures[SUFFIXE_COLONNE[a.mesure]]) ?? 1) - (partHonnete(d.mesures[SUFFIXE_COLONNE[b.mesure]]) ?? 1) ||
    a.mesure.localeCompare(b.mesure)
}

/** Sa force : la fonction au meilleur palier (puis la plus lourde), s'il en a un.
 *  Une fonction dont une mesure vaut zéro ne peut pas l'être : la carte cache les zéros,
 *  et ce zéro invisible tirait le palier sous celui des mesures montrées (Pierre Marle :
 *  « Examiner les textes, top 50 % » avec pour seule mesure « 45 réunions, top 25 % », ses
 *  0 rapports restant cachés ; Alex, 2026-12-02). Une mesure sans valeur (pas de
 *  commission, participation non établie) ne compte pas : elle sort aussi du score. */
export function forceDe(d: BilanDonnees): { fonction: FonctionKey; palier: Palier } | null {
  const sansZero = (f: FonctionKey) =>
    mesuresDeFonction(f, chambreDe(d)).every((m) => d.mesures[SUFFIXE_COLONNE[m]]?.valeur !== 0)
  const candidates = (Object.keys(ACTIVITE_FUNCTIONS) as FonctionKey[])
    .filter(sansZero)
    .map((fonction) => ({ fonction, palier: palierDe(d.fonctions[fonction]), part: partHonnete(d.fonctions[fonction]) }))
    .filter((c): c is { fonction: FonctionKey; palier: Palier; part: number } => c.palier != null && c.part != null)
    .sort((a, b) =>
      a.palier - b.palier ||
      ACTIVITE_FUNCTIONS[b.fonction].percent - ACTIVITE_FUNCTIONS[a.fonction].percent ||
      a.part - b.part)
  return candidates[0] ? { fonction: candidates[0].fonction, palier: candidates[0].palier } : null
}

/** Palier de l'élu au classement général d'activité, ou `null`. */
export function palierClassement(d: BilanDonnees): Palier | null {
  return palierDe(d.classement)
}

/** Les cartes du bilan, dans l'ordre de lecture. Toujours au moins la couverture, le
 *  récapitulatif et la fin : tout élu a un bilan. */
export function cartesDuBilan(d: BilanDonnees): CarteBilan[] {
  const cartes: CarteBilan[] = [{ type: 'couverture' }]
  const montrees = new Set<MetricKey>()

  const force = forceDe(d)
  if (force) {
    const mesures = mesuresDeFonction(force.fonction, chambreDe(d))
      .map((m) => mesureAffichee(d, m))
      .filter((m): m is MesureAffichee => m != null)
    mesures.forEach((m) => montrees.add(m.mesure))
    cartes.push({ type: 'force', fonction: force.fonction, palier: force.palier, mesures })
  }

  const distinctions = ordreMesures(chambreDe(d))
    .filter((m) => !montrees.has(m) && !HORS_DISTINCTIONS.has(m))
    .map((m) => mesureAffichee(d, m))
    .filter((m): m is MesureAffichee => m != null && m.palier != null)
    .sort(comparerMesures(d))
    .slice(0, MAX_DISTINCTIONS)
  // La participation aux votes, dès qu'elle a un palier (top 50 % ou mieux), s'ajoute aux
  // distinctions si ni la force ni les trois premières ne la montrent déjà : c'est la
  // mesure que les lecteurs cherchent d'abord (Alex, 2026-12-02).
  const participation = mesureAffichee(d, 'cpPart')
  if (participation?.palier != null && !montrees.has('cpPart') && !distinctions.some((m) => m.mesure === 'cpPart')) {
    distinctions.push(participation)
  }
  distinctions.forEach((m) => montrees.add(m.mesure))
  if (distinctions.length) cartes.push({ type: 'distinctions', items: distinctions })

  // Ses chiffres bruts : seulement pour un élu sans distinction, dont c'est la seule
  // carte de chiffres.
  const chiffres = distinctions.length
    ? []
    : ordreMesures(chambreDe(d))
        .filter((m) => !montrees.has(m))
        .map((m) => mesureAffichee(d, m))
        .filter((m): m is MesureAffichee => m != null)
        .slice(0, MAX_CHIFFRES)
  // Le chiffre-vedette en premier : le plus grand compte, affiché en grand sur la carte
  // (retour d'Alex du 2026-12-02). Pas le mieux classé : chez un élu sans distinction, c'est
  // souvent « 1 texte déposé », sans impact en très grand. Le taux de participation n'y
  // concourt pas (un pourcentage ne se compare pas à un compte). Les autres gardent
  // l'ordre des fonctions.
  const vedette = chiffres
    .filter((m) => m.mesure !== 'cpPart')
    .reduce<MesureAffichee | null>((best, m) => (best == null || m.valeur > best.valeur ? m : best), null)
  if (vedette) {
    chiffres.splice(chiffres.indexOf(vedette), 1)
    chiffres.unshift(vedette)
  }
  if (chiffres.length) cartes.push({ type: 'chiffres', items: chiffres })

  if (d.themes.length) cartes.push({ type: 'sujets', themes: d.themes.slice(0, 3) })
  if (d.textes.length) cartes.push({ type: 'textes', textes: d.textes.slice(0, MAX_TEXTES) })

  cartes.push(recap(d, force, distinctions, chiffres))
  cartes.push({ type: 'fin' })
  return cartes
}

/** Le récapitulatif : une liste (distinctions, sinon trois chiffres) et deux grands
 *  blocs en bas, sans rien redire de la liste. Le classement s'y dit en palier, jamais
 *  en rang. */
function recap(
  d: BilanDonnees,
  force: { fonction: FonctionKey; palier: Palier } | null,
  distinctions: MesureAffichee[],
  chiffres: MesureAffichee[],
): CarteBilan {
  const gauche: RecapListe = distinctions.length
    ? { type: 'distinctions', items: distinctions }
    : { type: 'chiffres', items: chiffres.slice(0, 3) }
  const blocs: RecapBloc[] = []
  const classement = palierClassement(d)
  if (classement) {
    blocs.push({ type: 'classement', palier: classement })
    if (force) blocs.push({ type: 'force', fonction: force.fonction })
  } else if (force) {
    blocs.push({ type: 'force', fonction: force.fonction })
    blocs.push({ type: 'forcePalier', palier: force.palier })
  } else if (chiffres[3]) {
    blocs.push({ type: 'chiffre', item: chiffres[3] })
  }
  return { type: 'recap', gauche, blocs }
}

/** L'accroche de l'encart de la fiche élu : son palier au classement, sinon sa force,
 *  sinon une phrase neutre. Jamais un rang ni un effectif (Alex, 2026-12-01). */
export type AccrocheBilan =
  | { type: 'classement'; palier: Palier }
  | { type: 'force'; fonction: FonctionKey }
  | { type: 'neutre' }

export function accrocheDuBilan(d: BilanDonnees): AccrocheBilan {
  const palier = palierClassement(d)
  if (palier) return { type: 'classement', palier }
  const force = forceDe(d)
  if (force) return { type: 'force', fonction: force.fonction }
  return { type: 'neutre' }
}

/** Les motifs qui écartent des jours d'une année : la fonction quittée depuis. */
export type TypeJoursEcartes = 'horsPresidence' | 'horsGouvernement' | 'horsPresidenceGouvernement'

/**
 * Une année de mandat incomplète, à dire sur la couverture (Alex, 2026-12-02) : les
 * chiffres bruts d'un élu arrivé en cours d'année paraissent faibles, alors que son
 * classement les rapporte déjà à ses jours de mandat. Les types `hors…` pour un ancien
 * président de groupe ou membre du Gouvernement, dont les chiffres de l'année écartent des
 * jours, quel qu'en soit le nombre ; `depuis` pour un mandat commencé dans l'année ;
 * `jours` pour une année trouée d'une autre façon ; `null` sinon. Une année trouée de
 * moins d'un mois n'est pas signalée.
 */
export function mandatPartiel(bilan: Bilan):
  | { type: 'depuis'; date: string }
  | { type: 'jours' | TypeJoursEcartes; n: number }
  | null {
  const { date_debut_mandat: debut, jours_actifs: jours, ancien_president_groupe: presidence, ancien_membre_gouvernement: gouvernement } = bilan.donnees.activite ?? {}
  if (jours != null && (presidence || gouvernement)) {
    return { type: presidence && gouvernement ? 'horsPresidenceGouvernement' : presidence ? 'horsPresidence' : 'horsGouvernement', n: jours }
  }
  if (debut && debut >= `${bilan.annee}-01-01`) return { type: 'depuis', date: debut }
  if (jours == null) return null
  const fin = bilan.figeLe < `${bilan.annee}-12-31` ? bilan.figeLe : `${bilan.annee}-12-31`
  const ecoules = Math.round((Date.parse(`${fin}T00:00:00Z`) - Date.parse(`${bilan.annee}-01-01T00:00:00Z`)) / 86_400_000) + 1
  return jours < ecoules - 30 ? { type: 'jours', n: jours } : null
}

/** Genre grammatical de l'élu, pour les libellés accordés (« Députée », « elle »). */
export function genreElu(d: BilanDonnees): 'F' | 'M' {
  return d.elu.civ?.trim() === 'Mme' ? 'F' : 'M'
}

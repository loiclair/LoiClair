// Catégories d'alerte de l'app iOS (LOI-138), choisies par le lecteur au moment de suivre
// un dossier ou un élu. Liste fermée : la route d'abonnement (`api/alertes/appareil`) refuse
// toute autre valeur, et le moteur de détection (`detection.ts`) produit ses événements sous
// ces mêmes codes. L'app iOS en porte une copie (`ios/LoiClair/Suivis/Categorie.swift`),
// avec les mêmes défauts : un code ajouté ici s'ajoute là-bas dans le même geste.

export const CATEGORIES_DOSSIER = [
  /** Étape du parcours franchie : adoption, CMP, promulgation… (`actes_legislatifs`). */
  'etapes',
  /** Vote sur l'ensemble du texte dans une chambre. */
  'vote_ensemble',
  /** Amendement adopté sur le texte. Nombreux sur un gros texte : décoché par défaut. */
  'amendements_adoptes',
  /** Décret d'application publié (baromètre de l'application des lois). */
  'decrets',
] as const;

export const CATEGORIES_ELU = [
  /** Ses votes sur l'ensemble d'un texte et les scrutins solennels. */
  'votes',
  /** Ses votes sur chaque amendement. */
  'votes_amendements',
  /** Ses amendements déposés ou adoptés. */
  'amendements',
  /** Ses questions au gouvernement. */
  'questions',
  /** Ses propositions de loi et ses rapports. */
  'textes',
  /** Ses interventions en séance. */
  'interventions',
] as const;

export type CategorieDossier = (typeof CATEGORIES_DOSSIER)[number];
export type CategorieElu = (typeof CATEGORIES_ELU)[number];
export type Categorie = CategorieDossier | CategorieElu;
export type SujetType = 'dossier' | 'elu';

/** Cochées par défaut dans la feuille « Suivre » (description de LOI-138). */
export const DEFAUTS_DOSSIER: readonly CategorieDossier[] = ['etapes', 'vote_ensemble', 'decrets'];
export const DEFAUTS_ELU: readonly CategorieElu[] = ['votes', 'amendements', 'questions', 'textes'];

export function categoriesDe(type: SujetType): readonly string[] {
  return type === 'dossier' ? CATEGORIES_DOSSIER : CATEGORIES_ELU;
}

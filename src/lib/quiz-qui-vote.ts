// Logique pure du quiz « Qui vote comme ça ? » : construction des manches à partir des
// profils de vote de la réserve, tirage d'une partie, score, paliers et validation du
// score partagé. Aucune lecture en base : importable par les composants client. Les
// profils arrivent de `quiz-qui-vote-queries.ts` (côté serveur).

import { QUIZ_PROCESSUS_TIERS } from '@/lib/quiz-processus'

/** Manches d'une partie. */
export const QUIZ_QUI_VOTE_TOTAL = 12
/** Portraits proposés par manche : la cible et trois distracteurs. */
export const QUIZ_QUI_VOTE_CANDIDATS = 4
/** Groupes montrés dans le profil d'une manche. */
export const QUIZ_QUI_VOTE_GROUPES_MONTRES = 5

export type QuiVoteGroupe = {
  uid: string
  /** Nom complet : les barres l'affichent (un sigle ne dit rien au grand public). */
  libelle: string
  /** Couleur déjà résolue (`resolveGroupeColor`). */
  couleur: string
}

/** Une ligne de « Ses affinités de vote » de la fiche élu (D-354), réduite à ses chiffres. */
export type QuiVoteAccord = { accord: number; communs: number }

export type QuiVoteProfil = {
  uid: string
  prenom: string
  nom: string
  /** Pour accorder « non inscrite » et les libellés genrés. */
  feminin: boolean
  /** Groupe actuel ; pour un non-inscrit, l'organe des non-inscrits, qui n'a jamais de
   *  barre (pas de position de groupe, D-313). */
  groupe: { uid: string; sigle: string; libelle: string }
  /** Votes finaux de l'élu entrés dans le calcul. */
  total: number
  /** Accord par uid de groupe, tel que le rend `lireAccordsGroupes`. */
  accords: Record<string, QuiVoteAccord>
}

export type QuiVoteManche = {
  cible: string
  /** Les quatre candidats, cible comprise, triés par uid (l'ordre affiché se tire à la partie). */
  candidats: string[]
  /** Groupes montrés, dans l'ordre d'affichage : accord de la cible décroissant. */
  groupes: string[]
}

/** Écart moyen minimal, en points, entre la cible et un portrait « d'un autre camp ».
 *  Les deux autres portraits sont les plus proches au-delà de ce seuil : assez loin pour
 *  ne pas occuper les groupes voisins de la cible (qui deviennent montrables), assez
 *  près pour rester plausibles. Mesuré sur la réserve le 2026-12-13 : le voisin le plus
 *  proche de chaque député est à 2,4–14,9 points, la médiane de tous les écarts à 25.
 *  Les barres de la cible s'étalent alors sur 57 points en médiane (contre des manches
 *  entre 19 et 31 % avec trois voisins proches) ; seul Éric Coquerel, loin de tous,
 *  garde trois portraits de gauche et des barres groupées. */
const SEUIL_AUTRE_CAMP = 15

/**
 * Groupes dont le chiffre est fiable pour cet élu : au moins la moitié de ses votes en
 * commun. En dessous, un groupe formé en cours de mandat afficherait un pourcentage tiré
 * de quelques votes seulement ; la fiche élu le signale (« peu de votes »), le quiz ne
 * peut pas, donc il l'écarte. Même règle que la mention de `EluProfileClient`.
 */
function groupesFiables(p: QuiVoteProfil): Set<string> {
  return new Set(Object.entries(p.accords).filter(([, a]) => a.communs * 2 >= p.total).map(([g]) => g))
}

/** Écart moyen absolu, en points, entre deux profils sur les groupes donnés. */
function ecartMoyen(a: QuiVoteProfil, b: QuiVoteProfil, groupes: string[]): number {
  if (groupes.length === 0) return Infinity
  let somme = 0
  for (const g of groupes) somme += Math.abs(a.accords[g].accord - b.accords[g].accord)
  return somme / groupes.length
}

function ecartType(valeurs: number[]): number {
  const moyenne = valeurs.reduce((s, v) => s + v, 0) / valeurs.length
  return Math.sqrt(valeurs.reduce((s, v) => s + (v - moyenne) ** 2, 0) / valeurs.length)
}

/**
 * Les cinq groupes montrés d'une manche, parmi les `montrables` (triés par uid). Deux
 * exigences : des barres étalées chez la cible (demande d'Alex : cinq barres entre 50 et
 * 67 % ne se lisent pas), et des groupes où les candidats se distinguent. On part du
 * groupe le plus haut et du plus bas de la cible, puis on ajoute un à un celui qui
 * maximise l'écart au plus proche pourcentage déjà pris plus la dispersion (écart-type)
 * des quatre candidats sur ce groupe, les deux en points.
 */
function choisirGroupesMontres(cible: QuiVoteProfil, candidats: QuiVoteProfil[], montrables: string[]): string[] {
  const accord = (g: string) => cible.accords[g].accord
  const dispersion = (g: string) => ecartType(candidats.map((c) => c.accords[g].accord))
  const parAccord = [...montrables].sort((x, y) => accord(y) - accord(x) || x.localeCompare(y))
  const pris = [parAccord[0], parAccord[parAccord.length - 1]]
  while (pris.length < QUIZ_QUI_VOTE_GROUPES_MONTRES) {
    let meilleur: { g: string; score: number } | null = null
    for (const g of montrables) {
      if (pris.includes(g)) continue
      const ecart = Math.min(...pris.map((p) => Math.abs(accord(g) - accord(p))))
      const score = ecart + dispersion(g)
      if (!meilleur || score > meilleur.score) meilleur = { g, score }
    }
    pris.push(meilleur!.g)
  }
  return pris
}

/**
 * Une manche par député de la réserve, quand elle est constructible :
 * - trois distracteurs pris dans la réserve, chacun d'un groupe différent de celui de la
 *   cible et des autres (choix d'Alex du 2026-12-13) : le plus proche de la cible (écart
 *   moyen sur les groupes fiables des deux), le vrai piège, puis les deux plus proches
 *   au-delà de `SEUIL_AUTRE_CAMP`. Avec trois voisins proches, les quatre portraits
 *   occupaient tous les groupes du même bloc et seuls des groupes lointains, tous bas,
 *   restaient à montrer (de 19 à 31 % pour Éric Coquerel) ;
 * - cinq groupes montrés, parmi ceux qu'aucun candidat ne détient (sinon le groupe à
 *   ~100 % donne la réponse) et fiables chez les quatre (`choisirGroupesMontres`).
 * Une cible sans trois voisins possibles ou sans cinq groupes montrables n'a pas de
 * manche. Tous les tris se départagent par uid : la page est statique, le résultat
 * doit être le même à chaque génération sur les mêmes données.
 */
export function construireManches(profils: QuiVoteProfil[]): QuiVoteManche[] {
  const fiables = new Map(profils.map((p) => [p.uid, groupesFiables(p)]))
  const communs = (a: QuiVoteProfil, b: QuiVoteProfil) =>
    [...fiables.get(a.uid)!].filter((g) => fiables.get(b.uid)!.has(g)).sort()

  const manches: QuiVoteManche[] = []
  for (const cible of profils) {
    const voisins = profils
      .filter((p) => p.groupe.uid !== cible.groupe.uid)
      .map((p) => ({ p, ecart: ecartMoyen(cible, p, communs(cible, p)) }))
      .filter((v) => Number.isFinite(v.ecart))
      .sort((x, y) => x.ecart - y.ecart || x.p.uid.localeCompare(y.p.uid))

    const distracteurs: QuiVoteProfil[] = voisins.length > 0 ? [voisins[0].p] : []
    for (const { p, ecart } of voisins) {
      if (distracteurs.length === QUIZ_QUI_VOTE_CANDIDATS - 1) break
      if (ecart < SEUIL_AUTRE_CAMP || distracteurs.some((d) => d.groupe.uid === p.groupe.uid)) continue
      distracteurs.push(p)
    }
    if (distracteurs.length < QUIZ_QUI_VOTE_CANDIDATS - 1) continue

    const candidats = [cible, ...distracteurs]
    const groupesCandidats = new Set(candidats.map((c) => c.groupe.uid))
    const montrables = [...fiables.get(cible.uid)!]
      .filter((g) => !groupesCandidats.has(g) && candidats.every((c) => fiables.get(c.uid)!.has(g)))
      .sort()
    if (montrables.length < QUIZ_QUI_VOTE_GROUPES_MONTRES) continue

    const groupes = choisirGroupesMontres(cible, candidats, montrables).sort(
      (x, y) => cible.accords[y].accord - cible.accords[x].accord || x.localeCompare(y),
    )
    manches.push({
      cible: cible.uid,
      candidats: candidats.map((c) => c.uid).sort(),
      groupes,
    })
  }
  return manches
}

function melanger<T>(items: T[], aleatoire: () => number): T[] {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(aleatoire() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

/** Une manche telle qu'elle est jouée : candidats dans l'ordre affiché. */
export type QuiVoteMancheJouee = QuiVoteManche & { ordre: string[] }

/**
 * Tire une partie : 12 manches au hasard, dans un ordre au hasard, portraits mélangés.
 * Pas de progression du facile au difficile (choix d'Alex du 2026-12-13). Demande au
 * moins `QUIZ_QUI_VOTE_TOTAL` manches (la lecture serveur lève avant).
 */
export function tirerPartie(manches: QuiVoteManche[], aleatoire: () => number = Math.random): QuiVoteMancheJouee[] {
  return melanger(manches, aleatoire)
    .slice(0, QUIZ_QUI_VOTE_TOTAL)
    .map((m) => ({ ...m, ordre: melanger(m.candidats, aleatoire) }))
}

/**
 * Une manche telle qu'elle est enregistrée dans le `localStorage`. Pas de nom ni de
 * chiffre : ils se relisent dans les profils servis, par uid.
 */
export type QuiVoteReponse = {
  cible: string
  /** Portraits dans l'ordre où ils ont été présentés. */
  ordre: string[]
  /** Clic où la cible a été trouvée, de 1 à 4 ; 4 = les trois autres éliminés d'abord. */
  essais: number
}

export type QuiVoteScore = { score: number; total: number }

/** Le score compte les profils trouvés du premier coup ; les autres essais ne rapportent rien. */
export function calculerScore(reponses: QuiVoteReponse[]): QuiVoteScore {
  return { score: reponses.filter((r) => r.essais === 1).length, total: QUIZ_QUI_VOTE_TOTAL }
}

export type QuiVotePalierCle = 'spectateur' | 'averti' | 'connaisseur' | 'lecteur'
export type QuiVotePalier = { key: QuiVotePalierCle; color: string }

// Couleurs des paliers du quiz « Processus législatif », dans le même ordre : les trois
// quiz parlent la même langue visuelle. Seuils sur 12, ceux du prototype (15, 25, 32
// sur 36) ramenés à la proportion.
const PALIERS: (QuiVotePalier & { minScore: number })[] = [
  { key: 'spectateur', color: QUIZ_PROCESSUS_TIERS[0].color, minScore: 0 },
  { key: 'averti', color: QUIZ_PROCESSUS_TIERS[1].color, minScore: 5 },
  { key: 'connaisseur', color: QUIZ_PROCESSUS_TIERS[2].color, minScore: 8 },
  { key: 'lecteur', color: QUIZ_PROCESSUS_TIERS[3].color, minScore: 11 },
]

/** Clés i18n (namespace `quizQuiVote`) de chaque palier, partagées entre l'écran de
 *  résultat et la page du résultat partagé. */
export const QUIZ_QUI_VOTE_PALIER_LABEL_KEYS: Record<QuiVotePalierCle, string> = {
  spectateur: 'tierSpectateurLabel',
  averti: 'tierAvertiLabel',
  connaisseur: 'tierConnaisseurLabel',
  lecteur: 'tierLecteurLabel',
}

export const QUIZ_QUI_VOTE_PALIER_MESSAGE_KEYS: Record<QuiVotePalierCle, string> = {
  spectateur: 'tierSpectateurMessage',
  averti: 'tierAvertiMessage',
  connaisseur: 'tierConnaisseurMessage',
  lecteur: 'tierLecteurMessage',
}

export function resoudrePalierQuiVote(score: number): QuiVotePalier {
  let palier = PALIERS[0]
  for (const candidat of PALIERS) if (score >= candidat.minScore) palier = candidat
  return { key: palier.key, color: palier.color }
}

/**
 * Valide un score partagé par URL (`?score=`) : un entier de 0 à 12, sinon `null`. Lu par
 * la page du résultat partagé et l'image OG ; la valeur vient d'une URL publique
 * modifiable, rien de non validé n'atteint le rendu.
 */
export function validerParamsPartage(scoreParam: string | null | undefined): QuiVoteScore | null {
  const score = scoreParam != null && /^\d+$/.test(scoreParam) ? Number.parseInt(scoreParam, 10) : NaN
  if (!Number.isInteger(score) || score < 0 || score > QUIZ_QUI_VOTE_TOTAL) return null
  return { score, total: QUIZ_QUI_VOTE_TOTAL }
}

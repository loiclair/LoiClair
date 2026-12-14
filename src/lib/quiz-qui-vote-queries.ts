// Lecture serveur du quiz « Qui vote comme ça ? » : les profils de vote des députés de
// la réserve (`quiz-qui-vote-reserve.ts`), puis les manches qu'on en tire. Appelée par
// la page du quiz (statique, régénérée chaque nuit).
//
// Les pourcentages sont exactement ceux de « Ses affinités de vote » de la fiche élu
// (D-354) : mêmes positions (`positions_scrutins_elu`), même calcul (`lireAccordsGroupes`),
// le joueur pouvant ouvrir la fiche depuis la manche. Aucun recalcul ici.
//
// Lève sur une panne (D-136) : une page figée garde alors sa version précédente au
// lieu d'un quiz vide.

import { sql } from '@/lib/db'
import { lireAccordsGroupes } from '@/lib/affinites-vote'
import { resolveGroupeColor } from '@/lib/groupe-colors'
import { QUIZ_QUI_VOTE_RESERVE } from '@/lib/quiz-qui-vote-reserve'
import {
  construireManches,
  QUIZ_QUI_VOTE_TOTAL,
  type QuiVoteGroupe,
  type QuiVoteManche,
  type QuiVoteProfil,
} from '@/lib/quiz-qui-vote'

/** Élus lus en même temps : chaque lecture de positions balaie les votes nominatifs de
 *  tous les scrutins, et le pool n'a que six connexions (`db.ts`). */
const LECTURES_SIMULTANEES = 5

export type QuiVoteDonnees = {
  profils: QuiVoteProfil[]
  manches: QuiVoteManche[]
  /** Groupes cités dans un profil, par uid. */
  groupes: Record<string, QuiVoteGroupe>
}

/** Applique `f` à chaque élément, au plus `n` à la fois, en gardant l'ordre. */
async function parPaquets<T, R>(items: readonly T[], n: number, f: (item: T) => Promise<R>): Promise<R[]> {
  const resultats: R[] = new Array(items.length)
  let suivant = 0
  const ouvrier = async () => {
    while (suivant < items.length) {
      const i = suivant++
      resultats[i] = await f(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, ouvrier))
  return resultats
}

export async function lireQuizQuiVote(): Promise<QuiVoteDonnees> {
  const acteurs = await sql<{
    uid: string
    prenom: string | null
    nom: string | null
    civ: string | null
    groupe_uid: string | null
    groupe_libelle: string | null
    groupe_sigle: string | null
  }[]>`
    select a.uid, a.prenom, a.nom, a.civ,
      o.uid as groupe_uid, o.libelle as groupe_libelle, o.libelle_abrege as groupe_sigle
    from acteurs a
    left join organes o on o.uid = a.groupe
    where a.uid = any(${QUIZ_QUI_VOTE_RESERVE as string[]}) and a.est_depute_actuel
    order by a.uid`

  const groupes: Record<string, QuiVoteGroupe> = {}
  const profils = await parPaquets(acteurs, LECTURES_SIMULTANEES, async (a): Promise<QuiVoteProfil | null> => {
    if (!a.groupe_uid) return null
    const positions = await sql<{ uid: string; position: string }[]>`
      select uid, "position" from positions_scrutins_elu(p_uid => ${a.uid})`
    const lignes = await lireAccordsGroupes(positions, 'AN')
    if (lignes.length === 0) return null
    const accords: QuiVoteProfil['accords'] = {}
    for (const l of lignes) {
      accords[l.groupe_uid] = { accord: l.accord, communs: l.communs }
      groupes[l.groupe_uid] ??= {
        uid: l.groupe_uid,
        libelle: l.libelle?.trim() || l.libelle_abrege?.trim() || l.groupe_uid,
        couleur: resolveGroupeColor(l.couleur_associee),
      }
    }
    return {
      uid: a.uid,
      prenom: a.prenom ?? '',
      nom: a.nom ?? '',
      feminin: a.civ === 'Mme',
      groupe: {
        uid: a.groupe_uid,
        sigle: a.groupe_sigle?.trim() || a.groupe_uid,
        libelle: a.groupe_libelle?.trim() || a.groupe_sigle?.trim() || a.groupe_uid,
      },
      total: lignes[0].total,
      accords,
    }
  })

  const servis = profils.filter((p): p is QuiVoteProfil => p !== null)
  const manches = construireManches(servis)
  if (manches.length < QUIZ_QUI_VOTE_TOTAL) {
    throw new Error(`quiz-qui-vote : ${manches.length} manches constructibles, il en faut ${QUIZ_QUI_VOTE_TOTAL}`)
  }
  return {
    profils: servis,
    manches,
    groupes,
  }
}

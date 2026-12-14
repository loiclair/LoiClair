'use client'

// Carte d'une manche du quiz « Qui vote comme ça ? », rendue par `QuiVoteClient` pour la
// manche en cours : le profil de vote de la cible (barres), une ligne de statut, quatre
// portraits à éliminer, puis « Continuer ». Remonte le nombre d'essais via `onSuivant`.
//
// L'interface ne bouge pas pendant la manche (choix d'Alex sur le prototype) : la ligne
// de statut a une hauteur fixe dont seul le texte change, « Continuer » est toujours là
// (inactif avant la bonne réponse) et « Voir sa fiche » a sa place réservée.

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Check, X } from 'lucide-react'
import { Link } from '@/i18n/navigation'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import PhotoEluVignette from '@/components/PhotoEluVignette'
import { estNonInscrits } from '@/lib/non-inscrits'
import { cn } from '@/lib/utils'
import {
  QUIZ_QUI_VOTE_CANDIDATS,
  type QuiVoteGroupe,
  type QuiVoteMancheJouee,
  type QuiVoteProfil,
} from '@/lib/quiz-qui-vote'

/** Libellé du groupe d'un profil, « non inscrit(e) » pour un non-inscrit. Partagé avec
 *  le volet du détail des réponses. */
export function useLibelleGroupe() {
  const t = useTranslations('quizQuiVote')
  return (p: QuiVoteProfil) =>
    estNonInscrits(p.groupe.sigle) ? t(p.feminin ? 'nonInscrite' : 'nonInscrit') : p.groupe.libelle
}

/**
 * Profil de vote en barres : par groupe, son nom complet au-dessus (choix d'Alex : un
 * sigle ne dit rien au grand public), puis la barre à sa couleur et le pourcentage au
 * format de la fiche élu (une décimale toujours). Les dimensions sont en style en ligne,
 * Tailwind v4 n'étant pas fiable sur Safari pour elles (CLAUDE.md).
 */
export function ProfilBarres({
  profil,
  groupes,
  ordre,
}: {
  profil: QuiVoteProfil
  groupes: Record<string, QuiVoteGroupe>
  /** Uids des groupes à montrer, dans l'ordre d'affichage. */
  ordre: string[]
}) {
  const locale = useLocale()
  const format = new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })
  return (
    <ul style={{ display: 'grid', gridTemplateColumns: '1fr auto', columnGap: '0.75rem', rowGap: '0.25rem', alignItems: 'center', listStyle: 'none', margin: 0, padding: 0 }}>
      {ordre.map((g) => {
        const groupe = groupes[g]
        const accord = profil.accords[g].accord
        return (
          <li key={g} style={{ display: 'contents' }}>
            <span style={{ gridColumn: '1 / -1', fontSize: '0.8125rem', fontWeight: 600, lineHeight: 1.3, marginTop: '0.375rem' }}>
              {groupe.libelle}
            </span>
            <span aria-hidden style={{ position: 'relative', height: '10px', borderRadius: '999px', background: 'var(--border)' }}>
              <span style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${accord}%`, borderRadius: '999px', background: groupe.couleur }} />
            </span>
            <span style={{ fontSize: '0.8125rem', fontWeight: 600, textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
              {format.format(accord / 100)}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

export default function QuiVoteQuestionCard({
  manche,
  profils,
  groupes,
  derniere,
  onSuivant,
}: {
  manche: QuiVoteMancheJouee
  profils: Map<string, QuiVoteProfil>
  groupes: Record<string, QuiVoteGroupe>
  /** Dernière manche : « Voir mon score » au lieu de « Continuer ». */
  derniere: boolean
  /** Essai où la cible a été trouvée, de 1 à 4. */
  onSuivant: (essais: number) => void
}) {
  const t = useTranslations('quizQuiVote')
  const locale = useLocale()
  const libelleGroupe = useLibelleGroupe()
  const [elimines, setElimines] = useState<string[]>([])
  const [trouve, setTrouve] = useState(false)

  const cible = profils.get(manche.cible)!
  const essais = elimines.length + 1
  // Titre neutre : « quelle députée » donnerait le sexe de la cible, donc un indice.
  const titre = t('questionTitle')
  // Exemple de lecture tiré de la première barre (l'accord le plus fort), au format des
  // barres : la phrase dit comment lire le profil avec un chiffre que le joueur voit.
  const groupeExemple = manche.groupes[0]
  const pourcentageExemple = new Intl.NumberFormat(locale, {
    style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1,
  }).format(cible.accords[groupeExemple].accord / 100)

  const choisir = (uid: string) => {
    if (trouve || elimines.includes(uid)) return
    if (uid === manche.cible) {
      setTrouve(true)
      return
    }
    const suivants = [...elimines, uid]
    setElimines(suivants)
    // Les trois autres éliminés : il ne reste que la cible, la manche est jouée.
    if (suivants.length === QUIZ_QUI_VOTE_CANDIDATS - 1) setTrouve(true)
  }

  return (
    <Card className="quiz-card-enter p-6 flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold leading-snug text-balance">{titre}</h2>
        <p className="text-muted-foreground" style={{ fontSize: '0.75rem', lineHeight: '1rem' }}>
          {t('questionSubtitle', { count: cible.accords[groupeExemple].communs, groupe: groupes[groupeExemple].libelle, pourcentage: pourcentageExemple })}
        </p>
      </div>

      <ProfilBarres profil={cible} groupes={groupes} ordre={manche.groupes} />

      {/* Ligne de statut : hauteur fixe, une seule ligne, seul le texte change. */}
      <div
        className="flex items-baseline justify-between gap-2 border-t"
        style={{ paddingTop: '1rem', height: '2.75rem', whiteSpace: 'nowrap', overflow: 'hidden' }}
        aria-live="polite"
      >
        {trouve ? (
          <>
            <b className="text-emerald-700 dark:text-emerald-400 font-semibold truncate min-w-0" style={{ fontSize: '0.9375rem' }}>
              {cible.prenom} {cible.nom}
            </b>
            <span className="text-muted-foreground shrink-0" style={{ fontSize: '0.8125rem' }}>
              {essais === 1 ? t('statusPointWon') : t('statusNoPoint')}
            </span>
          </>
        ) : (
          <>
            <b className="font-semibold" style={{ fontSize: '0.9375rem' }}>{t('statusAsk')}</b>
            <span className="text-muted-foreground truncate min-w-0" style={{ fontSize: '0.8125rem' }}>
              {elimines.length === 0 ? t('statusFirstTry') : t('statusKeepLooking')}
            </span>
          </>
        )}
      </div>

      <div role="radiogroup" aria-label={titre} className="grid grid-cols-2 gap-2.5">
        {manche.ordre.map((uid) => {
          const p = profils.get(uid)!
          const elimine = elimines.includes(uid)
          const bon = trouve && uid === manche.cible
          const eteint = trouve && !bon && !elimine
          return (
            <button
              key={uid}
              type="button"
              role="radio"
              aria-checked={bon}
              disabled={trouve || elimine}
              onClick={() => choisir(uid)}
              className={cn(
                'relative flex flex-col items-center gap-2 rounded-xl border-2 text-center transition-colors disabled:cursor-default',
                !trouve && !elimine && 'border-border bg-background hover:border-primary/40 hover:bg-primary/5 cursor-pointer',
                elimine && 'border-destructive bg-destructive/10 text-destructive',
                bon && 'border-emerald-500 bg-emerald-100 dark:bg-emerald-900/30 text-emerald-800 dark:text-emerald-200',
                eteint && 'border-border bg-background',
              )}
              style={{ padding: '0.875rem 0.625rem 0.75rem', opacity: eteint ? 0.5 : 1 }}
            >
              {/* Emplacement toujours réservé : l'icône apparaît sans rien déplacer. */}
              <span className="absolute flex items-center justify-center" style={{ top: '0.5rem', right: '0.5rem', width: '1.25rem', height: '1.25rem' }}>
                {bon ? <Check className="h-5 w-5 text-emerald-600 dark:text-emerald-400" /> : elimine ? <X className="h-5 w-5" /> : null}
              </span>
              <span style={{ borderRadius: '999px', overflow: 'hidden', filter: elimine ? 'grayscale(1)' : undefined, opacity: elimine ? 0.6 : 1 }}>
                {/* La photo de l'Assemblée se déduit de l'uid seul : `url_profil_officiel`
                    ne sert qu'au Sénat (`photoElu`). */}
                <PhotoEluVignette acteur={{ uid, url_profil_officiel: null, prenom: p.prenom, nom: p.nom }} taille={64} />
              </span>
              <span className="font-medium" style={{ fontSize: '0.875rem', lineHeight: 1.25 }}>
                {p.prenom} {p.nom}
              </span>
              <span className={cn(!bon && !elimine && 'text-muted-foreground')} style={{ fontSize: '0.75rem', lineHeight: 1.3 }}>
                {libelleGroupe(p)}
              </span>
            </button>
          )
        })}
      </div>

      <div className="flex items-center gap-4 border-t" style={{ paddingTop: '1rem' }}>
        <Button type="button" disabled={!trouve} onClick={() => onSuivant(essais)}>
          {derniere ? t('seeScoreCta') : t('continueCta')}
        </Button>
        <Link
          href={`/les-elus/${manche.cible}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-hidden={!trouve}
          tabIndex={trouve ? undefined : -1}
          className="text-primary underline-offset-4 hover:underline"
          style={{ fontSize: '0.8125rem', visibility: trouve ? 'visible' : 'hidden' }}
        >
          {t('seeProfileCta')}
        </Link>
      </div>
    </Card>
  )
}

'use client'

// Écran de résultat du quiz « Qui vote comme ça ? » : plaque de verre par palier (motif
// des quiz), partage, liens, et volet du détail des 12 profils. Rendu par `QuiVoteClient`
// en fin de partie ou quand un résultat enregistré existe déjà.

import { useEffect, useRef } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { UserSearch } from 'lucide-react'
import { Link } from '@/i18n/navigation'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import ShareButton from '@/components/ShareButton'
import PhotoEluVignette from '@/components/PhotoEluVignette'
import { buildShareUrl } from '@/lib/share-url'
import { getReadableTextColor } from '@/lib/groupe-colors'
import { cn } from '@/lib/utils'
import {
  resoudrePalierQuiVote,
  QUIZ_QUI_VOTE_PALIER_LABEL_KEYS,
  QUIZ_QUI_VOTE_PALIER_MESSAGE_KEYS,
  type QuiVoteProfil,
  type QuiVoteReponse,
  type QuiVoteScore,
} from '@/lib/quiz-qui-vote'
import { useLibelleGroupe } from './QuiVoteQuestionCard'

// Mêmes couleurs que les choix de la manche (✓ emerald / ✕ destructive) et que le
// détail du quiz « Processus législatif ».
const BADGE_CLASSES = {
  premier: 'border-emerald-500/30 bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200',
  ensuite: 'border-border bg-muted text-foreground/80',
  rate: 'border-destructive/30 bg-destructive/10 text-destructive',
} as const

/** Visages montrés sur la plaque, parmi les profils trouvés du premier coup. */
const VISAGES_MAX = 5

const LIEN = 'text-muted-foreground hover:text-foreground underline-offset-4 hover:underline transition-colors'

export default function QuiVoteResultView({
  score,
  reponses,
  profils,
  onRetry,
}: {
  score: QuiVoteScore
  reponses: QuiVoteReponse[]
  /** Profils servis par la page : les réponses n'enregistrent que des uids. */
  profils: Map<string, QuiVoteProfil>
  onRetry: () => void
}) {
  const t = useTranslations('quizQuiVote')
  const locale = useLocale()
  const libelleGroupe = useLibelleGroupe()

  const palier = resoudrePalierQuiVote(score.score)
  const palierLabel = t(QUIZ_QUI_VOTE_PALIER_LABEL_KEYS[palier.key])
  const palierMessage = t(QUIZ_QUI_VOTE_PALIER_MESSAGE_KEYS[palier.key])
  const visages = reponses
    .filter((r) => r.essais === 1)
    .map((r) => profils.get(r.cible))
    .filter((p): p is QuiVoteProfil => !!p)
    .slice(0, VISAGES_MAX)

  const shareUrl = buildShareUrl(locale, `/Quiz/qui-vote-comme-ca/resultat?score=${score.score}`)
  const shareMessage = t('resultShareMessage', { score: score.score, niveau: palierLabel })

  const plaqueWrapRef = useRef<HTMLDivElement>(null)

  // Léger tilt de la plaque au survol, souris seulement : même effet que les deux autres quiz.
  useEffect(() => {
    const wrap = plaqueWrapRef.current
    if (!wrap) return
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return
    const MAX_TILT_DEG = 4
    const MAX_PARALLAX_PX = 6
    const handleMove = (e: MouseEvent) => {
      const rect = wrap.getBoundingClientRect()
      const px = Math.max(-1, Math.min(1, (e.clientX - (rect.left + rect.width / 2)) / rect.width))
      const py = Math.max(-1, Math.min(1, (e.clientY - (rect.top + rect.height / 2)) / rect.height))
      wrap.style.setProperty('--ry', `${px * MAX_TILT_DEG}deg`)
      wrap.style.setProperty('--rx', `${py * -MAX_TILT_DEG}deg`)
      wrap.style.setProperty('--tx', `${px * MAX_PARALLAX_PX}px`)
      wrap.style.setProperty('--ty', `${py * MAX_PARALLAX_PX}px`)
    }
    window.addEventListener('mousemove', handleMove)
    return () => window.removeEventListener('mousemove', handleMove)
  }, [])

  const badge = (essais: number) =>
    essais === 1
      ? { classe: BADGE_CLASSES.premier, texte: t('detailFirstTry') }
      : essais < 4
        ? { classe: BADGE_CLASSES.ensuite, texte: t('detailNthTry', { n: essais }) }
        : { classe: BADGE_CLASSES.rate, texte: t('detailNotFound') }

  return (
    <div className="flex flex-col gap-6">
      <div
        ref={plaqueWrapRef}
        className="quiz-result-reveal quiz-plaque-perspective"
        style={{ '--gcolor': palier.color } as React.CSSProperties}
      >
        <Card className="quiz-plaque flex flex-col items-center gap-3 rounded-[22px] border-0 p-10 text-center">
          <div className="quiz-plaque-wash" />
          <div className="quiz-plaque-frost" />
          <div className="quiz-plaque-sheen" />
          <div className="quiz-plaque-rim" />

          <div className="quiz-plaque-content relative z-10 flex flex-col items-center gap-2">
            <p className="text-lg text-foreground/60">{t('resultTitle')}</p>
            {visages.length > 0 ? (
              <div className="flex" aria-hidden>
                {visages.map((p, i) => (
                  <span
                    key={p.uid}
                    style={{ marginLeft: i === 0 ? 0 : '-8px', borderRadius: '999px', overflow: 'hidden', border: '2px solid #fff', display: 'flex' }}
                  >
                    <PhotoEluVignette acteur={{ uid: p.uid, url_profil_officiel: null, prenom: p.prenom, nom: p.nom }} taille={30} />
                  </span>
                ))}
              </div>
            ) : (
              <div className="rounded-lg border bg-white p-2.5">
                <UserSearch className="h-6 w-6" style={{ color: palier.color }} />
              </div>
            )}
            <h1 className="text-xl md:text-2xl font-bold text-balance">{palierLabel}</h1>
            <div
              className="mt-2 rounded-xl px-5 py-2.5"
              style={{ backgroundColor: palier.color, color: getReadableTextColor(palier.color) }}
            >
              <span className="text-xl font-extrabold">
                {score.score}/{score.total}
              </span>
            </div>
            <p className="text-sm text-foreground/70 mt-1 max-w-xs">{palierMessage}</p>
          </div>
        </Card>
      </div>

      <div className="quiz-result-reveal-delay-1 flex justify-center">
        <ShareButton url={shareUrl} message={shareMessage} label={t('resultShareCta')} />
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
        {reponses.length > 0 && (
          <>
            <Sheet>
              <SheetTrigger asChild>
                <button type="button" className={LIEN}>
                  {t('resultDetailCta')}
                </button>
              </SheetTrigger>
              <SheetContent side="right" size="default" className="overflow-y-auto">
                <SheetHeader>
                  <SheetTitle>{t('resultDetailSheetTitle')}</SheetTitle>
                </SheetHeader>
                <div className="flex flex-col gap-2">
                  <p className="text-sm text-muted-foreground">{t('resultDetailDescription')}</p>
                  {reponses.map((r) => {
                    const p = profils.get(r.cible)
                    // Un député sorti de la réserve depuis la partie : l'empreinte aurait
                    // dû effacer le résultat avant d'en arriver là.
                    if (!p) return null
                    const b = badge(r.essais)
                    return (
                      <div key={r.cible} className="flex items-center gap-3 rounded-lg border p-3">
                        <span style={{ borderRadius: '999px', overflow: 'hidden', display: 'flex' }}>
                          <PhotoEluVignette acteur={{ uid: p.uid, url_profil_officiel: null, prenom: p.prenom, nom: p.nom }} taille={40} />
                        </span>
                        <div className="flex min-w-0 flex-1 flex-col">
                          <Link href={`/les-elus/${p.uid}`} className="text-sm font-semibold hover:underline underline-offset-4">
                            {p.prenom} {p.nom}
                          </Link>
                          <span className="text-muted-foreground" style={{ fontSize: '0.75rem', lineHeight: '1rem' }}>
                            {libelleGroupe(p)}
                          </span>
                        </div>
                        <Badge variant="outline" className={cn('shrink-0', b.classe)}>
                          {b.texte}
                        </Badge>
                      </div>
                    )
                  })}
                </div>
              </SheetContent>
            </Sheet>
            <span className="text-muted-foreground/50" aria-hidden="true">·</span>
          </>
        )}
        <button type="button" onClick={onRetry} className={LIEN}>
          {t('resultRetryCta')}
        </button>
        <span className="text-muted-foreground/50" aria-hidden="true">·</span>
        <Link href="/Facts/alliances#methodologie" target="_blank" rel="noopener noreferrer" className={LIEN}>
          {t('resultMethodCta')}
        </Link>
        <span className="text-muted-foreground/50" aria-hidden="true">·</span>
        <Link href="/Quiz" className={LIEN}>
          {t('resultBackToQuiz')}
        </Link>
      </div>
    </div>
  )
}

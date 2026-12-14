'use client'

// Déroulé du quiz « Qui vote comme ça ? » : intro → 12 manches → résultat, comme
// `QuizProcessusClient`. Reçoit de la page (serveur) les profils, les manches
// constructibles et l'empreinte de la réserve ; tire la partie au démarrage.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { useQuizQuiVoteResult } from '@/hooks/useQuizQuiVoteResult'
import { useRouter } from '@/i18n/navigation'
import { cn } from '@/lib/utils'
import {
  calculerScore,
  tirerPartie,
  QUIZ_QUI_VOTE_TOTAL,
  type QuiVoteGroupe,
  type QuiVoteManche,
  type QuiVoteMancheJouee,
  type QuiVoteProfil,
  type QuiVoteReponse,
  type QuiVoteScore,
} from '@/lib/quiz-qui-vote'
import QuiVoteQuestionCard, { ProfilBarres } from './QuiVoteQuestionCard'
import QuiVoteResultView from './QuiVoteResultView'

type Phase = 'intro' | 'question' | 'result'

// Centre le contenu dans la hauteur disponible sous la nav (4.5rem + 6px, cf. AppShell),
// comme les deux autres quiz.
const PHASE_WRAPPER = 'max-w-2xl mx-auto min-h-[calc(100dvh-4.5rem-6px)] flex flex-col justify-center'

type Props = {
  profils: QuiVoteProfil[]
  manches: QuiVoteManche[]
  groupes: Record<string, QuiVoteGroupe>
  empreinte: string
}

export default function QuiVoteClient({ profils, manches, groupes, empreinte }: Props) {
  const t = useTranslations('quizQuiVote')
  const router = useRouter()
  const { data: savedResult, setResult, clear } = useQuizQuiVoteResult()
  const [phase, setPhase] = useState<Phase>('intro')
  const [partie, setPartie] = useState<QuiVoteMancheJouee[]>([])
  const [index, setIndex] = useState(0)
  const [reponses, setReponses] = useState<QuiVoteReponse[]>([])
  const [score, setScore] = useState<QuiVoteScore | null>(null)

  const profilsParUid = useMemo(() => new Map(profils.map((p) => [p.uid, p])), [profils])
  // Aperçu de l'intro : la première manche par uid (stable d'une génération à l'autre),
  // coupée en fondu, pour montrer la forme d'un profil sans donner de partie.
  const apercu = useMemo(() => [...manches].sort((a, b) => a.cible.localeCompare(b.cible))[0], [manches])

  // Un résultat enregistré est montré à la place de l'intro, sans jamais interrompre une
  // partie en cours ; s'il date d'une autre réserve, il est effacé (motif des quiz).
  useEffect(() => {
    if (!savedResult) return
    if (savedResult.questionSetFingerprint !== empreinte) {
      clear()
      return
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- réagit à un changement de localStorage (source externe)
    setScore(savedResult)
    setReponses(savedResult.answers ?? [])
    setPhase((p) => (p === 'intro' ? 'result' : p))
  }, [savedResult, clear, empreinte])

  const handleStart = useCallback(() => {
    setPartie(tirerPartie(manches))
    setIndex(0)
    setReponses([])
    setPhase('question')
  }, [manches])

  const handleSuivant = useCallback(
    (essais: number) => {
      const manche = partie[index]
      const suivantes = [...reponses, { cible: manche.cible, ordre: manche.ordre, essais }]
      setReponses(suivantes)
      if (index + 1 < partie.length) {
        setIndex(index + 1)
        return
      }
      const calcule = calculerScore(suivantes)
      setScore(calcule)
      setResult(calcule, suivantes, empreinte)
      setPhase('result')
    },
    [index, partie, reponses, setResult, empreinte],
  )

  const handleRetry = useCallback(() => setPhase('intro'), [])
  const handleQuit = useCallback(() => router.push('/Quiz'), [router])

  if (phase === 'intro') {
    const cibleApercu = profilsParUid.get(apercu.cible)!
    return (
      <div className={cn(PHASE_WRAPPER, 'items-center text-center gap-6 py-10')}>
        <h1 className="text-2xl md:text-3xl font-bold text-balance">{t('introTitle')}</h1>
        <p className="text-muted-foreground text-base">{t('introDescription')}</p>
        <div
          aria-hidden
          className="w-full rounded-xl border bg-card p-5 text-left"
          style={{
            maxWidth: '28rem',
            maxHeight: '9rem',
            overflow: 'hidden',
            WebkitMaskImage: 'linear-gradient(#000 40%, transparent)',
            maskImage: 'linear-gradient(#000 40%, transparent)',
          }}
        >
          <ProfilBarres profil={cibleApercu} groupes={groupes} ordre={apercu.groupes} />
        </div>
        <Button size="lg" onClick={handleStart}>
          {t('introStartCta')}
        </Button>
      </div>
    )
  }

  if (phase === 'question') {
    const manche = partie[index]
    return (
      <div className={cn(PHASE_WRAPPER, 'justify-start gap-6 py-8')}>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-muted-foreground">
              {t('questionCounter', { current: index + 1, total: QUIZ_QUI_VOTE_TOTAL })}
            </span>
            <button
              type="button"
              onClick={handleQuit}
              className="text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              {t('quitCta')}
            </button>
          </div>
          <Progress value={((index + 1) / QUIZ_QUI_VOTE_TOTAL) * 100} />
        </div>
        <QuiVoteQuestionCard
          key={manche.cible}
          manche={manche}
          profils={profilsParUid}
          groupes={groupes}
          derniere={index + 1 === partie.length}
          onSuivant={handleSuivant}
        />
      </div>
    )
  }

  if (!score) return null

  return (
    <div className={cn(PHASE_WRAPPER, 'justify-start pt-16 pb-8')}>
      <QuiVoteResultView score={score} reponses={reponses} profils={profilsParUid} onRetry={handleRetry} />
    </div>
  )
}

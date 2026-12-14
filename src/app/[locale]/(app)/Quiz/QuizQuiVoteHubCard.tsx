'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { UserSearch } from 'lucide-react'
import { useQuizQuiVoteResult } from '@/hooks/useQuizQuiVoteResult'
import QuizCard from './QuizCard'

// Carte du quiz « Qui vote comme ça ? » sur le hub /Quiz, sur le modèle de
// `QuizProcessusHubCard`. L'empreinte de la réserve arrive en prop
// (`QUIZ_QUI_VOTE_EMPREINTE`) : un résultat enregistré sur une autre est effacé.
export default function QuizQuiVoteHubCard({ empreinte }: { empreinte: string }) {
  const t = useTranslations('quizQuiVote')
  const { data, clear } = useQuizQuiVoteResult()
  const [wasStale, setWasStale] = useState(false)

  // La réserve peut changer (député ajouté ou retiré de la liste) : un
  // résultat qui ne lui correspond plus est effacé, avec un message.
  useEffect(() => {
    if (data && data.questionSetFingerprint !== empreinte) {
      clear()
      // eslint-disable-next-line react-hooks/set-state-in-effect -- réagit à un changement de localStorage (source externe)
      setWasStale(true)
    }
  }, [data, clear, empreinte])

  const hasResult = !!data

  return (
    <QuizCard
      icon={UserSearch}
      accent="primary"
      title={t('hubCardTitle')}
      description={t('hubCardDescription')}
      countLabel={t('hubCardMetaCount')}
      durationLabel={t('hubCardMetaDuration')}
      href="/Quiz/qui-vote-comme-ca"
      hasResult={hasResult}
      resultSummary={hasResult ? t('hubResultSummary', { score: data.score, total: data.total }) : undefined}
      notice={wasStale ? t('hubResultStaleNotice') : undefined}
      ctaLabel={t('hubCardCta')}
      viewResultLabel={t('hubViewResultCta')}
      retryLabel={t('resultRetryCta')}
      deleteLabel={t('hubDeleteResultCta')}
      onRetry={clear}
      onDelete={clear}
    />
  )
}

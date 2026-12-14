'use client'

// Carte d'un quiz sur le hub /Quiz, partagée par les trois quiz (`QuizHubCard`,
// `QuizProcessusHubCard`, `QuizQuiVoteHubCard`) : titre, description, durée, dernier
// résultat enregistré et bouton pour jouer ou rejouer. Libellés reçus traduits.

import { Link } from '@/i18n/navigation'
import { ArrowRight, Clock, List, type LucideIcon } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const ACCENT_STYLES = {
  primary: {
    badge: 'bg-primary/15 text-primary',
    card: 'hover:border-primary hover:bg-primary/[0.03]',
  },
  gold: {
    badge: 'bg-gold/15 text-gold',
    card: 'hover:border-gold hover:bg-gold/[0.03]',
  },
} as const

export type QuizCardProps = {
  icon: LucideIcon
  accent: 'primary' | 'gold'
  title: string
  description: string
  countLabel: string
  durationLabel: string
  href: string
  hasResult: boolean
  resultSummary?: string
  notice?: string
  ctaLabel: string
  viewResultLabel: string
  retryLabel: string
  deleteLabel: string
  onRetry: () => void
  onDelete: () => void
}

export default function QuizCard({
  icon: Icon,
  accent,
  title,
  description,
  countLabel,
  durationLabel,
  href,
  hasResult,
  resultSummary,
  notice,
  ctaLabel,
  viewResultLabel,
  retryLabel,
  deleteLabel,
  onRetry,
  onDelete,
}: QuizCardProps) {
  const styles = ACCENT_STYLES[accent]

  return (
    // Format compact (demande d'Alex du 2026-12-13, avec l'arrivée du troisième quiz) :
    // icône à côté du titre, texte en petit corps, bouton de taille normale. Tailles et
    // espacements critiques en style en ligne, Tailwind v4 n'étant pas fiable sur Safari
    // pour eux (CLAUDE.md).
    <Card
      className={cn('group transition-all hover:-translate-y-1 hover:shadow-lg', styles.card)}
      style={{ padding: '1.25rem', gap: '0.75rem', height: '100%' }}
    >
      <div className="flex items-center gap-3">
        <div
          className={cn('flex shrink-0 items-center justify-center rounded-full', styles.badge)}
          style={{ width: '2.5rem', height: '2.5rem' }}
        >
          <Icon className="h-5 w-5" />
        </div>
        <h2 className="font-semibold" style={{ fontSize: '1.0625rem', lineHeight: 1.3 }}>
          {title}
        </h2>
      </div>
      <p className="text-muted-foreground" style={{ fontSize: '0.875rem', lineHeight: 1.45 }}>
        {description}
      </p>
      <div className="flex flex-wrap gap-2">
        <Badge variant="secondary" className="font-normal">
          <List className="h-3 w-3" />
          {countLabel}
        </Badge>
        <Badge variant="secondary" className="font-normal">
          <Clock className="h-3 w-3" />
          {durationLabel}
        </Badge>
      </div>
      {notice && <p className="text-sm text-muted-foreground">{notice}</p>}
      {!notice && hasResult && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <p className="font-medium">{resultSummary}</p>
          <div className="flex items-center gap-2">
            <Link
              href={href}
              className="text-muted-foreground hover:text-foreground underline-offset-4 hover:underline transition-colors"
            >
              {viewResultLabel}
            </Link>
            <span className="text-muted-foreground/50" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              onClick={onDelete}
              className="text-muted-foreground hover:text-foreground underline-offset-4 hover:underline transition-colors"
            >
              {deleteLabel}
            </button>
          </div>
        </div>
      )}
      {/* Calé en bas : les cartes d'une ligne ont toutes la même hauteur (`Quiz/page.tsx`). */}
      <div style={{ marginTop: 'auto', paddingTop: '0.25rem' }}>
        <Button asChild>
          <Link href={href} onClick={hasResult ? onRetry : undefined}>
            {hasResult ? retryLabel : ctaLabel}
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </Link>
        </Button>
      </div>
    </Card>
  )
}

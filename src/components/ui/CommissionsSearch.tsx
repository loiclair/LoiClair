'use client';

import { useState, useMemo } from 'react';
import { useLocale } from 'next-intl';
import { Search, AlertTriangle } from 'lucide-react';
import { Link } from '@/i18n/navigation';

export type CommissionsSearchEntry = {
  uid: string;
  nom: string;
  groupe: string | null;
  type: 'depute' | 'senateur';
  isGroupPresident?: boolean;
  /** Présences en commission : valeur et rang dans la chambre (quand l'élu atteint le seuil d'ancienneté). */
  presences?: { value: number; rank?: number; total?: number };
  /** Interventions en commission : valeur, rang éventuel, alerte vidéo éventuelle (AN), ou nonApplicable (présidence). */
  interventions:
    | { nonApplicable: true }
    | {
        nonApplicable: false;
        value: number;
        rank?: number;
        total?: number;
        pctSansCrEcrit?: number;
      };
};

type Labels = {
  placeholder: string;
  noResult: string;
  rankLabel: string;
  outOfLabel: string;
  deputeLabel: string;
  senateurLabel: string;
  groupPresidentLabel: string;
  presencesLabel: string;
  interventionsLabel: string;
  nonApplicableLabel: string;
  videoWarningShort: string; // e.g. "{pct} % de ses réunions sans compte rendu écrit"
  noPresenceDataLabel: string;
};

/** Normalise une chaîne pour une recherche insensible à la casse et aux accents. */
function normaliser(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function CommissionsSearch({
  entries,
  color = '#4f46e5',
  labels,
}: {
  entries: CommissionsSearchEntry[];
  color?: string;
  labels: Labels;
}) {
  const [query, setQuery] = useState('');

  const results = useMemo(() => {
    const q = normaliser(query.trim());
    if (q.length < 2) return [];
    return entries.filter((e) => normaliser(e.nom).includes(q)).slice(0, 5);
  }, [query, entries]);

  return (
    <div className="relative">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={labels.placeholder}
          aria-label={labels.placeholder}
          className="border-input placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 dark:bg-input/30 h-9 w-full rounded-md border bg-transparent pl-9 pr-3 py-1 text-sm shadow-xs transition-[color,box-shadow] focus-visible:outline-none focus-visible:ring-[3px]"
        />
      </div>

      {query.trim().length >= 2 && (
        <div className="mt-2 border rounded-lg divide-y overflow-hidden bg-card shadow-sm">
          {results.length === 0 ? (
            <p className="px-4 py-3 text-sm text-muted-foreground">{labels.noResult}</p>
          ) : (
            results.map((entry) => (
              <div key={entry.uid} className="px-4 py-3">
                <div className="flex items-start justify-between gap-3 mb-2.5">
                  <div className="min-w-0">
                    <Link
                      href={`/les-elus/${entry.uid}`}
                      prefetch={false}
                      className="text-sm font-semibold hover:underline hover:text-primary transition-colors"
                    >
                      {entry.nom}
                    </Link>
                    {(entry.groupe || entry.isGroupPresident) && (
                      <p className="text-xs text-muted-foreground truncate">
                        {entry.groupe}
                        {entry.groupe && entry.isGroupPresident ? ' · ' : ''}
                        {entry.isGroupPresident ? labels.groupPresidentLabel : ''}
                      </p>
                    )}
                  </div>
                  <span
                    className="text-xs font-medium px-1.5 py-0.5 rounded bg-muted shrink-0"
                    style={{ color }}
                  >
                    {entry.type === 'depute' ? labels.deputeLabel : labels.senateurLabel}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {entry.presences ? (
                    <StatChip
                      label={labels.presencesLabel}
                      value={entry.presences.value}
                      rank={entry.presences.rank}
                      total={entry.presences.total}
                      rankLabel={labels.rankLabel}
                      outOfLabel={labels.outOfLabel}
                      color={color}
                    />
                  ) : (
                    <TextChip label={labels.presencesLabel} text={labels.noPresenceDataLabel} />
                  )}

                  {entry.interventions.nonApplicable ? (
                    <TextChip
                      label={labels.interventionsLabel}
                      text={labels.nonApplicableLabel}
                    />
                  ) : (
                    <StatChip
                      label={labels.interventionsLabel}
                      value={entry.interventions.value}
                      rank={entry.interventions.rank}
                      total={entry.interventions.total}
                      rankLabel={labels.rankLabel}
                      outOfLabel={labels.outOfLabel}
                      videoWarning={
                        entry.interventions.pctSansCrEcrit !== undefined
                          ? {
                              text: labels.videoWarningShort.replace(
                                '{pct}',
                                String(entry.interventions.pctSansCrEcrit),
                              ),
                              isAlert: entry.interventions.pctSansCrEcrit >= 20,
                            }
                          : undefined
                      }
                      color={color}
                    />
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

function StatChip({
  label,
  value,
  rank,
  total,
  rankLabel,
  outOfLabel,
  videoWarning,
  color,
}: {
  label: string;
  value: number;
  rank?: number;
  total?: number;
  rankLabel: string;
  outOfLabel: string;
  videoWarning?: { text: string; isAlert: boolean };
  color: string;
}) {
  const locale = useLocale();
  const ordinal =
    rank !== undefined
      ? locale === 'fr'
        ? `${rank}${rank === 1 ? 'ᵉʳ' : 'ᵉ'}`
        : `${rank}${rank % 100 >= 11 && rank % 100 <= 13 ? 'th' : rank % 10 === 1 ? 'st' : rank % 10 === 2 ? 'nd' : rank % 10 === 3 ? 'rd' : 'th'}`
      : null;

  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded-md border bg-muted/40 px-2.5 py-1.5 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span className="inline-flex items-center gap-1 font-bold tabular-nums" style={{ color }}>
        {videoWarning?.isAlert && (
          <AlertTriangle
            className="h-3.5 w-3.5 shrink-0"
            style={{ color: 'var(--alerte)' }}
            aria-hidden="true"
          />
        )}
        {value.toLocaleString(locale)}
      </span>
      {ordinal !== null && total !== undefined && (
        <span className="text-muted-foreground tabular-nums">
          {rankLabel} <span className="font-medium text-foreground">{ordinal}</span> {outOfLabel}{' '}
          {total.toLocaleString(locale)}
        </span>
      )}
      {videoWarning && (
        <span
          className={videoWarning.isAlert ? 'font-medium' : 'text-muted-foreground'}
          style={videoWarning.isAlert ? { color: 'var(--alerte)' } : undefined}
        >
          {videoWarning.text}
        </span>
      )}
    </div>
  );
}

function TextChip({ label, text }: { label: string; text: string }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded-md border bg-muted/40 px-2.5 py-1.5 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium text-muted-foreground">{text}</span>
    </div>
  );
}

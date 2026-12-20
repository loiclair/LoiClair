'use client';

// Carte « Ce que l'auteur dit vouloir faire » de la fiche dossier : résumé IA de
// l'exposé des motifs. Montée par ResumeIAClient, en première position. Un résumé déjà
// écrit arrive avec la page ; sinon la carte appelle /api/resume-expose à son affichage.
// L'exposé est un plaidoyer : la carte le rappelle par une ligne fixe du site, et chaque
// titre attribue son contenu à l'auteur.

import { useEffect, useRef, useState } from 'react';
import { useCompletion } from '@ai-sdk/react';
import { useLocale, useTranslations } from 'next-intl';
import { AlertCircle, ArrowRight, MessageSquareQuote, PenLine } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { AI_FRAME_STYLE, AI_INNER_STYLE, AICardFooter, BusyNotice, RateLimitNotice } from './AICardElements';
import { useAiErrorStatus } from './useAiErrorStatus';
import type { ResumeExposeIa } from '@/lib/ai-schemas';

/** Ce que page.tsx lit de l'exposé d'un dossier ; null quand la base n'en a pas. */
export interface ExposeDossier {
  /** Résumé déjà écrit dans la langue de la page et à jour, sinon null. */
  resume: string | null;
  /** Texte déposé d'où vient l'exposé, pour le lien du pied de carte. */
  texteUid: string | null;
}

const CYAN = '#06B6D4';

/** Lit l'objet JSON rendu par la route ; null s'il est illisible ou vide. */
function lireExpose(texte: string | null): ResumeExposeIa | null {
  if (!texte) return null;
  try {
    const objet = JSON.parse(texte) as ResumeExposeIa;
    if (!Array.isArray(objet?.intentions)) return null;
    return objet.probleme || objet.intentions.length > 0 ? objet : null;
  } catch {
    return null;
  }
}

/** Ligne fixe du site, écrite par nous et non par l'IA : qui parle dans cette carte. */
function RappelAuteur() {
  const t = useTranslations('resumeIA');
  return (
    <p
      className="text-muted-foreground border-b border-border/60 pb-3 mb-4"
      style={{ fontSize: '0.75rem', lineHeight: 1.5 }}
    >
      {t('exposeRappel')}
    </p>
  );
}

/** Contenu de la carte pendant l'attente. */
function Attente() {
  const t = useTranslations('resumeIA');
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2.5">
        <div className="h-4 w-4 rounded-full border-2 border-t-transparent animate-spin shrink-0" style={{ borderColor: CYAN, borderTopColor: 'transparent' }} />
        <span className="text-sm" style={{ color: '#0891B2' }}>{t('exposeLoading')}</span>
      </div>
      <div className="space-y-2.5">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
        <Skeleton className="h-4 w-3/5" />
      </div>
      <div className="space-y-2.5">
        <Skeleton className="h-4 w-36" />
        {[0, 1].map(i => (
          <div key={i} className="flex items-center gap-3">
            <Skeleton className="h-5 w-5 rounded-full shrink-0" />
            <Skeleton className="h-4" style={{ width: `${80 - i * 12}%` }} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Coquille du squelette de page (`DossierBodySkeleton`) : la carte en attente, rappel et
 *  pied compris, pour que le basculement vers la vraie carte ne déplace rien. */
export function ExposeCoquille() {
  return (
    <div style={AI_FRAME_STYLE}>
      <div style={{ ...AI_INNER_STYLE, padding: '20px 24px' }}>
        <RappelAuteur />
        <Attente />
        <AICardFooter><Skeleton className="h-4 w-56 max-w-full" /></AICardFooter>
      </div>
    </div>
  );
}

/**
 * Affiche le résumé de l'exposé, ou le demande à la route quand la page n'en apporte
 * pas. Sans exposé en base, ou quand la route répond que l'exposé n'existe pas (400),
 * une phrase d'absence. `source` est la ligne « Source : <texte déposé> » composée par
 * ResumeIAClient.
 */
export default function ExposeSection({ dossierUid, expose, source, askAIPrompt }: {
  dossierUid: string;
  expose: ExposeDossier | null;
  source?: React.ReactNode;
  /** Question à poser aux IA externes ; null sans lien officiel. */
  askAIPrompt?: string | null;
}) {
  const locale = useLocale();
  const t = useTranslations('resumeIA');
  const [resume, setResume] = useState(() => lireExpose(expose?.resume ?? null));
  // Réponse 200 dont le corps ne se lit pas : sans ce cas, la carte garderait son
  // squelette sans message ni bouton.
  const [illisible, setIllisible] = useState(false);
  const { customFetch, errorKind, rateLimitResetMs, busyUntilMs, handleCompletionError } = useAiErrorStatus();

  const { complete } = useCompletion({
    api: '/api/resume-expose',
    fetch: customFetch,
    onError: handleCompletionError,
    onFinish: (_prompt, texte) => {
      const lu = lireExpose(texte);
      if (lu) setResume(lu);
      else setIllisible(true);
    },
  });

  const demander = () => {
    setIllisible(false);
    complete(JSON.stringify({ dossier_uid: dossierUid, locale }));
  };

  // Une seule demande par affichage : le mode strict de React rejoue l'effet en développement.
  const demande = useRef(false);
  useEffect(() => {
    if (!expose || resume || demande.current) return;
    demande.current = true;
    demander();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- au montage seulement, les relances passent par Réessayer
  }, []);

  if (!expose || errorKind === 'unavailable') {
    return <p className="text-sm text-muted-foreground">{t('noExposeData')}</p>;
  }

  const enPanne = illisible || (errorKind && errorKind !== 'rate-limit' && errorKind !== 'busy');

  return (
    <div style={AI_FRAME_STYLE}>
      <div style={{ ...AI_INNER_STYLE, padding: '20px 24px' }}>
        <RappelAuteur />

        {errorKind === 'rate-limit' && <RateLimitNotice resetMs={rateLimitResetMs} askAIPrompt={askAIPrompt} />}
        {errorKind === 'busy' && busyUntilMs && <BusyNotice untilMs={busyUntilMs} onRetry={demander} />}
        {enPanne && (
          <div className="flex items-start gap-3 text-sm">
            <span className="flex items-start gap-1.5" style={{ color: '#B91C1C' }}>
              <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
              <span>{errorKind === 'quota' ? t('generationQuotaExceeded')
                : errorKind === 'disabled' ? t('generationDisabledHere')
                : errorKind === 'challenge' ? t('generationChallenge') : t('generationFailed')}</span>
            </span>
            {errorKind !== 'quota' && errorKind !== 'disabled' && (
              <button
                type="button"
                onClick={errorKind === 'challenge' ? () => window.location.reload() : demander}
                className="text-xs leading-5 text-primary hover:underline shrink-0"
              >
                {errorKind === 'challenge' ? t('reloadPage') : t('retry')}
              </button>
            )}
          </div>
        )}

        {!resume && !errorKind && !illisible && <Attente />}

        {/* Champs rendus en texte nu, sans passe markdown, comme le résumé de loi. */}
        {resume && (
          <div className={`space-y-6 ${expose.resume ? '' : 'fade-slide-in'}`}>
            {resume.probleme && (
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground mb-3">
                  <MessageSquareQuote className="h-4 w-4 shrink-0" style={{ color: CYAN }} />
                  {t('exposeProbleme')}
                </h3>
                <p className="text-sm text-foreground" style={{ lineHeight: 1.7 }}>{resume.probleme}</p>
              </div>
            )}
            {resume.intentions.length > 0 && (
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground mb-3">
                  <PenLine className="h-4 w-4 shrink-0" style={{ color: CYAN }} />
                  {t('exposeIntentions')}
                </h3>
                {/* Une flèche et non la coche du résumé de loi : rien n'est encore fait. */}
                <ul className="space-y-2.5">
                  {resume.intentions.map((intention, i) => (
                    <li key={i} className="flex items-start gap-3 text-sm">
                      <span
                        aria-hidden
                        className="flex items-center justify-center rounded-full shrink-0 mt-0.5"
                        style={{ width: '20px', height: '20px', backgroundColor: 'rgba(6,182,212,0.12)' }}
                      >
                        <ArrowRight className="h-3 w-3" style={{ color: CYAN }} strokeWidth={3} />
                      </span>
                      <span className="text-foreground" style={{ lineHeight: 1.55 }}>{intention}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        <AICardFooter>{source}</AICardFooter>
      </div>
    </div>
  );
}

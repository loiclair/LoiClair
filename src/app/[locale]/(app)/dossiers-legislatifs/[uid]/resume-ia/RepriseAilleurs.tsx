// Server Component : carte posée juste au-dessus de la section « Le résumé » quand le
// dossier a été repris par un autre (par exemple un texte retiré puis redéposé, LOI-94). Rendue par
// `DossierBody` (page.tsx) et passée à `ResumeIAClient` par `encartAvantResume`.
// Entrée : l'uid du dossier repreneur, lu dans `fusion_dossier` par la page.

import { ArrowRight, Info } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';

/** Dit au lecteur que l'examen du texte continue ailleurs, et l'y mène. La pastille
 *  du hero dit la même chose en une ligne ; cette carte la rend visible au moment où
 *  le lecteur commence à lire. */
export default async function RepriseAilleurs({ locale, repriseDans }: { locale: string; repriseDans: string }) {
  const t = await getTranslations({ locale, namespace: 'resumeIA' });
  return (
    <aside
      className="rounded-xl border border-border bg-card"
      style={{ padding: '0.875rem 1rem', marginTop: '1.25rem' }}
    >
      <p className="flex items-start gap-2 font-medium text-foreground" style={{ fontSize: '0.9375rem', lineHeight: 1.4, margin: 0 }}>
        <Info className="h-4 w-4 shrink-0 text-primary" style={{ marginTop: '0.15rem' }} aria-hidden />
        {t('repriseCarteTitre')}
      </p>
      <p className="text-muted-foreground" style={{ fontSize: '0.875rem', lineHeight: 1.5, margin: '0.375rem 0 0 1.5rem' }}>
        {t('repriseCarteTexte')}
      </p>
      <Link
        href={`/dossiers-legislatifs/${repriseDans}/resume-ia`}
        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
        style={{ fontSize: '0.875rem', margin: '0.5rem 0 0 1.5rem' }}
      >
        {t('repriseCarteLien')}
        <ArrowRight className="h-3.5 w-3.5" aria-hidden />
      </Link>
    </aside>
  );
}

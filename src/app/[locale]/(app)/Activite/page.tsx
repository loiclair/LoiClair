// Page `/Activite` : classement d'activité des parlementaires depuis le début de leur
// mandat. Server Component statique, régénéré après chaque run de nuit ; le corps est
// partagé avec `/Activite/[annee]` (`ActiviteContenu`), qui classe une seule année.
// Rafraîchie chaque nuit par /api/revalidate ; la minuterie n'est qu'un filet. Il est
// de 24 h et non de 48 comme les autres pages nocturnes : la fiche élu affiche les mêmes
// jours actifs et le même score, garde elle aussi un filet de 24 h, et un filet de 48 h
// ici a fait afficher aux deux pages des jours actifs différents.
export const revalidate = 86400;
export const dynamic = 'force-static';

import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { Metadata } from 'next';
import { buildAlternates, buildOpenGraph } from '@/lib/og-metadata';
import { getActiviteAnnees } from '@/lib/activite-queries';
import { ActiviteContenu } from './ActiviteContenu';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'answerActivite' });
  const title = t('pageMetaTitle');
  const description = t('pageMetaDesc');
  return {
    title,
    description,
    alternates: buildAlternates(locale, '/Activite'),
    openGraph: buildOpenGraph(locale, '/Activite', title, description),
  };
}

export default async function ActivitePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const annees = await getActiviteAnnees();
  return <ActiviteContenu locale={locale} annee={null} annees={annees} />;
}

// Page `/Activite/[annee]` : classement d'activité des parlementaires sur une année
// civile (D-376), lu dans `activite_elus_annee_mv`. Même corps que `/Activite`
// (`ActiviteContenu`), même régime de cache : figée, marquée par `/api/revalidate` à la
// fin du run de nuit, minuterie de 24 h en filet. Les années viennent de la vue
// (`getActiviteAnnees`) : générées au build, et l'année qui commence se rend à sa
// première visite (`dynamicParams`). Une année hors de la vue rend 404.
export const revalidate = 86400;
export const dynamic = 'force-static';
export const dynamicParams = true;

import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { Metadata } from 'next';
import { routing } from '@/i18n/routing';
import { buildAlternates, buildOpenGraph } from '@/lib/og-metadata';
import { getActiviteAnnees } from '@/lib/activite-queries';
import { ActiviteContenu } from '../ActiviteContenu';

type Params = { params: Promise<{ locale: string; annee: string }> };

export async function generateStaticParams() {
  const annees = await getActiviteAnnees();
  return routing.locales.flatMap((locale) => annees.map(({ annee }) => ({ locale, annee: String(annee) })));
}

/** L'année de l'adresse si la vue la connaît, sinon null. Quatre chiffres exigés :
 *  `Number('2025.0')` vaudrait 2025 et ferait deux adresses pour une même page. */
async function anneeConnue(segment: string) {
  if (!/^\d{4}$/.test(segment)) return { annee: null, annees: [] };
  const annees = await getActiviteAnnees();
  const annee = Number(segment);
  return { annee: annees.some((a) => a.annee === annee) ? annee : null, annees };
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { locale, annee: segment } = await params;
  setRequestLocale(locale);
  const { annee } = await anneeConnue(segment);
  if (annee === null) return {};
  const t = await getTranslations({ locale, namespace: 'answerActivite' });
  const title = t('pageMetaTitleAnnee', { annee: String(annee) });
  const description = t('pageMetaDescAnnee', { annee: String(annee) });
  const chemin = `/Activite/${annee}`;
  return {
    title,
    description,
    alternates: buildAlternates(locale, chemin),
    openGraph: buildOpenGraph(locale, chemin, title, description),
  };
}

export default async function ActiviteAnneePage({ params }: Params) {
  const { locale, annee: segment } = await params;
  setRequestLocale(locale);
  const { annee, annees } = await anneeConnue(segment);
  if (annee === null) notFound();
  return <ActiviteContenu locale={locale} annee={annee} annees={annees} />;
}

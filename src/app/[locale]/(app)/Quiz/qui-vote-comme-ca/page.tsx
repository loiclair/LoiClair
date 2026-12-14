// Page du quiz « Qui vote comme ça ? » : profils de vote et manches construits côté
// serveur (`lireQuizQuiVote`), joués par `QuiVoteClient`. Statique, rafraîchie chaque
// nuit par /api/revalidate pour suivre les nouveaux scrutins ; les 48 h ne sont qu'un filet.
export const revalidate = 172800;
export const dynamic = 'force-static';

import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { Metadata } from 'next';
import { buildAlternates, buildOpenGraph } from '@/lib/og-metadata';
import { lireQuizQuiVote } from '@/lib/quiz-qui-vote-queries';
import { QUIZ_QUI_VOTE_EMPREINTE } from '@/lib/quiz-qui-vote-reserve';
import QuiVoteClient from './QuiVoteClient';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'quizQuiVote' });
  const title = t('pageMetaTitle');
  const description = t('pageMetaDesc');
  return {
    title,
    description,
    alternates: buildAlternates(locale, '/Quiz/qui-vote-comme-ca'),
    openGraph: buildOpenGraph(locale, '/Quiz/qui-vote-comme-ca', title, description),
  };
}

export default async function QuizQuiVotePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { profils, manches, groupes } = await lireQuizQuiVote();

  return (
    <div className="py-6">
      <QuiVoteClient profils={profils} manches={manches} groupes={groupes} empreinte={QUIZ_QUI_VOTE_EMPREINTE} />
    </div>
  );
}

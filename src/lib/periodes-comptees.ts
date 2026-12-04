// Les périodes sur lesquelles portent les chiffres d'un élu à jours écartés, en toutes
// lettres : « du 18 juillet au 23 décembre 2024, puis depuis le 13 novembre 2025 ». Lues
// dans la colonne `periodes_comptees` des vues d'activité. Serveur uniquement : fiche
// élu, /Activite, bilan annuel et route de la comparaison, qui passent la phrase prête
// à leurs composants.

import { getTranslations } from 'next-intl/server';
import { formatJourNu } from '@/lib/jour-paris';

/** Une ligne de `periodes_comptees` : dates au jour, `fin` incluse, null si la période court. */
export type PeriodeComptee = { debut: string; fin: string | null };

/**
 * Le formateur des périodes pour une langue ; `null` sans période (élu sans jour écarté,
 * ou vue ou bilan antérieurs à la colonne). `mois` abrégé pour les infobulles.
 */
export async function formateurPeriodes(locale: string) {
  const t = await getTranslations({ locale, namespace: 'periodesComptees' });
  return (periodes: PeriodeComptee[] | null | undefined, mois: 'long' | 'short' = 'long'): string | null => {
    if (!periodes?.length) return null;
    const dire = (jour: string, avecAnnee: boolean) => {
      const texte = formatJourNu(jour, locale === 'en' ? 'en-GB' : 'fr-FR', {
        day: 'numeric', month: mois, ...(avecAnnee ? { year: 'numeric' as const } : {}),
      });
      // `Intl` rend « 1 mars », le français écrit « 1er mars ».
      return locale === 'en' ? texte : texte.replace(/^1 /, '1er ');
    };
    return periodes
      .map(({ debut, fin }) => fin === null
        ? t('depuis', { date: dire(debut, true) })
        // Un jour isolé ne se dit pas « du 5 au 5 mars ».
        : fin === debut ? t('le', { date: dire(debut, true) })
        // L'année ne se répète pas quand la période commence et finit dans la même.
        : t('duAu', { debut: dire(debut, debut.slice(0, 4) !== fin.slice(0, 4)), fin: dire(fin, true) }))
      .reduce((avant, apres) => t('puis', { avant, apres }));
  };
}

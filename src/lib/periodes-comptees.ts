// Les périodes sur lesquelles portent les chiffres d'un élu à jours écartés, en toutes
// lettres : « du 18 juillet au 23 décembre 2024, puis depuis le 13 novembre 2025 ». Lues
// dans la colonne `periodes_comptees` des vues d'activité. Serveur uniquement : fiche
// élu, /Activite, bilan annuel et route de la comparaison, qui passent la phrase prête
// à leurs composants. Dit aussi vers quel jour un élu hors classement faute de durée
// pourra être classé (fiche élu seule).

import { getTranslations } from 'next-intl/server';
import { aujourdhuiAParisIso, formatJourNu } from '@/lib/jour-paris';
import { SEUIL_JOURS_CLASSEMENT } from '@/lib/mcp/codes';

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

/**
 * Le jour, en toutes lettres, vers lequel un élu hors classement faute de durée atteindra
 * les `SEUIL_JOURS_CLASSEMENT` jours comptés s'il continue de siéger : aujourd'hui plus
 * les jours manquants. « Vers » parce que `joursActifs` date du dernier rafraîchissement
 * de la vue, qui peut être celui de la veille. `null` au-delà du seuil, et quand aucune
 * période comptée ne court : les jours ne s'accumulent pas (parlementaire au
 * Gouvernement qui garde encore son siège).
 */
export function direClassementPossible(
  locale: string,
  joursActifs: number,
  periodes: PeriodeComptee[] | null | undefined,
): string | null {
  if (joursActifs >= SEUIL_JOURS_CLASSEMENT) return null;
  if (periodes && !periodes.some((p) => p.fin === null)) return null;
  const jour = new Date(aujourdhuiAParisIso());
  jour.setUTCDate(jour.getUTCDate() + SEUIL_JOURS_CLASSEMENT - joursActifs);
  const texte = formatJourNu(jour.toISOString(), locale === 'en' ? 'en-GB' : 'fr-FR', {
    day: 'numeric', month: 'long', year: 'numeric',
  });
  return locale === 'en' ? texte : texte.replace(/^1 /, '1er ');
}

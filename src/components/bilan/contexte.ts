// Ce que la page du bilan et sa route d'images lisent avant de dessiner une carte : le
// bilan figé, la suite de cartes, les deux traducteurs, les dates comptées et le contour
// du département.
// Serveur uniquement. Appelé par `les-elus/[uid]/[annee]/page.tsx` et `api/og/bilan`.

import { getTranslations } from 'next-intl/server';
import {
  accrocheDuBilan,
  cartesDuBilan,
  genreElu,
  getBilan,
  getDernierBilan,
  type Bilan,
  type CarteBilan,
} from '@/lib/bilan-annuel';
import { contourDepartement, type ContourDepartement } from '@/lib/contour-departement';
import { formateurPeriodes } from '@/lib/periodes-comptees';
import { estUidElu } from '@/lib/uid-fiches';
import { LOGOS } from '@/lib/logos-groupes';
import type { TraducteurBilan } from './BilanCarte';

export type ContexteBilan = {
  bilan: Bilan;
  cartes: CarteBilan[];
  t: TraducteurBilan;
  tThemes: (cle: string) => string;
  contour: ContourDepartement | null;
  /** Les périodes comptées de l'année en toutes lettres, chez un élu à jours écartés. */
  periodes: string | null;
};

/** Adresse du logo du groupe (`public/images/groupes/`), ou null sans logo. */
export function logoGroupeChemin(groupeUid: string | null | undefined): string | null {
  const ext = groupeUid ? LOGOS[groupeUid] : undefined;
  return groupeUid && ext ? `/images/groupes/${groupeUid}.${ext}` : null;
}

/** L'année d'une adresse, quatre chiffres exigés (comme `/Activite/[annee]`), ou null. */
export function anneeDeSegment(segment: string): number | null {
  return /^\d{4}$/.test(segment) ? Number(segment) : null;
}

/**
 * Le contexte d'un bilan, ou `null` quand il n'y a rien à montrer : uid ou année mal
 * formés, ou élu sans bilan cette année. Lève sur panne de base (D-136).
 */
export async function chargerContexteBilan(uid: string, annee: number | null, locale: string): Promise<ContexteBilan | null> {
  if (!estUidElu(uid) || annee == null) return null;
  const bilan = await getBilan(uid, annee);
  if (!bilan) return null;
  const [t, tThemes, contour, direPeriodes] = await Promise.all([
    getTranslations({ locale, namespace: 'bilan' }),
    getTranslations({ locale, namespace: 'themesDossiers' }),
    contourDepartement(bilan.donnees.elu.num_departement),
    formateurPeriodes(locale),
  ]);
  return {
    bilan,
    cartes: cartesDuBilan(bilan.donnees),
    // Les clés sont construites (`fonction.${…}`) : le traducteur typé de next-intl ne
    // les accepte pas telles quelles. Une clé absente se voit sur la carte, et la parité
    // des deux catalogues se vérifie avant chaque commit.
    t: t as unknown as TraducteurBilan,
    tThemes: tThemes as unknown as (cle: string) => string,
    contour,
    periodes: direPeriodes(bilan.donnees.activite?.periodes_comptees),
  };
}

/** L'encart « Mon année N au Parlement » de la fiche élu, prêt à afficher. */
export type EncartBilan = { annee: number; titre: string; accroche: string; cta: string };

/**
 * L'encart de la fiche d'un élu en exercice, traduit ici pour que le namespace `bilan`
 * ne parte pas au client : son dernier bilan, et une accroche (son palier au
 * classement, sa force, ou une phrase neutre ; jamais un rang, Alex 2026-12-01). `null` sans bilan.
 * Appelé par `les-elus/[uid]/page.tsx`, qui l'écarte ensuite pour un ancien élu.
 */
export async function chargerEncartBilan(uid: string, locale: string): Promise<EncartBilan | null> {
  const bilan = await getDernierBilan(uid);
  if (!bilan) return null;
  const t = (await getTranslations({ locale, namespace: 'bilan' })) as unknown as TraducteurBilan;
  const elus = t('chambreElus', { chambre: bilan.chambre });
  const a = accrocheDuBilan(bilan.donnees);
  const accroche =
    a.type === 'classement' ? t('encartClassement', { palier: a.palier, elus, genre: genreElu(bilan.donnees) })
    : a.type === 'force' ? t('encartForce', { fonction: t(`fonction.${a.fonction}`) })
    : t('encartNeutre');
  return { annee: bilan.annee, titre: t('encartTitre', { annee: bilan.annee }), accroche, cta: t('encartCta') };
}

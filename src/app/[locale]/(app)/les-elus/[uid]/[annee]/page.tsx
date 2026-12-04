// Page `/les-elus/[uid]/[annee]` : « Mon année N au Parlement », le bilan annuel figé d'un
// parlementaire en cartes à partager (LOI-96). Données : `bilans_annuels` (gel manuel,
// `pipeline/figer_bilan_annuel.py`), cartes : `lib/bilan-annuel.ts`, dessin :
// `components/bilan/BilanCarte.tsx`, lecteur : `BilanLecteur.tsx`.
//
// Les cartes reproduisent le portrait officiel de l'élu, en production comme ailleurs
// (D-381). 404 pour un élu sans bilan cette année.
//
// Figée et rendue à la première visite (`generateStaticParams` vide), comme la fiche élu.
// Sous `force-static`, la langue passe explicitement (ARCHITECTURE.md §Internationalisation).
export const revalidate = 86400;
export const dynamic = 'force-static';
export const dynamicParams = true;

import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import type { Metadata } from 'next';
import { Link } from '@/i18n/navigation';
import { buildAlternates, buildOpenGraph, ogImageBilanUrl } from '@/lib/og-metadata';
import { buildShareUrl } from '@/lib/share-url';
import { photoElu } from '@/lib/photo-elu';
import { BilanCarte, CadreCarte, formatDateGel, identite } from '@/components/bilan/BilanCarte';
import { anneeDeSegment, chargerContexteBilan, logoGroupeChemin } from '@/components/bilan/contexte';
import BilanLecteur from './BilanLecteur';

type Params = { params: Promise<{ locale: string; uid: string; annee: string }> };

export function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { locale, uid, annee } = await params;
  setRequestLocale(locale);
  const ctx = await chargerContexteBilan(uid, anneeDeSegment(annee), locale);
  if (!ctx) return {};
  const { nom } = identite(ctx.bilan, ctx.t);
  const title = ctx.t('metaTitre', { nom, annee: ctx.bilan.annee });
  const description = ctx.t('metaDescription', { nom, annee: ctx.bilan.annee, chambre: ctx.bilan.chambre });
  const chemin = `/les-elus/${uid}/${ctx.bilan.annee}`;
  return {
    title,
    description,
    alternates: buildAlternates(locale, chemin),
    openGraph: buildOpenGraph(locale, chemin, title, description, ogImageBilanUrl(locale, uid, ctx.bilan.annee, ctx.bilan.figeLe)),
  };
}

export default async function BilanAnnuelPage({ params }: Params) {
  const { locale, uid, annee: segment } = await params;
  setRequestLocale(locale);
  const ctx = await chargerContexteBilan(uid, anneeDeSegment(segment), locale);
  if (!ctx) notFound();

  const { bilan, cartes, t, tThemes, contour, periodes } = ctx;
  const id = identite(bilan, t);
  const photo = photoElu({ uid, url_profil_officiel: bilan.donnees.elu.url_profil_officiel })?.url ?? null;
  const date = formatDateGel(bilan.figeLe, locale);
  const cartesLecteur = cartes.map((carte) => ({
    type: carte.type,
    noeud: (
      <CadreCarte>
        <BilanCarte carte={carte} bilan={bilan} locale={locale} t={t} tThemes={tThemes} u="1cqw" format="story" photo={photo} contour={contour} periodes={periodes} lienFiche={`/${locale}/les-elus/${uid}`} logoGroupe={logoGroupeChemin(bilan.donnees.elu.groupe?.uid)} />
      </CadreCarte>
    ),
    image: ogImageBilanUrl(locale, uid, bilan.annee, bilan.figeLe, { carte: carte.type, format: 'story', base: '' }),
  }));

  // Pas de bandeau : la page est le lecteur (retour d'Alex du 2026-12-01). Le titre reste
  // pour les lecteurs d'écran et le référencement, masqué à l'écran.
  return (
    // Le paquet centré dans la hauteur de l'écran, sous l'en-tête du site (environ 76 px) :
    // le blanc se partage entre haut et bas au lieu de s'accumuler sous le paquet, la page
    // étant plus courte que l'écran et le pied poussé en bas (retours d'Alex du 2026-12-02).
    // Le `marginBottom` négatif annule les 8 rem que `(app)/layout.tsx` laisse sous toutes
    // les pages avant le pied.
    <div style={{ maxWidth: '1100px', margin: '0 auto -8rem', padding: '24px 16px', minHeight: 'calc(100vh - 76px)', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
      <h1 style={{ position: 'absolute', width: '1px', height: '1px', padding: 0, margin: '-1px', overflow: 'hidden', clip: 'rect(0, 0, 0, 0)', whiteSpace: 'nowrap', border: 0 }}>
        {`${t('pageTitre', { annee: bilan.annee })} · ${id.nom}`}
      </h1>
      <BilanLecteur
        cartes={cartesLecteur}
        nomFichier={`loiclair-${bilan.annee}-${uid}`}
        shareUrl={buildShareUrl(locale, `/les-elus/${uid}/${bilan.annee}`)}
        messagePartage={t('messagePartage', { annee: bilan.annee })}
        fiche={`/les-elus/${uid}`}
        libelles={{
          toutTelecharger: t('toutTelecharger', { n: cartes.length }),
          lienPartage: t('lienPartage'),
          precedente: t('precedente'),
          suivante: t('suivante'),
          carteNumero: t('carteNumero', { i: '{i}', n: cartes.length }),
          aideMobile: t('aideMobile'),
          erreurImage: t('erreurImage'),
          lancer: t('lancer'),
          revoir: t('revoir'),
          retour: t('retour'),
        }}
      />
      {/* Une ligne discrète, à distance de la carte (retour d'Alex du 2026-12-01). */}
      <p style={{ margin: '16px auto 0', maxWidth: '560px', textAlign: 'center', fontSize: '0.8125rem', lineHeight: 1.5, color: 'var(--muted-foreground)' }}>
        {t('dateGel', { date })}
        {' · '}
        <Link href="/Activite" prefetch={false} style={{ color: 'inherit', textDecoration: 'underline', textUnderlineOffset: '2px' }}>{t('lienActivite')}</Link>
        {' · '}
        <Link href={`/les-elus/${uid}`} prefetch={false} style={{ color: 'inherit', textDecoration: 'underline', textUnderlineOffset: '2px' }}>{t('lienFiche')}</Link>
      </p>
    </div>
  );
}

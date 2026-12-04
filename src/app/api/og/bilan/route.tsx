// Images du bilan annuel d'un élu (LOI-96) :
// `/api/og/bilan?uid=PA…&annee=2026&carte=recap&format=story|feed|lien&locale=fr|en`.
//   - `story` (1080 × 1920) et `feed` (1080 × 1350) : une carte, telle que la page la montre,
//     à partager ou télécharger (boutons de `BilanLecteur`).
//   - `lien` (1200 × 630) : l'aperçu de lien, image Open Graph de la page (`ogImageBilanUrl`),
//     une exception de plus à l'image commune du site (D-302, D-378).
//
// Chaque paramètre est validé : uid et année contre `bilans_annuels`, carte contre la suite
// de cartes de cet élu, format et langue contre leurs listes. Aucun texte de l'URL n'entre
// dans l'image. 404 pour un élu sans bilan cette année.
//
// Le portrait officiel est lu ici et passé en data URL : Satori ne sait pas retomber sur
// les initiales quand une chambre n'a pas encore publié le portrait. C'est une reproduction,
// que les mentions légales des chambres soumettent à leur accord (`photo-elu.ts`) : choix
// d'Alex de la faire sans attendre (D-381).

import type { NextRequest } from 'next/server';
import { ImageResponse } from 'next/og';
import { polices } from '@/lib/og-polices';
import { CACHE_OG_VOTE } from '@/lib/og-vote';
import { photoElu } from '@/lib/photo-elu';
import type { TypeCarte } from '@/lib/bilan-annuel';
import { BilanApercu, BilanCarte, type FormatCarte } from '@/components/bilan/BilanCarte';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { anneeDeSegment, chargerContexteBilan, logoGroupeChemin } from '@/components/bilan/contexte';

export const dynamic = 'force-dynamic';

const TAILLES = {
  story: { width: 1080, height: 1920 },
  feed: { width: 1080, height: 1350 },
  lien: { width: 1200, height: 630 },
} as const;

/** Le portrait en data URL, ou null (pas de portrait publié, chambre injoignable). */
async function portrait(uid: string, url_profil_officiel: string | null): Promise<string | null> {
  const photo = photoElu({ uid, url_profil_officiel });
  if (!photo) return null;
  try {
    const reponse = await fetch(photo.url, { signal: AbortSignal.timeout(5000) });
    const type = reponse.headers.get('content-type') ?? '';
    if (!reponse.ok || !type.startsWith('image/')) return null;
    return `data:${type};base64,${Buffer.from(await reponse.arrayBuffer()).toString('base64')}`;
  } catch {
    return null;
  }
}

const TYPES_IMAGE: Record<string, string> = { png: 'image/png', svg: 'image/svg+xml', jpg: 'image/jpeg', jpeg: 'image/jpeg' };

/** Le logo du groupe en data URL, lu dans `public/`. Satori ne lit pas le webp : un logo
 *  dans ce format est laissé de côté sur l'image (il reste sur la page). */
async function logoGroupe(groupeUid: string | null | undefined): Promise<string | null> {
  const chemin = logoGroupeChemin(groupeUid);
  const type = chemin ? TYPES_IMAGE[chemin.split('.').pop() ?? ''] : undefined;
  if (!chemin || !type) return null;
  try {
    const contenu = await readFile(join(process.cwd(), 'public', chemin));
    return `data:${type};base64,${contenu.toString('base64')}`;
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const params = new URL(request.url).searchParams;
  const locale = params.get('locale') === 'en' ? 'en' : 'fr';
  const format = params.get('format') ?? 'story';
  if (!(format in TAILLES)) return new Response(null, { status: 404 });

  const ctx = await chargerContexteBilan((params.get('uid') ?? '').trim(), anneeDeSegment(params.get('annee') ?? ''), locale);
  if (!ctx) return new Response(null, { status: 404 });

  const carte = format === 'lien' ? null : ctx.cartes.find((c) => c.type === (params.get('carte') as TypeCarte));
  if (format !== 'lien' && !carte) return new Response(null, { status: 404 });

  const taille = TAILLES[format as keyof typeof TAILLES];
  const u = taille.width / 100;
  const base = {
    bilan: ctx.bilan,
    locale,
    t: ctx.t,
    tThemes: ctx.tThemes,
    u,
    photo: await portrait(ctx.bilan.uid, ctx.bilan.donnees.elu.url_profil_officiel),
    contour: ctx.contour,
    periodes: ctx.periodes,
    logoGroupe: await logoGroupe(ctx.bilan.donnees.elu.groupe?.uid),
  };
  return new ImageResponse(
    carte ? <BilanCarte {...base} format={format as FormatCarte} carte={carte} /> : <BilanApercu x={base} cartes={ctx.cartes} />,
    { ...taille, fonts: await polices(), headers: { 'Cache-Control': CACHE_OG_VOTE } },
  );
}

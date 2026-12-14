// src/app/api/dossiers/[uid]/amendements/textes/route.ts
// Le début de l'exposé des motifs de chaque amendement adopté d'un dossier,
// `{ textes: { [uid]: début } }`, pour la recherche de la carte « Amendements adoptés
// par auteur » (`RechercheAmendements`), qui l'appelle à la première frappe dans son
// champ. Un amendement sans exposé n'y figure pas.
//
// À part de la liste (`../route.ts`) : le panneau de ceux qui ne cherchent pas n'a pas
// à porter ce texte, environ 1 Mo pour la loi de finances, quelques Ko ailleurs. Le
// début seul (`debutExpose`, 300 caractères), comme l'index de la page Textes : il dit
// le sujet, là où le dispositif d'une suppression ne dit que « Supprimer ces alinéas ».
//
// Même garde et même cache que la route sœur : forme de l'uid, redirection d'une
// adresse avec paramètres, 24 h au CDN, erreur sans cache.

import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { debutExpose, LONGUEUR_EXPOSE } from '@/lib/search/amendement-format';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Même motif que la route sœur (`../route.ts`).
const DOSSIER_UID = /^D(LR|SN)[A-Z0-9]{1,40}$/;

export async function GET(request: Request, { params }: { params: Promise<{ uid: string }> }) {
  const { uid } = await params;
  if (!DOSSIER_UID.test(uid)) {
    return NextResponse.json({ error: 'invalidBody' }, { status: 400 });
  }
  // Voir la route sœur : sans paramètre lu, chaque `?x=…` serait une clé de cache du
  // CDN et une lecture en base ; `Location` reste relatif.
  const adresse = new URL(request.url);
  if (adresse.search) {
    return new NextResponse(null, {
      status: 308,
      headers: {
        Location: adresse.pathname,
        'Cache-Control': 'public, max-age=0, s-maxage=86400',
      },
    });
  }
  try {
    // Un caractère de plus que ce qui est gardé : `debutExpose` sait ainsi si l'exposé
    // continue, et le coupe alors au dernier blanc.
    const lignes = await sql<{ uid: string; expose: string }[]>`
      select uid, left(expose, ${LONGUEUR_EXPOSE + 1}) as expose
      from amendements
      -- Adoptés seuls, comme la liste : la table porte aussi les rejetés par scrutin public.
      where dossier_uid = ${uid} and sort = 'adopte' and expose is not null
      order by uid`;
    const textes: Record<string, string> = {};
    for (const l of lignes) {
      const debut = debutExpose(l.expose);
      if (debut) textes[l.uid] = debut;
    }
    const res = NextResponse.json({ textes });
    res.headers.set('Cache-Control', 'public, max-age=0, s-maxage=86400, stale-while-revalidate=86400');
    return res;
  } catch (e) {
    // Sans en-tête de cache : une erreur ne doit pas rester 24 h au CDN.
    console.error('[dossiers/amendements/textes]', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'serverError' }, { status: 503 });
  }
}

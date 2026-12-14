// Fiche d'un élu pour l'app iOS (LOI-138) : `GET /api/app/v1/elus/[uid]?locale=fr|en`.
// La lecture vit dans `lib/app-api/elu.ts`. Mêmes codes d'erreur et même cache CDN que
// la route sœur des dossiers.

import { NextRequest, NextResponse } from 'next/server';
import { chargerEluApp, type EluApp } from '@/lib/app-api/elu';
import { langueApp, CACHE_APP } from '@/lib/app-api/commun';
import { estUidElu } from '@/lib/uid-fiches';

export const runtime = 'nodejs';

export async function GET(req: NextRequest, { params }: { params: Promise<{ uid: string }> }) {
  const { uid } = await params;
  const locale = langueApp(req);
  if (!estUidElu(uid) || !locale) {
    return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
  }

  let fiche: EluApp | null;
  try {
    fiche = await chargerEluApp(uid, locale);
  } catch (e) {
    console.error('[app/elus]', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'db_unavailable' }, { status: 503 });
  }
  if (!fiche) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  const res = NextResponse.json(fiche);
  res.headers.set('Cache-Control', CACHE_APP);
  return res;
}

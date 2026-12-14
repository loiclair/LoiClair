// Fiche d'un dossier pour l'app iOS (LOI-138) : `GET /api/app/v1/dossiers/[uid]?locale=fr|en`.
// La lecture vit dans `lib/app-api/dossier.ts`. Une erreur rend un code, jamais une phrase
// (`invalid_request`, `not_found`, `db_unavailable`). La réponse est la même pour tous :
// le CDN la garde une journée, et la purge de nuit (`purge-cloudflare.yml`) la renouvelle.

import { NextRequest, NextResponse } from 'next/server';
import { chargerDossierApp, type DossierApp } from '@/lib/app-api/dossier';
import { langueApp, CACHE_APP } from '@/lib/app-api/commun';
import { estUidDossier } from '@/lib/uid-fiches';

export const runtime = 'nodejs';

export async function GET(req: NextRequest, { params }: { params: Promise<{ uid: string }> }) {
  const { uid } = await params;
  const locale = langueApp(req);
  // Valider la forme borne ce qui atteint la base sur une route publique en lecture seule.
  if (!estUidDossier(uid) || !locale) {
    return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
  }

  let fiche: DossierApp | null;
  try {
    fiche = await chargerDossierApp(uid, locale);
  } catch (e) {
    console.error('[app/dossiers]', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'db_unavailable' }, { status: 503 });
  }
  if (!fiche) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  const res = NextResponse.json(fiche);
  res.headers.set('Cache-Control', CACHE_APP);
  return res;
}

// Conventions communes des routes de lecture de l'app iOS (`/api/app/v1/*`, LOI-138).

import type { NextRequest } from 'next/server';

/** Cache des fiches de l'app : une journée au CDN, comme les autres routes de lecture
 *  (`/api/amendements/[uid]`), renouvelée par la purge de nuit. */
export const CACHE_APP = 'public, max-age=0, s-maxage=86400, stale-while-revalidate=86400';

/** Langue demandée par `?locale=`, ou `null` hors des deux langues du site. */
export function langueApp(req: NextRequest): 'fr' | 'en' | null {
  const l = req.nextUrl.searchParams.get('locale');
  return l === 'fr' || l === 'en' ? l : null;
}

// Inscription d'un appareil iOS aux alertes (LOI-138, D-396).
//
//   PUT    { jeton, langue, bac_a_sable?, suivis: [{ type, uid, categories }] }  → remplace tout l'état
//   DELETE { jeton }                                               → efface tout (cascade)
//
// Appelée par l'app à chaque changement de « Mes suivis », et au moins une fois par semaine
// où elle est ouverte (état complet, jamais un delta : une requête perdue se rattrape à la
// suivante), et par « Tout effacer ». Un PUT sans suivi efface l'appareil.
//
// Confidentialité par construction (D-396) : rien d'autre que le jeton APNs, la langue,
// les suivis et le jour. Ni IP (la limite de débit est globale), ni journal du corps, ni
// heure. Une erreur rend un code (`invalid_request`, `rate_limited`,
// `rate_limit_unavailable`, `db_unavailable`).

import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { aujourdhuiAParisIso } from '@/lib/jour-paris';
import { alertesRateLimit, PREFIXE_REDIS, redis } from '@/lib/rate-limit';
import { envoyerAlerteBestEffort } from '@/lib/emails';
import { estUidDossier, estUidElu } from '@/lib/uid-fiches';
import { categoriesDe, type SujetType } from '@/lib/alertes/categories';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Jeton APNs en hexadécimal minuscule. Apple le dit de longueur variable : 32 octets sur
 * un iPhone aujourd'hui, 80 sur le simulateur (constaté le 2026-12-14). */
const JETON = /^[0-9a-f]{64,200}$/;
/** Plafond de suivis par appareil : borne la taille d'une écriture. */
const SUIVIS_MAX = 300;
/** Corps au-delà duquel la requête est refusée sans être lue en JSON (300 suivis ≈ 30 Ko). */
const CORPS_MAX = 64 * 1024;

type Suivi = { type: SujetType; uid: string; categories: string[] };

const refus = (status = 400, error = 'invalid_request') => NextResponse.json({ error }, { status });

/** Lit le corps JSON borné en taille, ou `null` s'il n'est pas lisible. Un `content-length`
 *  annoncé trop grand est refusé avant toute lecture. */
async function corps(req: NextRequest): Promise<Record<string, unknown> | null> {
  if (Number(req.headers.get('content-length') ?? 0) > CORPS_MAX) return null;
  const texte = await req.text();
  if (texte.length > CORPS_MAX) return null;
  try {
    const v: unknown = JSON.parse(texte);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Valide la liste des suivis, ou `null` au premier élément invalide ou en double. */
function lireSuivis(v: unknown): Suivi[] | null {
  if (!Array.isArray(v) || v.length > SUIVIS_MAX) return null;
  const vus = new Set<string>();
  const suivis: Suivi[] = [];
  for (const s of v as unknown[]) {
    if (!s || typeof s !== 'object') return null;
    const { type, uid, categories } = s as Record<string, unknown>;
    if (type !== 'dossier' && type !== 'elu') return null;
    if (typeof uid !== 'string' || !(type === 'dossier' ? estUidDossier(uid) : estUidElu(uid))) return null;
    const permises = categoriesDe(type);
    if (!Array.isArray(categories) || categories.length === 0) return null;
    if (!categories.every((c) => typeof c === 'string' && permises.includes(c))) return null;
    const cle = `${type}:${uid}`;
    if (vus.has(cle)) return null;
    vus.add(cle);
    suivis.push({ type, uid, categories: [...new Set(categories as string[])].sort() });
  }
  return suivis;
}

/** Fenêtre pendant laquelle une seule alerte de saturation part, quel que soit le nombre de refus. */
const ALERTE_SATURATION_S = 6 * 3600;

/**
 * Prévient l'équipe par email que le plafond d'inscriptions est atteint : vrais lecteurs
 * en masse ou robots qui inscrivent de faux appareils. Une alerte au plus par
 * `ALERTE_SATURATION_S`, verrou posé dans Redis (`SET NX EX`). Rien sur les appareils.
 */
async function signalerSaturation() {
  try {
    const premier = await redis.set(`${PREFIXE_REDIS}alertes:saturation`, '1', { nx: true, ex: ALERTE_SATURATION_S });
    if (!premier) return;
    await envoyerAlerteBestEffort(
      'Alertes iOS : plafond d\'inscriptions atteint',
      `<p>La route <code>/api/alertes/appareil</code> refuse des inscriptions : plus de 600 par minute.</p>
       <p>Pic réel de lecteurs ou robots qui inscrivent de faux appareils. Regarder le nombre d'appareils
       inscrits aujourd'hui dans <code>alertes_appareils</code> (colonne <code>inscrit_le</code>).
       Prochaine alerte au plus tôt dans six heures.</p>`,
    );
  } catch {
    // Redis ou Resend en panne : le refus reste servi, l'alerte de la nuit prendra le relais.
  }
}

/** Limite de débit globale : rend la réponse de refus, ou `null` quand la requête passe.
 *  Redis en panne : refus (503), car ce plafond est la seule borne des écritures ; l'app
 *  garde son état et le renvoie plus tard. */
async function limite(): Promise<NextResponse | null> {
  try {
    const { success } = await alertesRateLimit.limit('global');
    if (success) return null;
    await signalerSaturation();
    return refus(429, 'rate_limited');
  } catch {
    return refus(503, 'rate_limit_unavailable');
  }
}

export async function PUT(req: NextRequest) {
  const refusLimite = await limite();
  if (refusLimite) return refusLimite;
  const b = await corps(req);
  const jeton = b?.jeton;
  const langue = b?.langue;
  if (typeof jeton !== 'string' || !JETON.test(jeton)) return refus();
  if (langue !== 'fr' && langue !== 'en') return refus();
  const suivis = lireSuivis(b?.suivis);
  if (!suivis) return refus();
  // Build lancé depuis Xcode : son jeton ne vaut que pour le bac à sable d'APNs.
  const bacASable = b?.bac_a_sable === true;
  // Jour de Paris, comme la détection : `current_date` suivrait le fuseau de la base.
  const jour = aujourdhuiAParisIso();

  try {
    // Plus rien de suivi : l'appareil n'a plus de raison d'être gardé (politique, section 3).
    if (suivis.length === 0) {
      await sql`delete from alertes_appareils where jeton = ${jeton}`;
      return NextResponse.json({ ok: true, suivis: 0 });
    }
    await sql.begin(async (tx) => {
      await tx`
        insert into alertes_appareils (jeton, langue, bac_a_sable, inscrit_le, vu_le)
        values (${jeton}, ${langue}, ${bacASable}, ${jour}::date, ${jour}::date)
        on conflict (jeton) do update
          set langue = excluded.langue, bac_a_sable = excluded.bac_a_sable, vu_le = excluded.vu_le`;
      await tx`delete from alertes_suivis where jeton = ${jeton}`;
      // Les catégories n'ont jamais de virgule (liste fermée) : une colonne texte par
      // suivi, redécoupée en tableau par Postgres, évite un tableau de tableaux.
      await tx`
        insert into alertes_suivis (jeton, sujet_type, sujet_uid, categories)
        select ${jeton}, t, u, string_to_array(c, ',')
        from unnest(${suivis.map((s) => s.type)}::text[],
                    ${suivis.map((s) => s.uid)}::text[],
                    ${suivis.map((s) => s.categories.join(','))}::text[]) as x(t, u, c)`;
    });
  } catch (e) {
    // Le message de la base seul : ni le corps ni le jeton ne partent au journal.
    console.error('[alertes/appareil]', e instanceof Error ? e.message : 'erreur');
    return refus(503, 'db_unavailable');
  }
  return NextResponse.json({ ok: true, suivis: suivis.length });
}

export async function DELETE(req: NextRequest) {
  const refusLimite = await limite();
  if (refusLimite) return refusLimite;
  const b = await corps(req);
  const jeton = b?.jeton;
  if (typeof jeton !== 'string' || !JETON.test(jeton)) return refus();
  try {
    await sql`delete from alertes_appareils where jeton = ${jeton}`;
  } catch (e) {
    console.error('[alertes/appareil]', e instanceof Error ? e.message : 'erreur');
    return refus(503, 'db_unavailable');
  }
  return NextResponse.json({ ok: true });
}

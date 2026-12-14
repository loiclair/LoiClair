// Passe de nuit des alertes de l'app iOS (LOI-138) : détection des nouveautés
// (`lib/alertes/detection.ts`), une notification par appareil dans sa langue
// (`lib/alertes/apns.ts`), purge des jetons qu'APNs dit morts (D-396).
//
// Appelée par le job `alertes-app` de `sync-data-nightly.yml`, après l'import et le
// rafraîchissement du site. Protégée par `ALERTES_SEND_SECRET` (Bearer, `timingSafeEqual`), comme
// `/api/newsletter/send`. Corps facultatif `{ "amorcer": true }` : amorce toutes les
// catégories sans rien envoyer (mise en service), possible sans configuration APNs.
//
// Un second appel la même nuit n'envoie rien : les clés vues au premier sont en table.
// Une passe où aucun envoi ne réussit (APNs injoignable, clé refusée) remet les nouveautés
// suivies à « non vues », pour qu'elles repartent à la passe suivante au lieu d'être perdues.
// Un échec partiel ne remet rien : les clés sont partagées entre appareils.
//
// La passe efface aussi les appareils dont l'app n'a rien envoyé depuis six mois
// (`INACTIF_JOURS`) : l'app renvoie son état au moins chaque semaine où elle est ouverte,
// donc seuls restent les appareils abandonnés et les jetons inventés (politique, section 3).
// Elle prévient l'équipe par email au-delà de `SEUIL_NOUVEAUX` inscriptions en deux jours ;
// la route d'inscription prévient de son côté quand son plafond par minute est atteint.

import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { getTranslations } from 'next-intl/server';
import { sql } from '@/lib/db';
import { aujourdhuiAParisIso } from '@/lib/jour-paris';
import { envoyerAlerteBestEffort } from '@/lib/emails';
import { detecter, type Nouveaute } from '@/lib/alertes/detection';
import { configApns, envoyerNotifications, type Notification } from '@/lib/alertes/apns';
import { CATEGORIES_DOSSIER, CATEGORIES_ELU } from '@/lib/alertes/categories';
import { titreDossier } from '@/lib/titre-dossier';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** Nouveaux appareils sur deux jours (hier et aujourd'hui) au-delà desquels l'équipe est
 *  prévenue par email : repère une inscription massive restée sous le plafond par minute. */
const SEUIL_NOUVEAUX = 5000;
/** Appareil effacé après ce nombre de jours sans aucun PUT de l'app. */
const INACTIF_JOURS = 182;
/** Changements nommés quand tout porte sur un seul sujet ; le reste est compté. */
const LIGNES_CORPS = 2;
/** Ordre des nouveautés dans le corps : ce qui décide d'un texte d'abord. */
const ORDRE = [...CATEGORIES_DOSSIER, ...CATEGORIES_ELU];

function autorise(req: NextRequest): boolean {
  const secret = Buffer.from((process.env.ALERTES_SEND_SECRET || '').trim());
  const entete = req.headers.get('authorization') || '';
  const fourni = Buffer.from(entete.startsWith('Bearer ') ? entete.slice(7) : '');
  return secret.length > 0 && secret.length === fourni.length && timingSafeEqual(secret, fourni);
}

/**
 * Rend « non vues » les nouveautés suivies vues aujourd'hui, après une passe sans aucun envoi.
 * Repère les lignes par sujet et catégorie, pas par clé : une passe réussie plus tôt le même jour
 * sur les mêmes sujets serait renvoyée elle aussi (une seule passe par nuit en pratique).
 */
async function remettreNonVues(nouveautes: Nouveaute[]) {
  if (nouveautes.length === 0) return;
  await sql`
    delete from alertes_evenements_vus v
    using jsonb_to_recordset(${sql.json(nouveautes.map(({ sujet_type, sujet_uid, categorie }) => ({ sujet_type, sujet_uid, categorie })))})
      as n(sujet_type text, sujet_uid text, categorie text)
    where v.sujet_type = n.sujet_type and v.sujet_uid = n.sujet_uid and v.categorie = n.categorie
      and v.vu_le = ${aujourdhuiAParisIso()}::date`;
}

export async function POST(req: NextRequest) {
  if (!autorise(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  let amorcer = false;
  try {
    const b = (await req.json()) as { amorcer?: unknown } | null;
    amorcer = b?.amorcer === true;
  } catch { /* corps vide : passe normale */ }

  const config = amorcer ? null : configApns();
  if (!amorcer && !config) return NextResponse.json({ error: 'apns_not_configured' }, { status: 503 });

  let det: Awaited<ReturnType<typeof detecter>> | null = null;
  let envoiFait = false;
  try {
    await sql`
      delete from alertes_appareils
      where vu_le < (${aujourdhuiAParisIso()}::date - ${INACTIF_JOURS}::int)`;
    const [{ nouveaux }] = await sql<{ nouveaux: number }[]>`
      select count(*)::int as nouveaux from alertes_appareils
      where inscrit_le >= (${aujourdhuiAParisIso()}::date - 1)`;
    if (nouveaux > SEUIL_NOUVEAUX) {
      await envoyerAlerteBestEffort(
        'Alertes iOS : inscriptions inhabituelles',
        `<p>${nouveaux} appareils se sont inscrits aux alertes hier et aujourd'hui (seuil : ${SEUIL_NOUVEAUX}).</p>
         <p>Pic réel de lecteurs ou robots qui inscrivent de faux appareils : regarder
         <code>alertes_appareils</code> par <code>inscrit_le</code> avant que la table ne grossisse.</p>`,
      );
    }
    det = await detecter({ amorcerTout: amorcer });
    const jetons = [...det.parJeton.keys()];
    const base = { nouveautes: det.parCategorie, amorcees: det.amorcees, appareils: jetons.length };
    if (amorcer || jetons.length === 0) {
      return NextResponse.json({ ...base, envoyes: 0, purges: 0, echecs: 0 });
    }

    // Langue et serveur de chaque appareil, noms des dossiers et des élus : trois lectures groupées.
    const toutes = [...det.parJeton.values()].flat();
    const uidsDossiers = [...new Set(toutes.filter((n) => n.sujet_type === 'dossier').map((n) => n.sujet_uid))];
    const uidsElus = [...new Set(toutes.filter((n) => n.sujet_type === 'elu').map((n) => n.sujet_uid))];
    const [appareils, dossiers, elus] = await Promise.all([
      sql<{ jeton: string; langue: 'fr' | 'en'; bac_a_sable: boolean }[]>`
        select jeton, langue, bac_a_sable from alertes_appareils where jeton = any(${jetons})`,
      sql<{ uid: string; titre: string | null; titre_en: string | null }[]>`
        select uid, titre, titre_en from dossiers_legislatifs where uid = any(${uidsDossiers})`,
      sql<{ uid: string; prenom: string | null; nom: string | null }[]>`
        select uid, prenom, nom from acteurs where uid = any(${uidsElus})`,
    ]);
    const parDossier = new Map(dossiers.map((d) => [d.uid, d]));
    const parElu = new Map(elus.map((e) => [e.uid, [e.prenom, e.nom].filter(Boolean).join(' ')]));
    const t = {
      fr: await getTranslations({ locale: 'fr', namespace: 'alertes' }),
      en: await getTranslations({ locale: 'en', namespace: 'alertes' }),
    };

    const nomSujet = (n: Nouveaute, langue: 'fr' | 'en') => {
      if (n.sujet_type === 'elu') return parElu.get(n.sujet_uid) || n.sujet_uid;
      const d = parDossier.get(n.sujet_uid);
      return d ? titreDossier(d, langue) : n.sujet_uid;
    };

    const notifs: Notification[] = [];
    for (const a of appareils) {
      const liste = [...(det.parJeton.get(a.jeton) ?? [])].sort(
        (x, y) => ORDRE.indexOf(x.categorie) - ORDRE.indexOf(y.categorie) || y.n - x.n,
      );
      const tr = t[a.langue];
      const total = liste.reduce((s, n) => s + n.n, 0);
      const titre = tr('titre', { n: total });
      const seul = liste.every((n) => n.sujet_type === liste[0].sujet_type && n.sujet_uid === liste[0].sujet_uid);
      if (seul) {
        // Un seul sujet : son nom en sous-titre, une fois, puis les changements sur une ligne.
        // Répété sur chaque ligne, un titre de loi long coupait la seconde (essai iPhone 2026-12-14).
        const lignes = liste.slice(0, LIGNES_CORPS).map((n) => tr(n.categorie, { n: n.n }));
        const reste = liste.slice(LIGNES_CORPS).reduce((s, n) => s + n.n, 0);
        if (reste > 0) lignes.push(tr('autres', { n: reste }));
        notifs.push({
          jeton: a.jeton, bacASable: a.bac_a_sable, titre, sousTitre: nomSujet(liste[0], a.langue),
          corps: lignes.join(' · '), sujet: { type: liste[0].sujet_type, uid: liste[0].sujet_uid },
        });
      } else {
        // Plusieurs sujets : aucun nom, seulement combien de textes et d'élus ont bougé
        // (choix d'Alex : nommer plusieurs textes et élus mêlés rendait l'alerte illisible).
        const compte = (type: Nouveaute['sujet_type']) => new Set(liste.filter((n) => n.sujet_type === type).map((n) => n.sujet_uid)).size;
        const parts = [
          ...(compte('dossier') > 0 ? [tr('textesSuivis', { n: compte('dossier') })] : []),
          ...(compte('elu') > 0 ? [tr('elusSuivis', { n: compte('elu') })] : []),
        ];
        const enumeration = new Intl.ListFormat(a.langue, { type: 'conjunction' }).format(parts);
        notifs.push({ jeton: a.jeton, bacASable: a.bac_a_sable, titre, corps: tr('plusieurs', { liste: enumeration }) });
      }
    }

    const issues = await envoyerNotifications(config!, notifs);
    // Les notifications sont parties : un plantage plus loin ne doit plus remettre les
    // nouveautés à « non vues », sinon elles repartiraient une seconde fois la nuit suivante.
    envoiFait = true;
    const morts = issues.filter((i) => i.issue === 'mort').map((i) => i.jeton);
    if (morts.length > 0) await sql`delete from alertes_appareils where jeton = any(${morts})`;
    const echecs = issues.filter((i) => i.issue === 'echec');
    // Les raisons seules, jamais les jetons.
    if (echecs.length > 0) console.error('[alertes/envoyer] échecs APNs :', [...new Set(echecs.map((e) => e.detail))].join(', '));

    const envoyes = issues.filter((i) => i.issue === 'envoye').length;
    if (echecs.length > 0 && envoyes === 0) await remettreNonVues(toutes);

    const corps = {
      ...base,
      envoyes,
      purges: morts.length,
      echecs: echecs.length,
    };
    // Des échecs sans aucun envoi : APNs injoignable ou clé refusée, le run doit rougir.
    return NextResponse.json(corps, { status: echecs.length > 0 && envoyes === 0 ? 502 : 200 });
  } catch (e) {
    console.error('[alertes/envoyer]', e instanceof Error ? e.message : e);
    // Plantage entre la détection et l'envoi : les nouveautés marquées vues repartiront à la
    // passe suivante. Après l'envoi, rien n'est remis (elles sont arrivées).
    if (det && !envoiFait) await remettreNonVues([...det.parJeton.values()].flat()).catch(() => {});
    return NextResponse.json({ error: 'db_unavailable' }, { status: 503 });
  }
}

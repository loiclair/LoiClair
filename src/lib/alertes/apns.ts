// Envoi de notifications par APNs (Apple Push Notification service), sans dépendance :
// `node:crypto` signe le jeton d'authentification, `node:http2` porte les requêtes (APNs
// n'accepte que HTTP/2). Appelé par `POST /api/alertes/envoyer` (LOI-138).
//
// Variables : `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_KEY` (contenu du .p8, retours à la
// ligne réels ou `\n` littéraux), `APNS_TOPIC` (identifiant de l'app, `fr.loiclair.ios`
// par défaut). Chaque appareil dit lui-même s'il relève du bac à sable (build Xcode) ou
// de la production (TestFlight, App Store), colonne `alertes_appareils.bac_a_sable`.

import { createPrivateKey, sign, type KeyObject } from 'node:crypto';
import { connect, constants, type ClientHttp2Session } from 'node:http2';

const HOTE_PRODUCTION = 'https://api.push.apple.com';
const HOTE_BAC_A_SABLE = 'https://api.sandbox.push.apple.com';
/** Apple refuse un jeton d'authentification de plus d'une heure, et en limite le
 *  renouvellement à une fois toutes les 20 minutes : 50 minutes tiennent entre les deux. */
const DUREE_JETON_MS = 50 * 60 * 1000;
/** Requêtes simultanées sur une connexion. APNs en accepte bien plus ; un lot modeste
 *  suffit à quelques milliers d'appareils en quelques secondes. */
const PARALLELE = 20;
const DELAI_REQUETE_MS = 15_000;

export type ConfigApns = { keyId: string; teamId: string; cle: KeyObject; topic: string };

/** Lit la configuration, ou `null` si une variable manque ou si la clé .p8 est illisible. */
export function configApns(): ConfigApns | null {
  const keyId = (process.env.APNS_KEY_ID || '').trim();
  const teamId = (process.env.APNS_TEAM_ID || '').trim();
  const pem = (process.env.APNS_KEY || '').trim().replace(/\\n/g, '\n');
  const topic = (process.env.APNS_TOPIC || 'fr.loiclair.ios').trim();
  if (!keyId || !teamId || !pem) return null;
  try {
    return { keyId, teamId, cle: createPrivateKey(pem), topic };
  } catch {
    // Rien de la clé au journal : seulement le fait qu'elle ne se lit pas.
    console.error('[alertes/apns] APNS_KEY illisible');
    return null;
  }
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

let jetonCache: { valeur: string; cree: number; keyId: string } | null = null;

/** Jeton d'authentification ES256 (JWT), gardé 50 minutes par processus. */
function jetonAuth(c: ConfigApns): string {
  const maintenant = Date.now();
  if (jetonCache && jetonCache.keyId === c.keyId && maintenant - jetonCache.cree < DUREE_JETON_MS) {
    return jetonCache.valeur;
  }
  const entete = b64url(JSON.stringify({ alg: 'ES256', kid: c.keyId }));
  const corps = b64url(JSON.stringify({ iss: c.teamId, iat: Math.floor(maintenant / 1000) }));
  // APNs attend la signature brute r‖s (64 octets), pas l'enveloppe DER par défaut.
  const signature = sign('sha256', Buffer.from(`${entete}.${corps}`), { key: c.cle, dsaEncoding: 'ieee-p1363' });
  const valeur = `${entete}.${corps}.${b64url(signature)}`;
  jetonCache = { valeur, cree: maintenant, keyId: c.keyId };
  return valeur;
}

/** `sousTitre` et `sujet` : le nom et l'identité du sujet, quand toutes les nouveautés portent
 *  sur lui seul ; `sujet` part hors de `aps`, et l'app ouvre sa fiche quand on touche l'alerte. */
export type Notification = {
  jeton: string; bacASable: boolean; titre: string; sousTitre?: string; corps: string;
  sujet?: { type: 'dossier' | 'elu'; uid: string };
};

/** Issue d'un envoi : `mort` quand APNs dit le jeton invalide (à purger). */
export type IssueEnvoi = { jeton: string; issue: 'envoye' | 'mort' | 'echec'; detail?: string };

/** Envoie une notification sur une session ouverte. */
function envoyerUne(session: ClientHttp2Session, c: ConfigApns, n: Notification): Promise<IssueEnvoi> {
  return new Promise((resolve) => {
    const charge = JSON.stringify({
      aps: { alert: { title: n.titre, ...(n.sousTitre ? { subtitle: n.sousTitre } : {}), body: n.corps }, sound: 'default', 'thread-id': 'alertes' },
      ...(n.sujet ? { sujet: n.sujet } : {}),
    });
    const req = session.request({
      [constants.HTTP2_HEADER_METHOD]: 'POST',
      [constants.HTTP2_HEADER_PATH]: `/3/device/${n.jeton}`,
      authorization: `bearer ${jetonAuth(c)}`,
      'apns-topic': c.topic,
      'apns-push-type': 'alert',
      // 10 : remise immédiate. En 5, le premier essai sur iPhone (2026-12-14) n'était pas arrivé
      // plusieurs minutes après l'acceptation par APNs, quand le même envoi en 10 est arrivé aussitôt.
      'apns-priority': '10',
      // Une alerte de la veille ne sert plus le surlendemain.
      'apns-expiration': String(Math.floor(Date.now() / 1000) + 24 * 3600),
      'content-type': 'application/json',
    });
    let statut = 0;
    let reponse = '';
    req.setTimeout(DELAI_REQUETE_MS, () => req.close(constants.NGHTTP2_CANCEL));
    req.on('response', (h) => { statut = Number(h[constants.HTTP2_HEADER_STATUS]); });
    req.setEncoding('utf8');
    req.on('data', (d: string) => { reponse += d; });
    req.on('end', () => {
      if (statut === 200) return resolve({ jeton: n.jeton, issue: 'envoye' });
      let raison = '';
      try { raison = (JSON.parse(reponse) as { reason?: string }).reason ?? ''; } catch { /* corps vide */ }
      // 410 : l'app a été désinstallée ou les notifications coupées. BadDeviceToken : le
      // jeton n'a jamais valu pour ce serveur. DeviceTokenNotForTopic : jeton d'une autre app.
      // Tous se purgent (D-396) : renvoyés, ils échoueraient chaque nuit.
      const mort = statut === 410
        || (statut === 400 && (raison === 'BadDeviceToken' || raison === 'DeviceTokenNotForTopic'));
      resolve({ jeton: n.jeton, issue: mort ? 'mort' : 'echec', detail: `${statut} ${raison}`.trim() });
    });
    req.on('error', (e) => resolve({ jeton: n.jeton, issue: 'echec', detail: e.message }));
    // Filet : un flux fermé sans 'end' ni 'error' (délai dépassé, annulé en NGHTTP2_CANCEL)
    // laisserait la promesse ouverte et bloquerait toute la tranche. Sans effet après un
    // `resolve` déjà fait par 'end' ou 'error', qui précèdent toujours 'close'.
    req.on('close', () => resolve({ jeton: n.jeton, issue: 'echec', detail: 'stream_closed' }));
    req.end(charge);
  });
}

/** Envoie un lot vers un hôte, `PARALLELE` requêtes à la fois sur une seule connexion. */
async function envoyerVers(hote: string, c: ConfigApns, lot: Notification[]): Promise<IssueEnvoi[]> {
  if (lot.length === 0) return [];
  const session = connect(hote);
  const erreurSession = new Promise<never>((_, reject) => session.once('error', reject));
  erreurSession.catch(() => {});
  const issues: IssueEnvoi[] = [];
  try {
    for (let i = 0; i < lot.length; i += PARALLELE) {
      const tranche = lot.slice(i, i + PARALLELE).map((n) => envoyerUne(session, c, n));
      issues.push(...(await Promise.race([Promise.all(tranche), erreurSession])));
    }
    return issues;
  } catch (e) {
    // Connexion perdue : ce qui n'a pas de réponse compte en échec, sans purge.
    const faits = new Set(issues.map((x) => x.jeton));
    const msg = e instanceof Error ? e.message : 'session';
    return [
      ...issues,
      ...lot.filter((n) => !faits.has(n.jeton)).map((n) => ({ jeton: n.jeton, issue: 'echec' as const, detail: msg })),
    ];
  } finally {
    session.close();
  }
}

/** Envoie toutes les notifications, chacune vers le serveur de son appareil. */
export async function envoyerNotifications(c: ConfigApns, notifs: Notification[]): Promise<IssueEnvoi[]> {
  const [prod, bac] = await Promise.all([
    envoyerVers(HOTE_PRODUCTION, c, notifs.filter((n) => !n.bacASable)),
    envoyerVers(HOTE_BAC_A_SABLE, c, notifs.filter((n) => n.bacASable)),
  ]);
  return [...prod, ...bac];
}

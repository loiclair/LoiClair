// Fiche d'un élu pour l'app iOS (LOI-138), servie par `GET /api/app/v1/elus/[uid]` :
// identité, groupe, chambre, circonscription, portrait officiel (`photoElu`, un lien et
// jamais une copie) et derniers votes. Les votes viennent de `votesElu` du serveur MCP,
// qui borne déjà la lecture au mandat en cours et à vingt scrutins, avec son cache.

import { getTranslations } from 'next-intl/server';
import { sql, auPlusUneLigne } from '@/lib/db';
import { photoElu } from '@/lib/photo-elu';
import { votesElu, type VoteElu } from '@/lib/mcp/lois';
import { urlFr, urlEn } from '@/lib/mcp/enveloppe';
import type { CodeChambre } from '@/lib/mcp/codes';

/** Nombre de votes rendus : assez pour une liste d'écran, sans payer la lecture entière. */
const VOTES_APP = 20;

export type EluApp = {
  uid: string;
  prenom: string | null;
  nom: string | null;
  civilite: string | null;
  chambre: CodeChambre | null;
  en_exercice: boolean;
  groupe: { uid: string; libelle: string | null; abrege: string | null } | null;
  departement: string | null;
  num_departement: string | null;
  num_circo: string | null;
  photo: string | null;
  /** `objet` et `resultat` dans la langue demandée ; `objet_traduit` dit qu'un intitulé
   * vient de la traduction IA de la nuit (mention IA, D-002). */
  votes: (VoteElu & { objet_traduit: boolean })[];
  url: string;
};

type ActeurRow = {
  uid: string;
  prenom: string | null;
  nom: string | null;
  civilite: string | null;
  departement_election: string | null;
  num_departement: string | null;
  num_circo: string | null;
  url_profil_officiel: string | null;
  est_depute_actuel: boolean | null;
  est_senateur_actuel: boolean | null;
  en_exercice: boolean | null;
  groupe: { uid: string; libelle: string | null; libelle_abrege: string | null } | null;
};

/**
 * Charge la fiche d'un élu, ou `null` s'il est inconnu. Lève sur une panne de base
 * (D-136) : la route la rend en `db_unavailable`.
 */
export async function chargerEluApp(uid: string, locale: 'fr' | 'en'): Promise<EluApp | null> {
  const [a, votes] = await Promise.all([
    auPlusUneLigne(sql<ActeurRow[]>`
      select a.uid, a.prenom, a.nom, a.civ as civilite, a.departement_election, a.num_departement, a.num_circo,
        a.url_profil_officiel, a.est_depute_actuel, a.est_senateur_actuel, a.en_exercice,
        (select jsonb_build_object('uid', o.uid, 'libelle', o.libelle, 'libelle_abrege', o.libelle_abrege)
          from organes o where o.uid = a.groupe) as groupe
      from acteurs a
      where a.uid = ${uid}`, 'acteurs'),
    votesElu(uid, VOTES_APP),
  ]);
  if (!a) return null;
  const g = a.groupe;
  const liste = votes?.donnees.votes ?? [];
  // `votesElu` rend la phrase française de la source : en anglais, l'intitulé traduit
  // quand la nuit l'a produit (seuls les scrutins affichés sur le site le sont), et
  // l'issue d'après son code.
  let votesLangue = liste.map((v) => ({ ...v, objet_traduit: false }));
  if (locale === 'en' && liste.length > 0) {
    const [lignes, tResume] = await Promise.all([
      sql<{ uid: string; titre_en: string | null; sort_code: string | null }[]>`
        select uid, titre_en, sort_code from scrutins where uid = any(${liste.map((v) => v.scrutin_uid)})`,
      getTranslations({ locale, namespace: 'resumeIA' }),
    ]);
    const parUid = new Map(lignes.map((l) => [l.uid, l]));
    votesLangue = liste.map((v) => {
      const l = parUid.get(v.scrutin_uid);
      const resultat = l?.sort_code === 'adopté' ? tResume('adopted') : l?.sort_code === 'rejeté' ? tResume('rejected') : v.resultat;
      return l?.titre_en
        ? { ...v, objet: l.titre_en, resultat, objet_traduit: true }
        : { ...v, resultat, objet_traduit: false };
    });
  }
  return {
    uid: a.uid,
    prenom: a.prenom,
    nom: a.nom,
    civilite: a.civilite,
    chambre: a.est_depute_actuel ? 'assemblee' : a.est_senateur_actuel ? 'senat' : null,
    en_exercice: !!a.en_exercice,
    groupe: g ? { uid: g.uid, libelle: g.libelle, abrege: g.libelle_abrege } : null,
    departement: a.departement_election,
    num_departement: a.num_departement,
    num_circo: a.num_circo,
    photo: photoElu(a)?.url ?? null,
    votes: votesLangue,
    url: (locale === 'en' ? urlEn : urlFr)(`/les-elus/${a.uid}`),
  };
}

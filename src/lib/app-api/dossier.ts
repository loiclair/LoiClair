// Fiche d'un dossier législatif pour l'app iOS (LOI-138), servie par
// `GET /api/app/v1/dossiers/[uid]`. Compose ce que le site sait déjà calculer :
// parcours (`parcoursDuDossier`, la règle de la frise de la fiche), vote décisif de chaque
// étape (`milestoneOf`, `voteLePlusRecent`), titre traduit (`titreDossier`) et résumé IA
// déjà rangé en base. L'app ne déclenche jamais de génération IA : sans résumé dans sa
// langue, elle reçoit `null` et le lien vers la fiche du site.
//
// Les libellés (statut, étapes) partent traduits, lus dans `messages/{fr,en}.json` : l'app
// n'embarque pas le vocabulaire du site, qui change plus souvent qu'elle.

import { getTranslations } from 'next-intl/server';
import { sql, auPlusUneLigne } from '@/lib/db';
import { STEP_CONFIG, PARCOURS_ACTE_CODES, milestoneOf, parcoursDuDossier, type ActeDuParcours } from '@/lib/legislative-steps';
import { voteLePlusRecent } from '@/lib/scrutin-affichage';
import { translateStatut } from '@/lib/statut';
import { titreDossier, titreTraduit } from '@/lib/titre-dossier';
import { codeChambre, codeStatut, type CodeChambre } from '@/lib/mcp/codes';
import type { ResumeLoiIa } from '@/lib/ai-schemas';
import { urlFr, urlEn } from '@/lib/mcp/enveloppe';

export type EtapeApp = { code: string; libelle: string; date: string | null; faite: boolean };

export type VoteEnsembleApp = {
  scrutin_uid: string;
  etape: string | null;
  date: string | null;
  chambre: CodeChambre | null;
  titre: string | null;
  resultat: string | null;
  pour: number | null;
  contre: number | null;
  abstentions: number | null;
  url: string;
};

export type DossierApp = {
  uid: string;
  titre: string;
  /** Vrai quand `titre` est une traduction par l'IA (D-002 : l'app l'indique). */
  titre_traduit: boolean;
  titre_officiel: string | null;
  statut: string | null;
  statut_libelle: string;
  date_depot: string | null;
  date_promulgation: string | null;
  parcours: EtapeApp[];
  votes: VoteEnsembleApp[];
  /** Résumé IA déjà rangé dans la langue demandée, ou `null` (lien vers le site). */
  resume: (ResumeLoiIa & { texte_uid: string }) | null;
  url: string;
};

type DossierRow = {
  uid: string;
  titre: string | null;
  titre_en: string | null;
  statut_final: string | null;
  procedure_libelle: string | null;
  date_depot: string | null;
  date_promulgation: string | null;
};

type ScrutinRow = {
  uid: string;
  date_scrutin: string | null;
  chambre: string | null;
  titre: string | null;
  titre_en: string | null;
  sort_libelle: string | null;
  sort_code: string | null;
  synthese_pour: number | null;
  synthese_contre: number | null;
  synthese_abstentions: number | null;
};

type TexteRow = {
  uid: string;
  date_publication: string | null;
  resume: string | null;
};

/** Objet de résumé lisible (schéma `SCHEMA_RESUME_LOI`), ou `null` : une ligne d'avant
 *  le schéma est restée en markdown, la règle de `resumeLisible` de `/api/resume-loi`. */
function lireResume(texte: string | null): ResumeLoiIa | null {
  if (!texte) return null;
  try {
    const o = JSON.parse(texte) as Partial<ResumeLoiIa> | null;
    if (!o || typeof o.objectif !== 'string' || !Array.isArray(o.mesures) || !Array.isArray(o.exemples)) return null;
    return { objectif: o.objectif, mesures: o.mesures, exemples: o.exemples, aRetenir: o.aRetenir ?? '' };
  } catch {
    return null;
  }
}

/**
 * Charge la fiche d'un dossier, ou `null` s'il est inconnu. Lève sur une panne de base
 * (D-136) : la route la rend en `db_unavailable`.
 */
export async function chargerDossierApp(uid: string, locale: 'fr' | 'en'): Promise<DossierApp | null> {
  const colResume = locale === 'en' ? sql`resume_ia_en` : sql`resume_ia`;
  const [d, actes, textes, application] = await Promise.all([
    auPlusUneLigne(sql<DossierRow[]>`
      select uid, titre, titre_en, statut_final, procedure_libelle, date_depot, date_promulgation
      from dossiers_legislatifs
      where uid = ${uid}`, 'dossiers_legislatifs'),
    // Même sélection et même ordre que la fiche du site (D-329).
    sql<(ActeDuParcours & { uid: string; vote_refs: string[] | null })[]>`
      select uid, code_acte, date_acte, parent_uid, textes_associes, vote_refs
      from actes_legislatifs
      where dossier_uid = ${uid}
        and (code_acte = any(${PARCOURS_ACTE_CODES}) or vote_refs is not null or textes_associes is not null)
      order by date_acte asc nulls last, uid`,
    // Le résumé seul de la langue demandée : l'autre colonne ne voyage pas.
    sql<TexteRow[]>`
      select uid, date_publication, ${colResume} as resume
      from textes
      where dossier_ref = ${uid} and not (uid ilike '%TAP%')
      order by date_creation asc, uid desc`,
    auPlusUneLigne(sql<{ statut_application: string | null }[]>`
      select statut_application from application_lois
      where dossier_uid = ${uid}
      order by jorftext_id
      limit 1`, 'application_lois'),
  ]);
  if (!d) return null;

  // Vote décisif de chaque acte de décision rattaché à une étape du parcours.
  const refsParActe = actes
    .filter((a) => a.vote_refs && a.vote_refs.length > 0 && milestoneOf(a.code_acte))
    .map((a) => ({ etape: milestoneOf(a.code_acte), refs: a.vote_refs! }));
  const toutesRefs = [...new Set(refsParActe.flatMap((a) => a.refs))];
  const scrutins = toutesRefs.length
    ? await sql<ScrutinRow[]>`
        select uid, date_scrutin, chambre, titre, titre_en, sort_libelle, sort_code,
          synthese_pour, synthese_contre, synthese_abstentions
        from scrutins
        where uid = any(${toutesRefs})
        order by date_scrutin asc nulls last, uid`
    : [];
  const parUid = new Map(scrutins.map((s) => [s.uid, s]));

  const [tSteps, tDossiers, tResume] = await Promise.all([
    getTranslations({ locale, namespace: 'steps' }),
    getTranslations({ locale, namespace: 'dossiers' }),
    getTranslations({ locale, namespace: 'resumeIA' }),
  ]);
  // `sort_libelle` est la phrase française de la source : le code suffit à dire l'issue
  // dans la langue du lecteur, la phrase reste en repli pour un code inconnu.
  const issue = (s: ScrutinRow) =>
    s.sort_code === 'adopté' ? tResume('adopted') : s.sort_code === 'rejeté' ? tResume('rejected') : s.sort_libelle;

  const { etapes } = parcoursDuDossier(actes, d, textes, application?.statut_application ?? null);
  const libelleEtape = (code: string) =>
    code === 'DEPOT'
      ? tSteps('depot')
      : STEP_CONFIG[code]
        ? tSteps(STEP_CONFIG[code].labelKey as Parameters<typeof tSteps>[0])
        : code;

  const votes: VoteEnsembleApp[] = [];
  const vus = new Set<string>();
  for (const a of refsParActe) {
    const ref = voteLePlusRecent(a.refs.filter((r) => parUid.has(r)));
    if (!ref || vus.has(ref)) continue;
    vus.add(ref);
    const s = parUid.get(ref)!;
    votes.push({
      scrutin_uid: s.uid,
      etape: a.etape ? libelleEtape(a.etape) : null,
      date: s.date_scrutin,
      chambre: codeChambre(s.chambre),
      titre: titreDossier(s, locale) || null,
      resultat: issue(s),
      pour: s.synthese_pour,
      contre: s.synthese_contre,
      abstentions: s.synthese_abstentions,
      url: (locale === 'en' ? urlEn : urlFr)(`/Scrutins/${s.uid}`),
    });
  }
  votes.sort((x, y) => (x.date ?? '').localeCompare(y.date ?? '') || x.scrutin_uid.localeCompare(y.scrutin_uid));

  // Le résumé du texte le plus récent qui en a un lisible dans cette langue.
  let resume: DossierApp['resume'] = null;
  for (let i = textes.length - 1; i >= 0 && !resume; i--) {
    const r = lireResume(textes[i].resume);
    if (r) resume = { ...r, texte_uid: textes[i].uid };
  }

  return {
    uid: d.uid,
    titre: titreDossier(d, locale),
    titre_traduit: titreTraduit(d, locale),
    titre_officiel: d.titre,
    statut: codeStatut(d.statut_final),
    statut_libelle: translateStatut(d.statut_final, (k) => tDossiers(k as Parameters<typeof tDossiers>[0])),
    date_depot: d.date_depot,
    date_promulgation: d.date_promulgation,
    parcours: etapes.map((e) => ({ code: e.code, libelle: libelleEtape(e.code), date: e.date, faite: e.done })),
    votes,
    resume,
    url: (locale === 'en' ? urlEn : urlFr)(`/dossiers-legislatifs/${d.uid}/resume-ia`),
  };
}

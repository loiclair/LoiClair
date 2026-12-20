// Moteur de détection des alertes de l'app iOS (LOI-138), appelé chaque nuit par
// `POST /api/alertes/envoyer` après l'import.
//
// POURQUOI UN INSTANTANÉ. Les tables de base n'ont pas de date d'import, et les dumps
// publient en retard : « date de l'événement postérieure au dernier passage » raterait un
// vote publié trois jours après avoir eu lieu. Chaque catégorie produit donc l'ensemble des
// clés d'événements de sa fenêtre (`FENETRE_JOURS`), et toute clé absente de
// `alertes_evenements_vus` est une nouveauté, quelle que soit sa date.
//
// TOUT SE PASSE DANS LA BASE. Une requête par catégorie : `insert … on conflict do nothing
// returning` n'écrit et ne rend que les clés nouvelles, puis la même requête les joint aux
// suivis qui ont coché cette catégorie et rend un compte par (jeton, sujet). Aucune clé
// déjà vue ne voyage, et aucune boucle sur des lignes (règle du CLAUDE.md).
//
// AMORÇAGE. Une catégorie qui n'a encore aucune clé en table est amorcée sans rien
// notifier : sans ça, le premier passage (ou une catégorie ajoutée plus tard) enverrait
// d'un coup tout l'historique de la fenêtre.

import { sql } from '@/lib/db';
import { filtreParolesElu } from '@/lib/debats-texte';
import { aujourdhuiAParis, aujourdhuiAParisIso } from '@/lib/jour-paris';
import type { Categorie, SujetType } from './categories';

/** Fenêtre de lecture des événements datés. Large devant le retard des dumps (quelques
 *  jours), étroite devant le volume (votes nominatifs sur amendements). */
export const FENETRE_JOURS = 60;
/** Les clés plus anciennes que ceci sortent de la table : hors fenêtre, elles ne peuvent
 *  plus revenir. */
const PURGE_JOURS = FENETRE_JOURS + 30;

/** Ce qu'un appareil doit apprendre : `n` nouveautés d'une catégorie sur un sujet. */
export type Nouveaute = { sujet_type: SujetType; sujet_uid: string; categorie: Categorie; n: number };

export type ResultatDetection = {
  /** Nouveautés par catégorie (toutes, suivies ou non). */
  parCategorie: Record<string, number>;
  /** Catégories amorcées à ce passage, sans notification. */
  amorcees: string[];
  /** Nouveautés suivies, par jeton. */
  parJeton: Map<string, Nouveaute[]>;
};

type Source = {
  categorie: Categorie;
  sujet_type: SujetType;
  /** Sélection qui rend `cle, sujet_uid, libelle, date_evenement`, bornée à `depuis`. */
  requete: (depuis: string) => ReturnType<typeof sql>;
};

/** Les onze sources. Un élu a pris part à un vote s'il est dans `pour`, `contre` ou
 *  `abstentions` de `votes_nominatifs` (non-votants et absents exclus). Chaque clé porte
 *  son préfixe propre : la table a une seule clé primaire pour toutes les catégories. */
function sources(anneeCourante: number): Source[] {
  return [
    // ── Dossiers ────────────────────────────────────────────────────────────────────
    {
      // Étapes sans scrutin : dépôt dans une chambre, décision sans vote public,
      // convocation de la CMP, décision du Conseil, promulgation.
      // Un vote à main levée du Sénat arrive deux fois : recréé par sync_senat.py, puis
      // publié par l'Assemblée quelques jours plus tard sous un autre uid. Le second est
      // écarté si le premier a déjà été vu (uid recréé : `SUFFIXE_UID_VOTE_RECONSTITUE`
      // de `pipeline/_refs_an.py`).
      categorie: 'etapes',
      sujet_type: 'dossier',
      requete: (depuis) => sql`
        select 'acte:' || a.uid as cle, a.dossier_uid as sujet_uid, a.libelle_acte as libelle, a.date_acte::date as date_evenement
        from actes_legislatifs a
        where a.date_acte >= ${depuis} and a.dossier_uid is not null
          and (a.code_acte like '%-DEPOT' or a.code_acte in ('CMP-SAISIE', 'CC-CONCLUSION', 'PROM-PUB')
            or (a.code_acte like '%-DEC' and a.vote_refs is null))
          and not exists (
            select 1 from alertes_evenements_vus v
            where v.cle = 'acte:' || a.dossier_uid || '-' || a.code_acte || '-VOTE-RECONSTITUE')`,
    },
    {
      // Vote public d'une décision d'étape, rattaché par `vote_refs`. Le scrutin doit
      // exister : une référence orpheline ne fait pas une alerte. La clé porte le dossier :
      // un scrutin rattaché à deux dossiers alerte pour chacun.
      categorie: 'vote_ensemble',
      sujet_type: 'dossier',
      requete: (depuis) => sql`
        select distinct 'vote-ensemble:' || s.uid || ':' || a.dossier_uid as cle, a.dossier_uid as sujet_uid, s.titre as libelle, s.date_scrutin::date as date_evenement
        from actes_legislatifs a
        cross join lateral unnest(a.vote_refs) as r(ref)
        join scrutins s on s.uid = r.ref
        where a.vote_refs is not null and a.code_acte like '%-DEC' and a.dossier_uid is not null
          and s.date_scrutin >= ${depuis}`,
    },
    {
      categorie: 'amendements_adoptes',
      sujet_type: 'dossier',
      requete: (depuis) => sql`
        select 'amdt-adopte:' || m.uid as cle, m.dossier_uid as sujet_uid, m.numero as libelle, m.date_amendement::date as date_evenement
        from amendements m
        where m.sort = 'adopte' and m.date_amendement >= ${depuis}`,
    },
    {
      // Le baromètre publie un compte de mesures appliquées, pas la liste des décrets :
      // le compte entre dans la clé, et chaque hausse en fait une nouvelle.
      categorie: 'decrets',
      sujet_type: 'dossier',
      requete: () => sql`
        select 'decret:' || l.jorftext_id || ':' || l.nb_mesures_appliquees as cle, l.dossier_uid as sujet_uid,
          null::text as libelle, null::date as date_evenement
        from application_lois l
        where l.dossier_uid is not null and coalesce(l.nb_mesures_appliquees, 0) > 0`,
    },
    // ── Élus ────────────────────────────────────────────────────────────────────────
    {
      // `votes_nominatifs` n'existe que sur les votes finaux et solennels (et motions).
      categorie: 'votes',
      sujet_type: 'elu',
      requete: (depuis) => sql`
        select distinct 'vote:' || s.uid || ':' || x.acteur as cle, x.acteur as sujet_uid, s.titre as libelle, s.date_scrutin::date as date_evenement
        from scrutins s
        cross join lateral jsonb_array_elements_text(
          coalesce(s.votes_nominatifs->'pour', '[]') || coalesce(s.votes_nominatifs->'contre', '[]')
          || coalesce(s.votes_nominatifs->'abstentions', '[]')) as x(acteur)
        where s.votes_nominatifs is not null and s.date_scrutin >= ${depuis}`,
    },
    {
      categorie: 'votes_amendements',
      sujet_type: 'elu',
      requete: (depuis) => sql`
        select distinct 'vote-amdt:' || v.uid || ':' || x.acteur as cle, x.acteur as sujet_uid, v.titre as libelle, v.date_scrutin::date as date_evenement
        from votes_amendements v
        cross join lateral jsonb_array_elements_text(
          coalesce(v.votes_nominatifs->'pour', '[]') || coalesce(v.votes_nominatifs->'contre', '[]')
          || coalesce(v.votes_nominatifs->'abstentions', '[]')) as x(acteur)
        where v.votes_nominatifs is not null and v.date_scrutin >= ${depuis}`,
    },
    {
      // Un amendement adopté de l'élu. Préfixe distinct de la catégorie du dossier : le
      // même amendement est aussi une nouveauté pour son texte.
      categorie: 'amendements',
      sujet_type: 'elu',
      requete: (depuis) => sql`
        select 'amdt-adopte-auteur:' || m.uid as cle, m.auteur_uid as sujet_uid, m.numero as libelle, m.date_amendement::date as date_evenement
        from amendements m
        where m.sort = 'adopte' and m.auteur_uid is not null and m.date_amendement >= ${depuis}`,
    },
    {
      // Amendements déposés : la table n'en garde que des comptes, par dossier et par
      // année de dépôt. Le compte de l'année entre dans la clé, comme pour les décrets.
      categorie: 'amendements',
      sujet_type: 'elu',
      requete: () => sql`
        select 'amdt-depose:' || e.acteur_uid || ':' || e.dossier_uid || ':' || ${String(anneeCourante)} || ':'
            || (e.deposes_par_annee ->> ${String(anneeCourante)}) as cle,
          e.acteur_uid as sujet_uid, null::text as libelle, null::date as date_evenement
        from dossier_amendements_elus e
        where coalesce((e.deposes_par_annee ->> ${String(anneeCourante)})::int, 0) > 0`,
    },
    {
      categorie: 'questions',
      sujet_type: 'elu',
      requete: (depuis) => sql`
        select 'question:' || q.uid as cle, q.uid_auteur as sujet_uid, q.titre as libelle, q.date_jo::date as date_evenement
        from questions q
        where q.uid_auteur is not null and q.date_jo >= ${depuis}`,
    },
    {
      // Propositions de loi déposées et rapports rendus, auteurs et rapporteurs confondus.
      categorie: 'textes',
      sujet_type: 'elu',
      requete: (depuis) => sql`
        select distinct 'texte:' || t.uid || ':' || x.acteur as cle, x.acteur as sujet_uid, t.titre_principal_court as libelle,
          t.date_depot::date as date_evenement
        from textes t
        cross join lateral unnest(coalesce(t.auteurs_refs, '{}') || coalesce(t.rapporteurs_refs, '{}')) as x(acteur)
        where t.date_depot >= ${depuis}`,
    },
    {
      // Une séance où l'élu a pris la parole, et non chaque prise de parole : un débat
      // d'amendements en compte des dizaines. Même filtre que la fiche de l'élu
      // (`filtreParolesElu`) : sans lui, présider une séance, une interjection de quelques
      // mots ou une parole de ministre alertaient comme une intervention.
      categorie: 'interventions',
      sujet_type: 'elu',
      requete: (depuis) => sql`
        select distinct 'seance:' || i.seance_uid || ':' || i.acteur_uid as cle, i.acteur_uid as sujet_uid,
          s.titre as libelle, s.date_seance::date as date_evenement
        from debat_seances s
        join debat_interventions i on i.seance_uid = s.uid
        where s.date_seance >= ${depuis} and i.acteur_uid is not null and ${filtreParolesElu()}`,
    },
  ];
}

/**
 * Passe de détection complète. `amorcerTout` amorce toutes les catégories sans notifier
 * (première mise en service, ou reprise après une longue panne).
 */
export async function detecter(options: { amorcerTout?: boolean } = {}): Promise<ResultatDetection> {
  const { annee, mois, jour } = aujourdhuiAParis();
  const aujourdhui = aujourdhuiAParisIso();
  const depuis = new Date(Date.UTC(annee, mois - 1, jour - FENETRE_JOURS)).toISOString().slice(0, 10);
  const purge = new Date(Date.UTC(annee, mois - 1, jour - PURGE_JOURS)).toISOString().slice(0, 10);

  const resultat: ResultatDetection = { parCategorie: {}, amorcees: [], parJeton: new Map() };

  // Les catégories déjà amorcées, lues une fois : deux sources partagent `amendements`,
  // et la seconde ne doit pas se croire amorcée par la première du même passage.
  const deja = new Set(
    (await sql<{ categorie: string }[]>`select distinct categorie from alertes_evenements_vus`).map((r) => r.categorie),
  );

  for (const src of sources(annee)) {
    const amorcer = options.amorcerTout || !deja.has(src.categorie);
    const [ligne] = await sql<{ total: number; suivis: Nouveaute[] & { jeton: string }[] }[]>`
      with nouveaux as (
        insert into alertes_evenements_vus (cle, categorie, sujet_type, sujet_uid, libelle, date_evenement, vu_le)
        select e.cle, ${src.categorie}, ${src.sujet_type}, e.sujet_uid, left(e.libelle, 300), e.date_evenement, ${aujourdhui}::date
        from (${src.requete(depuis)}) e
        where e.cle is not null and e.sujet_uid is not null
        on conflict (cle) do nothing
        returning sujet_type, sujet_uid, categorie
      )
      select
        (select count(*)::int from nouveaux) as total,
        ${amorcer
          ? sql`'[]'::jsonb`
          : sql`(select coalesce(jsonb_agg(jsonb_build_object('jeton', g.jeton, 'sujet_type', g.sujet_type,
                     'sujet_uid', g.sujet_uid, 'categorie', g.categorie, 'n', g.n)
                     order by g.jeton, g.sujet_type, g.sujet_uid), '[]'::jsonb)
               from (
                 select s.jeton, n.sujet_type, n.sujet_uid, n.categorie, count(*)::int as n
                 from nouveaux n
                 join alertes_suivis s
                   on s.sujet_type = n.sujet_type and s.sujet_uid = n.sujet_uid and n.categorie = any(s.categories)
                 group by s.jeton, n.sujet_type, n.sujet_uid, n.categorie
               ) g)`} as suivis`;

    resultat.parCategorie[src.categorie] = (resultat.parCategorie[src.categorie] ?? 0) + ligne.total;
    if (amorcer) {
      if (!resultat.amorcees.includes(src.categorie)) resultat.amorcees.push(src.categorie);
      continue;
    }
    for (const s of ligne.suivis as (Nouveaute & { jeton: string })[]) {
      const liste = resultat.parJeton.get(s.jeton) ?? [];
      // Deux sources de la même catégorie (amendements déposés et adoptés) sur le même
      // sujet s'additionnent.
      const existant = liste.find((x) => x.sujet_type === s.sujet_type && x.sujet_uid === s.sujet_uid && x.categorie === s.categorie);
      if (existant) existant.n += s.n;
      else liste.push({ sujet_type: s.sujet_type, sujet_uid: s.sujet_uid, categorie: s.categorie, n: s.n });
      resultat.parJeton.set(s.jeton, liste);
    }
  }

  // Les clés sans date (décrets, amendements déposés) n'ont pas de fenêtre : leur source les
  // rend chaque nuit tant que le compte ne bouge pas. Purgée sur son jour de vue, une telle clé
  // revenait comme nouveauté le lendemain et réalertait tous les 90 jours. Seules partent celles
  // des amendements déposés d'une année passée (4ᵉ champ de la clé), que la source ne rend plus.
  await sql`
    delete from alertes_evenements_vus
    where date_evenement < ${purge}::date
      or (date_evenement is null and cle like 'amdt-depose:%' and split_part(cle, ':', 4) < ${String(annee)})`;
  return resultat;
}

// « L'élu du jour » de l'accueil : un député ou un sénateur en mandat tiré au sort chaque
// jour, avec qui il est et ce qu'il fait. Entrée : le jour de Paris. Appelant :
// `(landing)/components/EluDuJour.tsx`. Chaque chiffre suit la règle de la fiche de
// l'élu ; une donnée absente vaut `null` ou un tableau vide, et son bloc disparaît.
// Une panne lève (D-136). Une régénération sur minuterie garde alors la version
// précédente de l'accueil ; après le marquage de `/api/revalidate`, la visite rend 500
// jusqu'au retour de la base (voir `app/api/revalidate/route.ts`).

import { sql, uneLigne } from '@/lib/db';
import { filtreParolesElu } from '@/lib/debats-texte';
import { resolveGroupeColor } from '@/lib/groupe-colors';
import { aujourdhuiAParisIso } from '@/lib/jour-paris';
import {
  DEBUT_DECOMPTE,
  PROCEDURE_HAUTE_COUR,
  dateDuMandat,
  debutFenetre,
  type DateMandat,
} from '@/lib/mandats-nationaux';
import { estOrigineGouvernementale } from '@/lib/origine-gouvernementale';

/** Scrutins finaux sous lesquels un taux de participation ne se publie pas, le seuil de
 *  `/Facts/participation` (D-172). */
const MIN_SCRUTINS = 50;

/** Amendements déposés sous lesquels un taux d'adoption ne se publie pas : un ou deux
 *  amendements feraient un 0 % ou un 100 % qui ne dit rien. */
const MIN_AMENDEMENTS = 10;

/** Les deux titres d'un scrutin ou d'un dossier, que départage `titreDossier`. */
type Titres = { titre: string | null; titre_en: string | null };

/** Le dernier scrutin public où l'élu a voté pour, contre ou s'est abstenu. */
export type DernierVote = Titres & {
  uid: string;
  date_scrutin: string;
  sort_code: string | null;
  position: 'pour' | 'contre' | 'abstentions';
};

/** La dernière séance où l'élu a pris la parole sur un texte. */
export type DernierePrise = Titres & { dossier_uid: string; seance_uid: string; date_seance: string };

/** Le texte le plus récent que l'élu a déposé ou rapporté. */
export type DernierTexte = Titres & { dossier_uid: string; date: string; role: 'depose' | 'rapporteur' };

/** Tout ce que montre la section pour l'élu tiré, rendu par `lireEluDuJour`. */
export type EluDuJour = {
  uid: string;
  prenom: string | null;
  nom: string | null;
  civ: string | null;
  chambre: 'AN' | 'SN';
  url_profil_officiel: string | null;
  email: string | null;
  groupe: { uid: string; libelle: string; couleur: string } | null;
  departement: string | null;
  numCirco: string | null;
  age: number | null;
  profession: string | null;
  dateMandat: DateMandat | null;
  /** Thèmes bruts de `themes_elus_mv`, dans l'ordre, à traduire par `libelleTheme`. */
  themes: string[];
  dernierVote: DernierVote | null;
  dernierePrise: DernierePrise | null;
  dernierTexte: DernierTexte | null;
  /** Participation aux votes finaux et moyenne de sa chambre, en %. */
  participation: { taux: number; moyenne: number | null } | null;
  /** Amendements dont l'élu est l'auteur (D-283) ; `moyenne` est la part des adoptés
   *  parmi tous les déposés des élus en exercice de sa chambre, entre 0 et 1. */
  amendements: { adoptes: number; deposes: number; moyenne: number | null } | null;
};

/** La ligne d'`acteurs` de l'élu tiré, son groupe joint, telle que `lireEluDuJour` la lit. */
type Acteur = {
  uid: string;
  prenom: string | null;
  nom: string | null;
  civ: string | null;
  age: number | null;
  libelle_profession: string | null;
  departement_election: string | null;
  num_circo: string | null;
  url_profil_officiel: string | null;
  email: string | null;
  est_depute_actuel: boolean | null;
  est_senateur_actuel: boolean | null;
  date_debut_mandat: string | null;
  periodes_mandat_assemblee: unknown;
  mandats: unknown;
  taux_participation_votes_finaux: number | null;
  scrutins_finaux_pendant_mandat: number | null;
  nb_amendements_auteur: number | null;
  amendements_par_sort: { adopte: number } | null;
  groupe: { uid: string; libelle: string | null; couleur_associee: string | null } | null;
};

/**
 * L'uid tiré pour un jour (`2026-12-04`) : le plus petit condensé `md5(uid + jour)` parmi
 * les parlementaires en exercice. Sans mémoire ni table : le même jour rend le même élu,
 * et un élu peut revenir avant que tous soient passés.
 */
async function tirer(jour: string): Promise<string | null> {
  const [ligne] = await sql<{ uid: string }[]>`
    select uid from acteurs
    where est_depute_actuel or est_senateur_actuel
    order by md5(uid || ${jour}::text), uid
    limit 1`;
  return ligne?.uid ?? null;
}

/** Le dernier vote exprimé depuis `depuis`, départagé comme la liste de la fiche. */
async function dernierVote(uid: string, depuis: string): Promise<DernierVote | null> {
  const [ligne] = await sql<DernierVote[]>`
    select uid, titre, titre_en, date_scrutin, sort_code, "position"
    from positions_scrutins_elu(p_uid => ${uid})
    where "position" in ('pour', 'contre', 'abstentions') and date_scrutin >= ${depuis}::date
    order by date_scrutin desc, uid
    limit 1`;
  return ligne ?? null;
}

/** La dernière prise de parole sur un texte depuis `depuis`, au sens de la fiche
 *  (`filtreParolesElu`), et départagée comme sa liste de dossiers. */
async function dernierePrise(uid: string, depuis: string): Promise<DernierePrise | null> {
  const [ligne] = await sql<DernierePrise[]>`
    select i.dossier_uid, s.uid as seance_uid, s.date_seance, d.titre, d.titre_en
    from debat_interventions i
    join debat_seances s on s.uid = i.seance_uid
    join dossiers_legislatifs d on d.uid = i.dossier_uid
    where i.acteur_uid = ${uid}
      and ${filtreParolesElu()}
      and s.date_seance >= ${depuis}::date
    order by s.date_seance desc, i.dossier_uid, s.uid, i.id desc
    limit 1`;
  return ligne ?? null;
}

/**
 * Le texte le plus récent déposé ou rapporté depuis `depuis`, avec les règles de « Ses
 * textes » sur la fiche (`les-elus/[uid]/page.tsx`) : déposé comme initiateur déclaré du
 * dossier ou auteur de son texte de dépôt initial (hors Haute Cour) ; rapporté par un
 * rapport ou un avis, hors annexe, daté dans la législature de sa chambre. Un projet de
 * loi signé comme ministre n'est pas un texte déposé par le parlementaire : il est écarté.
 * Un écart avec la fiche : le rapport d'un élu sur un texte qu'il a déposé compte ici
 * comme rapporté à la date du rapport, alors que la fiche le range sous les seuls dépôts.
 */
async function dernierTexte(uid: string, depuis: string): Promise<DernierTexte | null> {
  const lignes = await sql<(DernierTexte & { textes_associes_refs: string[] | null })[]>`
    with candidats as (
      select d.uid as dossier_uid, d.date_depot as date, 'depose' as role
      from dossiers_legislatifs d
      where d.initiateur_acteur_ref = ${uid}
      union
      select d.uid, d.date_depot, 'depose'
      from textes t
      join dossiers_legislatifs d on d.uid = t.dossier_ref
      where t.auteurs_refs @> array[${uid}]::text[]
        and t.depot_code = 'INITDEP'
        and d.procedure_libelle <> ${PROCEDURE_HAUTE_COUR}
      union
      select t.dossier_ref, t.date_depot, 'rapporteur'
      from textes t
      where t.rapporteurs_refs @> array[${uid}]::text[]
        and (t.type_libelle ilike '%rapport%' or t.type_libelle = 'Avis')
        and coalesce(t.denomination, '') not ilike 'annexe%'
        and t.chambre is not null
        and t.date_depot >= case when t.chambre = 'Sénat'
          then ${DEBUT_DECOMPTE.SN}::date else ${DEBUT_DECOMPTE.AN}::date end
    )
    select c.dossier_uid, c.date, c.role, d.titre, d.titre_en, d.textes_associes_refs
    from candidats c
    join dossiers_legislatifs d on d.uid = c.dossier_uid
    where c.date >= ${depuis}::date
    order by c.date desc, c.role, c.dossier_uid`;
  const retenu = lignes.find((l) => l.role === 'rapporteur' || !estOrigineGouvernementale(l.textes_associes_refs));
  if (!retenu) return null;
  const { textes_associes_refs: _refs, ...texte } = retenu;
  void _refs;
  return texte;
}

/** Moyenne de participation aux votes finaux de la chambre, la même que sur les fiches. */
async function moyenneParticipation(chambre: 'AN' | 'SN'): Promise<number | null> {
  const [ligne] = await sql<{ v: { taux_participation_votes_finaux_moyen: number | null } | null }[]>`
    select ${chambre === 'AN' ? sql`get_assembly_averages()` : sql`get_senate_averages()`} as v`;
  return ligne?.v?.taux_participation_votes_finaux_moyen ?? null;
}

/** Part des amendements adoptés parmi tous ceux déposés par les élus en exercice de la chambre. */
async function moyenneAdoption(chambre: 'AN' | 'SN'): Promise<number | null> {
  const ligne = await uneLigne(sql<{ part: number | null }[]>`
    select sum((amendements_par_sort->>'adopte')::int)::float8
      / nullif(sum(nb_amendements_auteur), 0)::float8 as part
    from acteurs
    where ${chambre === 'AN' ? sql`est_depute_actuel` : sql`est_senateur_actuel`}`, 'acteurs (adoption de la chambre)');
  return ligne.part;
}

/** L'élu tiré pour `jour` et tout ce que sa section montre, ou `null` sans parlementaire
 *  en exercice. */
export async function lireEluDuJour(jour: string = aujourdhuiAParisIso()): Promise<EluDuJour | null> {
  const uid = await tirer(jour);
  if (!uid) return null;
  const acteur = await uneLigne(sql<Acteur[]>`
    select a.uid, a.prenom, a.nom, a.civ, a.age, a.libelle_profession, a.departement_election,
      a.num_circo, a.url_profil_officiel, a.email, a.est_depute_actuel, a.est_senateur_actuel,
      a.date_debut_mandat, a.periodes_mandat_assemblee, a.mandats,
      a.taux_participation_votes_finaux, a.scrutins_finaux_pendant_mandat,
      a.nb_amendements_auteur, a.amendements_par_sort,
      (select jsonb_build_object('uid', o.uid, 'libelle', o.libelle, 'couleur_associee', o.couleur_associee)
        from organes o where o.uid = a.groupe) as groupe
    from acteurs a
    where a.uid = ${uid}`, 'acteurs (élu du jour)');
  const chambre: 'AN' | 'SN' = acteur.est_depute_actuel ? 'AN' : 'SN';
  // `debutFenetre` ne rend `null` que hors mandat, que le tirage exclut.
  const depuis = debutFenetre(acteur) ?? DEBUT_DECOMPTE[chambre];

  const [themes, vote, prise, texte, moyennePart, moyenneAmend] = await Promise.all([
    sql<{ theme: string }[]>`
      select theme from themes_elus_mv where uid = ${uid} order by rang limit 3`,
    dernierVote(uid, depuis),
    dernierePrise(uid, depuis),
    dernierTexte(uid, depuis),
    moyenneParticipation(chambre),
    moyenneAdoption(chambre),
  ]);
  const taux = acteur.taux_participation_votes_finaux;
  const deposes = acteur.nb_amendements_auteur ?? 0;

  return {
    uid,
    prenom: acteur.prenom,
    nom: acteur.nom,
    civ: acteur.civ?.trim() || null,
    chambre,
    url_profil_officiel: acteur.url_profil_officiel,
    email: acteur.email,
    groupe: acteur.groupe?.libelle
      ? { uid: acteur.groupe.uid, libelle: acteur.groupe.libelle, couleur: resolveGroupeColor(acteur.groupe.couleur_associee) }
      : null,
    departement: acteur.departement_election,
    numCirco: acteur.num_circo,
    age: acteur.age,
    profession: acteur.libelle_profession,
    dateMandat: dateDuMandat(acteur),
    themes: themes.map((l) => l.theme),
    dernierVote: vote,
    dernierePrise: prise,
    dernierTexte: texte,
    // `taux` est vide chez un président de chambre (D-124).
    participation: taux != null && (acteur.scrutins_finaux_pendant_mandat ?? 0) >= MIN_SCRUTINS
      ? { taux, moyenne: moyennePart }
      : null,
    amendements: acteur.amendements_par_sort && deposes >= MIN_AMENDEMENTS
      ? { adoptes: acteur.amendements_par_sort.adopte, deposes, moyenne: moyenneAmend }
      : null,
  };
}

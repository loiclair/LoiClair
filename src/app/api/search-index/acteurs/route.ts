// src/app/api/search-index/acteurs/route.ts
// Index complet des acteurs (élus + gouvernement) pour la recherche client-side.
// Recherche 100 % keyword, comme celle des dossiers. Invalidée par `/api/revalidate`
// à la fin du run de nuit ; la minuterie de 24 h ne sert que de filet.

import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { empreinte } from '@/lib/search/dossier-resumes';
import { chambreEnExercice, derniereFonctionQuittee, gouvernementPasse, presidencePassee, type PeriodeGouvernement, type PeriodePresidence } from '@/lib/presidence-groupe';

export const revalidate = 86400;

type ActeurRow = {
  uid: string;
  prenom: string | null;
  nom: string | null;
  civ: string | null;
  en_exercice: boolean | null;
  est_depute_actuel: boolean | null;
  est_senateur_actuel: boolean | null;
  est_ministre_actuel: boolean | null;
  qualite_actuelle: string | null;
  departement_election: string | null;
  libelle_profession: string | null;
  ministere: string | null;
  url_profil_officiel: string | null;
  groupe_uid: string | null;
  groupe: { libelle: string | null; libelle_abrege: string | null } | null;
  est_president_groupe: boolean;
  periodes_president_groupe: PeriodePresidence[] | null;
  periodes_gouvernement: PeriodeGouvernement[] | null;
  ancien_membre_gouvernement: boolean;
  bilan_annee: number | null;
};

export async function GET() {
  let rows: ActeurRow[];
  try {
    // `groupe_uid` relit la colonne `groupe` sous un autre nom, `groupe` désignant
    // l'objet du groupe (`null` pour un élu sans groupe). `est_president_groupe`
    // reprend la règle de la vue `activite_elus_mv` (présidence d'un groupe `GP` ou
    // `GROUPESENAT` encore ouverte), pour la pastille des cartes de `/les-elus`, en
    // exigeant comme `presidenceGroupe` de la fiche que le mandat porte sur le groupe
    // actuel de l'élu : la carte et l'en-tête de la fiche disent alors la même chose.
    // `ancien_membre_gouvernement` vient de la vue, par `to_jsonb` pour qu'une base sans
    // la colonne rende `false` au lieu de lever ; comme sur la fiche, un président de
    // groupe ou de chambre n'en porte pas la pastille.
    // `bilan_annee` est la dernière année gelée dans `bilans_annuels` pour l'élu
    // (LOI-135) : le lien « Bilan » de la carte n'apparaît que s'il en a une.
    rows = await sql<ActeurRow[]>`
      select a.uid, a.prenom, a.nom, a.civ, a.en_exercice, a.est_depute_actuel, a.est_senateur_actuel,
        a.est_ministre_actuel, a.qualite_actuelle, a.departement_election, a.libelle_profession,
        a.ministere, a.url_profil_officiel, a.groupe as groupe_uid, a.periodes_president_groupe,
        a.periodes_gouvernement,
        exists (
          select 1 from activite_elus_mv v
          where v.uid = a.uid and to_jsonb(v) ->> 'ancien_membre_gouvernement' = 'true'
            and not v.est_president_groupe and not v.est_president_chambre
        ) as ancien_membre_gouvernement,
        (select jsonb_build_object('libelle', o.libelle, 'libelle_abrege', o.libelle_abrege) from organes o where o.uid = a.groupe) as groupe,
        exists (
          select 1 from jsonb_array_elements(coalesce(a.mandats, '[]'::jsonb)) m
          where m->>'typeOrgane' in ('GP', 'GROUPESENAT')
            and m->'infosQualite'->>'codeQualite' = 'Président'
            and m->>'dateFin' is null
            and m->'organes'->>'organeRef' = a.groupe
        ) as est_president_groupe,
        (select max(b.annee) from bilans_annuels b where b.uid = a.uid) as bilan_annee
      from acteurs a
      where a.en_exercice = true
      order by a.uid`;
  } catch (error) {
    console.error('[search-index/acteurs]', error);
    // Relancée, jamais rendue en réponse 500 : Next met en cache ISR toute réponse rendue,
    // statut compris, et une coupure passagère de la base pendant la revalidation casserait
    // la recherche des nouveaux visiteurs pendant 24 h. Sur une régénération par la
    // minuterie, une exception garde l'ancien index.
    // Après le marquage de `/api/revalidate`, Next ne relit plus cette copie : la route
    // rend 500 tant que la base ne répond pas.
    throw new Error('[search-index/acteurs] lecture des acteurs impossible');
  }

  // Résoudre les libellés ministère (pas de FK sur la colonne `ministere`). Lève sur
  // une panne, pour la même raison que la lecture des acteurs plus haut : un index sans
  // libellés de ministère resterait en cache sans que rien ne le signale.
  const ministereUids = [...new Set(rows.map((a) => a.ministere).filter((u): u is string => !!u))];
  const ministereMap = new Map<string, string>();
  if (ministereUids.length > 0) {
    const organes = await sql<{ uid: string; libelle: string | null }[]>`
      select uid, libelle from organes where uid = any(${ministereUids})`;
    for (const o of organes) {
      if (o.libelle) ministereMap.set(o.uid, o.libelle);
    }
  }

  const acteurs = rows.map((a) => {
    const groupe = a.groupe;
    const chambre = chambreEnExercice(a);
    const quittee = chambre === null ? null : derniereFonctionQuittee(
      presidencePassee(a.periodes_president_groupe, chambre),
      a.ancien_membre_gouvernement ? gouvernementPasse(a.periodes_gouvernement, chambre) : null,
    );
    return {
      uid: a.uid,
      prenom: a.prenom ?? null,
      nom: a.nom ?? null,
      civ: a.civ ?? null,
      groupe_libelle: groupe?.libelle ?? null,
      // Le nom du fichier de logo (`public/images/groupes/{uid}.*`). La colonne
      // `groupe` est relue sous ce nom : `groupe` désigne déjà la jointure.
      groupe_uid: a.groupe_uid ?? null,
      departement_election: a.departement_election ?? null,
      libelle_profession: a.libelle_profession ?? null,
      ministere_libelle: a.ministere ? ministereMap.get(a.ministere) ?? null : null,
      en_exercice: !!a.en_exercice,
      est_depute_actuel: !!a.est_depute_actuel,
      est_senateur_actuel: !!a.est_senateur_actuel,
      est_ministre_actuel: !!a.est_ministre_actuel,
      qualite_actuelle: a.qualite_actuelle ?? null,
      // Porté seulement quand il est vrai (champ optionnel d'`ActeurMeta`) : un
      // `false` sur chacun des ~900 élus gonflerait l'index pour une vingtaine de oui.
      ...(a.est_president_groupe ? { est_president_groupe: true } : {}),
      ...(quittee?.type === 'presidence' ? { ancien_president_groupe: true } : {}),
      ...(quittee?.type === 'gouvernement' ? { ancien_membre_gouvernement: true } : {}),
      // Le sigle remplace le nom du groupe sur la ligne qui porte une pastille.
      ...((a.est_president_groupe || quittee) && groupe?.libelle_abrege
        ? { groupe_abrege: groupe.libelle_abrege }
        : {}),
      // Sert à dériver l'URL du portrait officiel (`photoElu`), et n'est donc
      // porté que par les sénateurs : côté Assemblée l'`uid` suffit, et
      // embarquer 577 URL de fiches gonflerait l'index pour rien.
      url_profil_officiel: a.est_senateur_actuel ? a.url_profil_officiel ?? null : null,
      // Dernier bilan annuel gelé (LOI-135), porté seulement quand il existe : un élu
      // entré après le gel n'en a pas, et la carte n'affiche alors aucun lien.
      ...(a.bilan_annee ? { bilan_annee: Number(a.bilan_annee) } : {}),
    };
  });

  // La version pilote le cache IndexedDB du client, qui garde sa copie tant qu'elle
  // n'a pas bougé. Elle valait la date du jour (UTC) plus un numéro de schéma tenu à
  // la main : un groupe changé par le run de nuit n'atteignait pas un visiteur venu
  // plus tôt le même jour. L'empreinte change exactement quand le payload change,
  // forme comprise, comme celle de l'index des dossiers. Les lignes arrivent triées
  // par uid, l'empreinte est donc stable d'une génération à l'autre.
  const version = empreinte(acteurs);

  const res = NextResponse.json({ version, acteurs });
  res.headers.set(
    'Cache-Control',
    'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400'
  );
  return res;
}

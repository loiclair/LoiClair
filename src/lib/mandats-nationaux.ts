// Lecture des mandats nationaux en cours d'un élu, tirés du jsonb `acteurs.mandats`
// et, pour un sénateur, de la table `mandats_senat`, avec la date du mandat en cours et
// les bornes où il se compte. Entrées : ces deux sources, les libellés d'organes
// (`libellesOrganes`) et les colonnes de mandat d'`acteurs`. Appelants : la fiche élu
// (`les-elus/[uid]/page.tsx`) et l'élu du jour de l'accueil (`lib/elu-du-jour.ts`).
import type { PeriodeMandat } from '@/hooks/useMesElus';
import { sql } from '@/lib/db';
import { LEGISLATURE_17_START } from '@/lib/facts-shared';
import { premierDebutPeriode } from '@/lib/mandat-actuel';

/**
 * Le bloc où se range une ligne de la section « Ses mandats » : le siège de
 * parlementaire et les mandats locaux (`mandat`), ce que l'élu exerce dans sa
 * chambre ou au Gouvernement (`fonction`), les organismes dont il est membre
 * (`appartenance` : groupes d'études et d'amitié, assemblées internationales,
 * organismes extérieurs, parti). Fixée par `TYPES_MANDAT`.
 */
export type NatureMandat = 'mandat' | 'fonction' | 'appartenance';

/**
 * Les mandats nationaux en cours, tirés du jsonb `mandats` et rangés du plus
 * structurant au plus accessoire.
 *
 * Le rang ordonne chaque bloc de la fiche, du plus structurant au plus
 * accessoire. Le fil montre les cinq premières lignes des deux premiers blocs
 * non vides, mandats et fonctions le plus souvent ; les appartenances (une
 * dizaine de groupes d'amitié et autant de groupes d'études chez un député)
 * restent alors dans le tiroir.
 *
 * `cle` porte une clé de traduction et non un libellé : « Commission
 * permanente » doit devenir « Standing committee » côté anglais. Les types que
 * ce tableau ne nomme pas retombent sur `autre`, ce qui vaut mieux qu'un code
 * d'organe affiché tel quel.
 *
 * `nature` range la ligne dans l'un des trois blocs de la fiche. Additionnés
 * sous le seul mot « mandats », un député affichait « 24 mandats en cours »
 * (Éric Ciotti) alors qu'il n'en détient qu'un au sens du cumul, plus ses
 * mandats locaux : le reste est ce qu'il fait dans sa chambre (`fonction`) ou
 * ce dont il est membre sans y exercer de pouvoir de décision (`appartenance`).
 */
const TYPES_MANDAT: Record<string, { cle: string; rang: number; nature: NatureMandat }> = {
  ASSEMBLEE: { cle: 'chambre', rang: 0, nature: 'mandat' },
  SENAT: { cle: 'chambre', rang: 0, nature: 'mandat' },
  GP: { cle: 'groupe', rang: 1, nature: 'fonction' },
  GROUPESENAT: { cle: 'groupe', rang: 1, nature: 'fonction' },
  COMPER: { cle: 'commission', rang: 2, nature: 'fonction' },
  COMSENAT: { cle: 'commission', rang: 2, nature: 'fonction' },
  COMNL: { cle: 'commissionSpeciale', rang: 3, nature: 'fonction' },
  COMSPSENAT: { cle: 'commissionSpeciale', rang: 3, nature: 'fonction' },
  // Code propre au Sénat : l'Assemblée n'a pas de `typeOrgane` de commission
  // d'enquête, `sync_senat.py` en fabrique un depuis `com.typorgcod`. Sans lui,
  // les commissions d'enquête du Sénat s'afficheraient « Commission
  // permanente », l'import les rangeant toutes sous `COMSENAT` avant.
  COMENQSENAT: { cle: 'commissionEnquete', rang: 4, nature: 'fonction' },
  BUREAU: { cle: 'bureau', rang: 5, nature: 'fonction' },
  DELEGBUREAU: { cle: 'bureau', rang: 5, nature: 'fonction' },
  GOUVERNEMENT: { cle: 'gouvernement', rang: 6, nature: 'fonction' },
  MINISTERE: { cle: 'gouvernement', rang: 6, nature: 'fonction' },
  DELEG: { cle: 'delegation', rang: 7, nature: 'fonction' },
  DELEGSENAT: { cle: 'delegation', rang: 7, nature: 'fonction' },
  OFFPAR: { cle: 'office', rang: 8, nature: 'fonction' },
  CMP: { cle: 'cmp', rang: 9, nature: 'fonction' },
  MISINFO: { cle: 'mission', rang: 10, nature: 'fonction' },
  MISINFOPRE: { cle: 'mission', rang: 10, nature: 'fonction' },
  MISINFOCOM: { cle: 'mission', rang: 10, nature: 'fonction' },
  API: { cle: 'international', rang: 11, nature: 'appartenance' },
  ORGEXTPARL: { cle: 'extraParlementaire', rang: 12, nature: 'appartenance' },
  GE: { cle: 'groupeEtudes', rang: 13, nature: 'appartenance' },
  GEVI: { cle: 'groupeEtudes', rang: 13, nature: 'appartenance' },
  GA: { cle: 'groupeAmitie', rang: 14, nature: 'appartenance' },
  PARPOL: { cle: 'parti', rang: 15, nature: 'appartenance' },
};

const RANG_AUTRE = 16;

/**
 * Un type absent du tableau compte comme une fonction : ceux qu'on trouve sur
 * les mandats ouverts des élus en exercice (mesuré au 2026-09-15) sont `CNPS`
 * et `CNPE`, commissions spéciales et d'enquête de l'Assemblée, et `CONFPT`,
 * la Conférence des présidents, tous des organes où l'élu siège.
 */
const NATURE_AUTRE: NatureMandat = 'fonction';

/** Une ligne de la section « Ses mandats », rendue par `mandatsNationaux`. */
export type MandatNational = {
  id: string;
  categorie: string;
  nature: NatureMandat;
  libelle: string | null;
  qualite: string | null;
  dateDebut: string | null;
};

/**
 * Nettoie le nom d'un organe de ses précisions d'archivage. L'open data
 * distingue « Assemblée nationale de la 17ème législature » de celle d'avant, et
 * « Sénat (5ème République) » des Sénats des républiques précédentes. C'est
 * exact et sans intérêt en tête d'une liste de mandats tous en cours.
 */
function nettoyerLibelleOrgane(libelle: string): string {
  return libelle
    .replace(/\s*\(\s*\d+\s*(?:è|e|ème|eme)?\s*République\s*\)$/i, '')
    .replace(/\s+de la \d+\s*(?:è|e|ème|eme)?\s*législature$/i, '')
    .trim();
}

/**
 * La qualité exercée dans l'organe, si elle distingue vraiment son titulaire.
 *
 * Deux nettoyages, dans cet ordre. L'open data écrit « Président du » ou
 * « Membre de la » : l'article traîne parce que le nom de l'organe est censé
 * suivre, ce qui n'est pas le cas dans une pastille. Puis « Membre »,
 * « SENATEUR », « Député » tombent : c'est la qualité de l'immense majorité
 * des lignes, et la pastille de type le dit déjà. « Membre suppléant », lui,
 * reste : il dit quelque chose que les autres lignes ne disent pas.
 */
function qualiteSignificative(qualite: string | null): string | null {
  if (!qualite) return null;
  const propre = qualite.replace(/\s+(du|de la|de l'|des|de)$/i, '').trim();
  return /^(membre|s[ée]nateur|d[ée]put[ée])$/i.test(propre) ? null : propre || null;
}

/**
 * Une ligne de `mandats_senat` : les mandats internes au Sénat, que le dump du
 * Sénat publie et que l'open data de l'Assemblée, d'où vient le jsonb, résume à
 * une commission par sénateur.
 */
export type MandatSenatRow = {
  type: string;
  libelle: string;
  qualite: string | null;
  date_debut: string | null;
};

/**
 * Les types du jsonb que la source Sénat reprend intégralement. Dès qu'un
 * sénateur a des lignes dans `mandats_senat`, ceux-là sortent du jsonb : les
 * deux sources décrivent les mêmes organes sous des libellés différents
 * (« Commission de l'aménagement du territoire et du développement durable »
 * d'un côté, « Développement durable » de l'autre), donc en doublons qu'aucune
 * déduplication automatique ne peut reconnaître.
 *
 * `API` et `OFFPAR` en font partie : la table `delega` du Sénat, qui alimente
 * nos lignes `DELEGSENAT`, contient aussi les assemblées internationales et les
 * offices. Le recouvrement est total et les libellés diffèrent d'une
 * abréviation — « Section française de l'A.P.F. » d'un côté, « Section
 * française de l'Assemblée parlementaire de la francophonie » de l'autre — donc
 * 127 sénateurs verraient deux lignes pour le même siège. Prix payé : les six
 * sénateurs du « Groupe de travail sur les droits et libertés constitutionnels
 * à l'ère numérique », seul organe `OFFPAR` sans équivalent côté Sénat.
 *
 * `MISINFOCOM` en fait partie depuis que `com.typorgcod` distingue les natures
 * de commission : les missions communes d'information du Sénat arrivent
 * désormais sous ce code. Il ne filtre rien aujourd'hui, aucun sénateur en
 * exercice n'en portant dans le jsonb, mais une mission commune est par nature
 * partagée avec l'Assemblée, donc le premier cas produirait deux lignes.
 *
 * `CMP` reste, lui : aucune commission mixte paritaire ne survit aux filtres de
 * `import_mandats_senat`, leurs appartenances étant toutes closes.
 *
 * La chambre (`SENAT`) et le groupe politique (`GROUPESENAT`) restent au jsonb :
 * le dump du Sénat ne les publie pas dans ce périmètre.
 */
const TYPES_REPRIS_PAR_SENAT = new Set([
  'COMSENAT', 'COMSPSENAT', 'MISINFOCOM', 'DELEGSENAT', 'ORGEXTPARL', 'GE', 'GEVI', 'GA',
  'API', 'OFFPAR',
]);

/** Les lignes de mandats nationaux d'un élu, jsonb et `mandats_senat` réunis, une par
 *  organe et triées par rang puis libellé (règles au-dessus de `TYPES_MANDAT` et de
 *  `TYPES_REPRIS_PAR_SENAT`). Appelée par la fiche élu. */
export function mandatsNationaux(
  mandats: unknown,
  libelleParOrgane: Map<string, string>,
  mandatsSenat: MandatSenatRow[] = [],
): MandatNational[] {
  const remplaceParLeSenat = mandatsSenat.length > 0;

  const lignesJsonb = (Array.isArray(mandats) ? (mandats as Record<string, unknown>[]) : [])
    .filter((m) => !(remplaceParLeSenat
      && typeof m?.typeOrgane === 'string'
      && TYPES_REPRIS_PAR_SENAT.has(m.typeOrgane)))
    .map((m) => {
      const type = typeof m?.typeOrgane === 'string' ? m.typeOrgane : '';
      const connu = TYPES_MANDAT[type];
      const organes = m.organes as { organeRef?: string } | undefined;
      const infos = m.infosQualite as { libQualite?: string } | undefined;
      const qualite = infos?.libQualite?.trim() || null;
      const libelle = organes?.organeRef ? libelleParOrgane.get(organes.organeRef) ?? null : null;
      return {
        id: typeof m.uid === 'string' ? m.uid : `${type}-${organes?.organeRef ?? ''}`,
        organeRef: organes?.organeRef ?? '',
        categorie: connu?.cle ?? 'autre',
        nature: connu?.nature ?? NATURE_AUTRE,
        libelle: libelle ? nettoyerLibelleOrgane(libelle) : null,
        qualite: qualiteSignificative(qualite),
        dateDebut: typeof m.dateDebut === 'string' ? m.dateDebut : null,
        rang: connu?.rang ?? RANG_AUTRE,
      };
    });

  // Les lignes du Sénat prennent la même forme intermédiaire, pour que le tri
  // et la déduplication ci-dessous travaillent sur l'ensemble sans savoir d'où
  // vient quoi. `mandats_senat` reprend les codes `typeOrgane` de l'Assemblée :
  // `TYPES_MANDAT` les traduit donc sans nouvelle clé de traduction.
  const lignesSenat = mandatsSenat.map((m) => {
    const connu = TYPES_MANDAT[m.type];
    // Pas de référence d'organe côté Sénat : la clé primaire de la table fait
    // déjà l'unicité, on la reprend telle quelle comme identité de ligne.
    const id = `SEN-${m.type}-${m.libelle}`;
    return {
      id,
      organeRef: id,
      categorie: connu?.cle ?? 'autre',
      nature: connu?.nature ?? NATURE_AUTRE,
      libelle: m.libelle,
      qualite: qualiteSignificative(m.qualite),
      dateDebut: m.date_debut,
      rang: connu?.rang ?? RANG_AUTRE,
    };
  });

  const lignes = [...lignesJsonb, ...lignesSenat]
    .sort((a, b) => a.rang - b.rang || (a.libelle ?? '').localeCompare(b.libelle ?? ''));

  // Un même organe porte souvent deux mandats ouverts : l'appartenance et la
  // fonction qu'on y exerce. Un président de groupe en a un « Membre du » et un
  // « Président du », qui produiraient deux lignes jumelles dont l'une ne dirait
  // rien. On n'en garde qu'une, celle qui porte la fonction.
  const parOrgane = new Map<string, (typeof lignes)[number]>();
  for (const ligne of lignes) {
    const cle = ligne.organeRef || ligne.id;
    const retenue = parOrgane.get(cle);
    if (!retenue || (!retenue.qualite && ligne.qualite)) parOrgane.set(cle, ligne);
  }

  return Array.from(parOrgane.values())
    .sort((a, b) => a.rang - b.rang || (a.libelle ?? '').localeCompare(b.libelle ?? ''))
    .map((m) => ({
      id: m.id,
      categorie: m.categorie,
      nature: m.nature,
      libelle: m.libelle,
      qualite: m.qualite,
      dateDebut: m.dateDebut,
    }));
}

/**
 * Les libellés des organes que citent les mandats du jsonb, qui ne portent que des
 * références. Même pattern que le portefeuille ministériel de la fiche, sur les organes
 * de tous les mandats. Aucune requête quand le jsonb n'en cite aucun.
 */
export async function libellesOrganes(mandats: unknown): Promise<Map<string, string>> {
  const refs = Array.isArray(mandats)
    ? Array.from(new Set(
        (mandats as Record<string, unknown>[])
          .map((m) => (m.organes as { organeRef?: string } | undefined)?.organeRef)
          .filter((ref): ref is string => typeof ref === 'string'),
      ))
    : [];
  const libelleParOrgane = new Map<string, string>();
  if (refs.length > 0) {
    const organes = await sql<{ uid: string; libelle: string | null }[]>`
      select uid, libelle
      from organes
      where uid = any(${refs})`;
    for (const o of organes) {
      if (o.libelle) libelleParOrgane.set(o.uid, o.libelle);
    }
  }
  return libelleParOrgane;
}

/** La date d'ouverture du mandat en cours et son sens : `election` se lit « Élu
 * le », `fonction` « En fonction depuis le ». Choisie par `dateDuMandat`. */
export interface DateMandat {
  date: string;
  nature: 'election' | 'fonction';
}

/**
 * La date qui ouvre le mandat en cours, et ce qu'elle veut dire : la même date,
 * sous le même libellé, en tête de fiche et sur la ligne de chambre de la liste
 * des mandats. Trois dates différentes s'y côtoyaient avant, sans que rien ne
 * dise laquelle était quoi.
 *
 * `election` pour un député élu, aux élections générales ou à une partielle :
 * c'est alors `dateDebut` du mandat ASSEMBLEE, le jour du scrutin (30 juin ou
 * 7 juillet 2024 pour les générales). Un ancien ministre revenu siéger compte
 * aussi comme élu, sa date restant celle de son élection.
 *
 * `fonction` sinon, avec `date_debut_mandat` (la prise de fonction effective) :
 * - pour un suppléant (`causeMandat` « remplacement d'un député… »), dont
 *   `dateDebut` porte l'élection de son titulaire et non son arrivée ;
 * - pour un sénateur, dont l'open data ne publie pas la cause du mandat et dont
 *   `dateDebut` est l'installation (le plus souvent 1ᵉʳ octobre 2020 ou
 *   2 octobre 2023), pas le jour du scrutin, et varie d'une ligne à l'autre
 *   quand deux mandats SENAT restent ouverts.
 *
 * `null` hors mandat parlementaire : chez un ministre, `date_debut_mandat` garde
 * la prise de fonction de l'ancien mandat de député, qu'afficher à côté de
 * « Ministre » ferait lire comme le début de ses fonctions au Gouvernement.
 */
export function dateDuMandat(acteur: {
  est_depute_actuel?: boolean | null;
  est_senateur_actuel?: boolean | null;
  date_debut_mandat?: string | null;
  mandats?: unknown;
}): DateMandat | null {
  if (!acteur.est_depute_actuel && !acteur.est_senateur_actuel) return null;

  if (acteur.est_depute_actuel && Array.isArray(acteur.mandats)) {
    const siege = (acteur.mandats as Record<string, unknown>[])
      .find((m) => m?.typeOrgane === 'ASSEMBLEE' && !m?.dateFin);
    const cause = (siege?.election as { causeMandat?: string } | undefined)?.causeMandat?.trim();
    if (siege && typeof siege.dateDebut === 'string' && cause && !/^remplacement/i.test(cause)) {
      return { date: siege.dateDebut, nature: 'election' };
    }
  }

  return acteur.date_debut_mandat ? { date: acteur.date_debut_mandat, nature: 'fonction' } : null;
}

/**
 * Bornes du décompte des jours actifs, recopiées de `activite_elus_mv`
 * (migration `2026-09-09_dossiers_inities_tous_auteurs.sql`) : ouverture de la
 * 17ᵉ législature à l'Assemblée, dernier renouvellement au Sénat. À changer
 * avec la vue, sinon la fiche annonce un décompte que le score ne fait pas.
 */
export const DEBUT_DECOMPTE: Record<'AN' | 'SN', string> = { AN: LEGISLATURE_17_START, SN: '2023-10-02' };

/**
 * Procédure Haute Cour, écartée des dossiers déposés comme dans `activite_elus_mv` :
 * l'article 68 impose la signature d'un dixième des membres, et la source les liste
 * tous comme auteurs du texte de dépôt. Seul l'initiateur déclaré compte.
 */
export const PROCEDURE_HAUTE_COUR = 'Responsabilité pénale du président de la république';

/**
 * La date d'où partent les jours actifs affichés sur la fiche, calculée comme la
 * vue `activite_elus_mv` : le début de la première période de mandat qui court
 * encore à la borne de la chambre, ramené à cette borne ; sans période, la prise
 * de fonction si elle est plus tardive que la borne.
 *
 * Prendre la prise de fonction seule datait mal les anciens ministres : l'import
 * la garde au mandat rouvert à leur retour, pendant que la vue compte aussi leurs
 * jours d'avant le Gouvernement (« 984 jours actifs comptés depuis le 24 janvier
 * 2025 » chez Agnès Canayer, qui siège depuis 2023). Comparaisons de chaînes ISO,
 * donc chronologiques.
 */
export function debutDuDecompte(
  chambre: 'AN' | 'SN',
  dateDebutMandat: string | null,
  periodes: PeriodeMandat[] | null | undefined,
): string {
  const borne = DEBUT_DECOMPTE[chambre];
  // Une période sans début part de la borne, comme `GREATEST(debut, borne)` dans la
  // vue, qui ignore un NULL : l'écarter ferait retomber la fiche sur la prise de fonction.
  const debuts = (periodes ?? [])
    .filter((p) => !p.fin || p.fin > borne)
    .map((p) => (p.debut && p.debut > borne ? p.debut : borne))
    .sort();
  const depart = debuts[0] ?? dateDebutMandat;
  return depart && depart > borne ? depart : borne;
}

/**
 * Le début de la fenêtre où se comptent les dossiers déposés et les rapports d'un élu
 * en exercice, recopié du `debut_fenetre` de `activite_elus_mv` (migration
 * `2026-10-15_activite_mandat_chambre_actuelle.sql`) : la plus tardive entre la borne
 * de sa chambre et le premier début de ses périodes de mandat, la prise de fonction à
 * défaut de période. À changer avec la vue, sinon « Ses textes » et le score ne
 * comptent plus les mêmes dossiers. `null` hors mandat parlementaire (ministre, ancien
 * élu) : sans mandat en cours, la section garde tout son historique.
 *
 * Ce n'est pas `debutDuDecompte`, ci-dessus, qui écarte les périodes closes avant la borne. Les
 * deux divergent chez un élu dont une période s'est close avant la borne : le décompte
 * des jours part de la période suivante, la fenêtre de la borne, comme dans la vue.
 */
export function debutFenetre(acteur: {
  est_depute_actuel?: boolean | null;
  est_senateur_actuel?: boolean | null;
  date_debut_mandat?: string | null;
  periodes_mandat_assemblee?: unknown;
}): string | null {
  if (!acteur.est_depute_actuel && !acteur.est_senateur_actuel) return null;
  const borne = DEBUT_DECOMPTE[acteur.est_depute_actuel ? 'AN' : 'SN'];
  // `min()` de la vue ignore un début NULL, et rend NULL sans période : alors la prise
  // de fonction prend le relais, comme son `COALESCE`.
  const premier = premierDebutPeriode(acteur.periodes_mandat_assemblee)
    ?? acteur.date_debut_mandat?.slice(0, 10) ?? null;
  return premier && premier > borne ? premier : borne;
}

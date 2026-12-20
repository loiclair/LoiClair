// Journal public des corrections de données, rendu par
// `/documentation/corrections`. Les entrées s'écrivent à la main, et le fichier
// grossit d'une entrée à chaque erreur constatée.
//
// Les textes vivent ici plutôt que dans `src/messages/*.json` pour deux
// raisons. Un namespace du catalogue qu'un composant client vient à lire part
// au navigateur sur chaque page du site, landing comprise
// (`src/i18n/messages-client.ts`), et un journal qui n'a pas de fin n'y a pas
// sa place : ici, il n'en court pas le risque. Et les deux langues tenues dans la même
// entrée rendent la parité FR/EN impossible à oublier, là où le catalogue ne la
// vérifie qu'après coup.
//
// Contrainte d'import : seul un Server Component lit ce module, sans quoi les
// deux langues partiraient chez tous les visiteurs.
//
// Trois règles de rédaction, qui comptent plus que le format :
//   1. Aucun nom propre. On décrit la classe d'erreur, jamais la personne
//      qu'elle a touchée : republier le nom d'un élu à qui on a attribué le
//      mandat d'un homonyme referait l'erreur sur la page qui la corrige.
//   2. Une date d'entrée corrigée est celle du correctif, jamais celle où
//      l'affichage a changé : un correctif de pipeline ne se voit qu'au run
//      nocturne suivant.
//   3. Rien n'entre ici sur la seule foi d'un signalement. Une entrée
//      `en-cours` dit une erreur que l'on a soi-même reproduite : publier un
//      doute non vérifié sur une donnée qui s'avère juste coûte plus cher que
//      d'attendre une journée de plus.

export type CorrectionScope = 'score' | 'fiche-elu' | 'votes' | 'faits' | 'textes'

// `en-cours` : erreur constatée et reconnue, correctif pas encore en ligne. Le
// statut change ce que la page écrit autour des deux colonnes, pas leur rôle :
// `before` reste ce qui s'affiche ou s'affichait, `after` ce qui le remplace ou
// va le remplacer.
export type CorrectionStatus = 'corrige' | 'en-cours'

type CorrectionTexte = {
  title: string
  before: string
  after: string
}

export type Correction = {
  id: string
  // Entrée corrigée : date du correctif. Entrée en cours : date du constat.
  date: string
  status: CorrectionStatus
  scope: CorrectionScope
  // Page du site où la donnée corrigée se lit, sans préfixe de langue : le
  // `Link` de `@/i18n/navigation` pose celui de la locale courante. Une
  // correction qui touche plusieurs pages désigne la plus représentative, celle
  // où le lecteur pourra constater le changement lui-même.
  href: string
  fr: CorrectionTexte
  en: CorrectionTexte
}

export const CORRECTIONS: Correction[] = [
  {
    id: 'titres-dossiers-type-redouble',
    date: '2026-12-03',
    status: 'corrige',
    scope: 'textes',
    href: '/dossiers-legislatifs/DLR5L17N53785',
    fr: {
      title: 'Titres de textes : des mots répétés',
      before:
        'Deux textes s’affichaient avec leur type écrit deux fois au début du titre (« Projet de loi Projet de loi… »), tel que la source les publie.',
      after:
        'La répétition est retirée à l’import. Les bilans annuels déjà calculés reprennent le titre corrigé à leur prochain calcul.',
    },
    en: {
      title: 'Bill titles: repeated words',
      before:
        'Two bills showed their type twice at the start of their French title (“Projet de loi Projet de loi…”), as published by the source.',
      after:
        'The repetition is removed at import. Annual reviews already computed pick up the corrected title the next time they are computed.',
    },
  },
  {
    id: 'score-jours-presidence-gouvernement',
    // Corrigé par une migration des vues : le correctif est son application en base,
    // le même jour que `ACTIVITE_METHODE_MAJ`, et non le commit qui la porte.
    date: '2026-12-04',
    status: 'corrige',
    scope: 'score',
    href: '/Activite',
    fr: {
      title: 'Score d’activité : des jours comptés à tort',
      before:
        'Un député ou un sénateur qui quittait la présidence d’un groupe revenait au classement noté sur tout son mandat, présidence comprise. Un parlementaire nommé au Gouvernement restait noté pendant le mois où il gardait son siège.',
      after:
        'Ces jours ne sont plus comptés. Les scores et les rangs des autres élus bougent en conséquence.',
    },
    en: {
      title: 'Activity score: days wrongly counted',
      before:
        'A deputy or senator who stepped down as a group president returned to the ranking scored over their whole term, presidency included. A member of Parliament appointed to the Government was still scored during the month they kept their seat.',
      after:
        'Those days are no longer counted. Other members’ scores and ranks shift accordingly.',
    },
  },
  {
    id: 'missions-flash-non-comptees',
    // Corrigé par une migration des vues et un import nouveau : le correctif est leur
    // application en base, à dater du jour où elle est faite.
    date: '2026-12-10',
    status: 'corrige',
    scope: 'score',
    href: '/Activite',
    fr: {
      title: 'Missions flash : des rapports non comptés',
      before:
        'Les missions flash conclues sans rapport numéroté ne comptaient pas dans l’activité de leurs rapporteurs, car l’Assemblée ne les publie pas dans ses données ouvertes.',
      after:
        'Elles sont lues sur le site de l’Assemblée et comptées comme rapports de contrôle. Des scores et des rangs changent, y compris à la baisse pour des députés qui n’en ont pas mené. Les bilans 2026 ont été recalculés.',
    },
    en: {
      title: 'Flash missions: reports not counted',
      before:
        'Flash missions concluded without a numbered report did not count in their rapporteurs’ activity, because the National Assembly does not publish them in its open data.',
      after:
        'They are now read on the Assembly’s website and counted as oversight reports. Some scores and ranks change, including downward for deputies who did not lead one. The 2026 annual reviews have been recomputed.',
    },
  },
  {
    id: 'themes-senateurs-amendements-anciens',
    // Corrigé par une colonne nouvelle et une vue recréée : le correctif est leur
    // application en base, à dater du jour où elle est faite.
    date: '2026-12-19',
    status: 'corrige',
    scope: 'fiche-elu',
    href: '/les-elus',
    fr: {
      title: 'Sujets de prédilection : des amendements trop anciens',
      before:
        'Les sujets de prédilection d’un sénateur pouvaient compter des amendements déposés avant son mandat en cours, quand le texte était encore examiné ensuite.',
      after:
        'Un texte ne compte au titre des amendements que si le sénateur en a déposé au moins un depuis le début de son mandat. Les sujets affichés, ou leur ordre, changent pour 34 sénateurs. Aucun député n’est concerné.',
    },
    en: {
      title: 'Favourite topics: amendments that were too old',
      before:
        'A senator’s favourite topics could count amendments tabled before their current term, when the bill was still being examined afterwards.',
      after:
        'A bill now counts towards amendments only if they tabled at least one on it since the start of their term. The topics shown, or their order, change for 34 senators. No deputy is affected.',
    },
  },
  {
    id: 'auteurs-senat-manquants',
    // Corrigé par le rejeu de l'import en base, le même jour.
    date: '2026-12-19',
    status: 'corrige',
    scope: 'score',
    href: '/Activite',
    fr: {
      title: 'Textes du Sénat : des auteurs oubliés',
      before:
        'Une proposition de résolution du Sénat signée par plusieurs auteurs n’en gardait qu’un. Les sénateurs partis en cours de mandat manquaient aussi parmi les auteurs, cosignataires et rapporteurs de textes et de rapports du Sénat.',
      after:
        'Tous les auteurs sont crédités, et les sénateurs partis depuis octobre 2023 retrouvent leur nom. Les scores des auteurs oubliés montent, et d’autres baissent légèrement par comparaison.',
    },
    en: {
      title: 'Senate texts: missing authors',
      before:
        'A Senate motion for a resolution signed by several authors kept only one of them. Senators who left during their term were also missing from the authors, co-signatories and rapporteurs of Senate bills and reports.',
      after:
        'All authors are now credited, and senators who have left since October 2023 have their names back. The scores of the missing authors rise, and others drop slightly by comparison.',
    },
  },
  {
    id: 'votes-retraits-senat',
    // Corrigé par l'import : les actes et les statuts ont été réécrits en base ce jour-là.
    date: '2026-12-19',
    status: 'corrige',
    scope: 'textes',
    href: '/dossiers-legislatifs/DLR5L17N51788',
    fr: {
      title: 'Textes rejetés ou retirés au Sénat : affichés « pas encore votés »',
      before:
        'Quinze textes rejetés par le Sénat et huit propositions de loi retirées par leur auteur s’affichaient « Déposé, pas encore voté ». L’Assemblée, d’où vient le parcours des textes, ne publie pas ces décisions. La page de 494 amendements adoptés au Sénat ne disait pas non plus ce qu’était devenu leur texte.',
      after:
        'Ces votes et ces retraits sont lus dans les données du Sénat. Les textes s’affichent « Rejeté » ou « Retiré », et ces amendements indiquent si le Sénat a adopté ou rejeté le texte.',
    },
    en: {
      title: 'Bills rejected or withdrawn in the Senate: shown as “not yet voted”',
      before:
        'Fifteen bills rejected by the Senate and eight bills withdrawn by their author were shown as “Tabled, not yet voted”. The National Assembly, the source for each bill’s progress, does not publish these decisions. The pages of 494 amendments adopted in the Senate also did not say what had become of their bill.',
      after:
        'These votes and withdrawals are now read from the Senate’s data. The bills are shown as “Rejected” or “Withdrawn”, and these amendments state whether the Senate adopted or rejected the bill.',
    },
  },
  {
    id: 'debats-resolutions-senat',
    // Corrigé par l'import des séances en base, le même jour.
    date: '2026-12-19',
    status: 'corrige',
    scope: 'score',
    href: '/Activite',
    fr: {
      title: 'Résolutions du Sénat : des votes et des débats manquants',
      before:
        'Huit propositions de résolution votées en séance au Sénat n’affichaient ni leur vote ni leur débat, et les prises de parole des sénateurs sur ces textes n’étaient pas comptées.',
      after:
        'Le vote et le débat figurent sur la fiche de chaque texte, et ces prises de parole comptent dans l’activité des sénateurs. Le score d’une quarantaine d’entre eux change, de moins d’un demi-point.',
    },
    en: {
      title: 'Senate resolutions: missing votes and debates',
      before:
        'Eight motions for a resolution voted on in the Senate chamber showed neither their vote nor their debate, and what senators said on these texts was not counted.',
      after:
        'The vote and the debate now appear on each text’s page, and these contributions count towards senators’ activity. The scores of about 40 senators change, by less than half a point.',
    },
  },
]

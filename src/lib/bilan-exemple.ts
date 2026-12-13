// Le bilan annuel d'un élu fictif, « Prénom Nom », montré en éventail sur l'accueil
// (`(landing)/components/BilanAccueil.tsx`). Aucun élu réel n'y figure : la neutralité de
// l'accueil ne dépend d'aucun tirage (D-392).
//
// Les chiffres et les rangs sont choisis pour que `cartesDuBilan` rende, comme la maquette
// approuvée (`mockups/accueil-bilan/accueil-bilan-v3.html`) : couverture ; force
// « Examiner les textes », top 25 % ; distinctions prises de parole top 10 %, amendements
// top 25 %, questions orales top 50 % ; trois sujets ; trois textes ; récap (classement
// top 25 %) ; fin. Toute mesure qui ne doit pas apparaître a un rang au-delà de la
// moitié (pas de palier) ou une valeur nulle (cosignatures, écartées des distinctions).

import type { Bilan, BilanDonnees, RangFige } from '@/lib/bilan-annuel';

/** Effectif fictif d'une chambre : celui de l'Assemblée. */
const N = 577;

/** Un rang qui tombe dans le palier voulu (part honnête = rang / N, sans ex æquo), ou
 *  au-delà de 50 % pour `null`. */
function rang(palier: 10 | 25 | 50 | null): RangFige {
  const part = palier == null ? 0.7 : palier / 100 - 0.03;
  return { rang: Math.floor(part * N), ex_aequo: 1, n: N };
}

/** Le bilan de l'élu fictif. `noms` : prénom, nom et département déjà traduits
 *  (namespace `landing.bilanAccueil`). */
export function bilanExemple(noms: { prenom: string; nom: string; departement: string }): Bilan {
  const mesure = (valeur: number, palier: 10 | 25 | 50 | null) => ({ ...rang(palier), valeur });
  const donnees: BilanDonnees = {
    version: 1,
    elu: {
      uid: 'exemple',
      civ: null,
      prenom: noms.prenom,
      nom: noms.nom,
      num_departement: null,
      departement: noms.departement,
      url_profil_officiel: null,
      groupe: null,
    },
    activite: { chambre: 'AN' },
    // Indexé par suffixe de colonne (`SUFFIXE_COLONNE`).
    mesures: {
      part: mesure(81, null),
      doss: mesure(1, null),
      cosign: mesure(0, null),
      rapp: mesure(2, 25),
      rapp_ctrl: mesure(1, null),
      amend_auteur: mesure(210, 25),
      amend_cosign: mesure(0, null),
      quest_o: mesure(6, 50),
      quest_e: mesure(14, null),
      prises_parole: mesure(64, 10),
      comm_pres: mesure(48, 50),
    },
    fonctions: {
      commission: { ...rang(25), score: 7.2 },
      deliberer: { ...rang(50), score: 5.1 },
      legiferer: { ...rang(50), score: 4.8 },
      controler: { ...rang(null), score: 2.9 },
    },
    classement: { ...rang(25), score: 61 },
    // Thèmes bruts de `themes_elus_mv`, traduits au rendu par `libelleTheme`.
    themes: ['Logement et urbanisme', 'Environnement', 'Éducation'],
    textes: [
      {
        uid: 'exemple-1',
        titre: 'Projet de loi relatif au logement abordable',
        titre_en: 'Bill on affordable housing',
        interventions: 31,
        amendements: 0,
        rapporteur: true,
      },
      {
        uid: 'exemple-2',
        titre: 'Proposition de loi sur la rénovation énergétique des écoles',
        titre_en: 'Private member’s bill on the energy renovation of schools',
        interventions: 0,
        amendements: 12,
        auteur: true,
      },
      {
        uid: 'exemple-3',
        titre: 'Projet de loi d’orientation agricole',
        titre_en: 'Agricultural orientation bill',
        interventions: 7,
        amendements: 0,
      },
    ],
  };
  return { uid: 'exemple', annee: 2026, chambre: 'AN', figeLe: '2026-12-15', donnees };
}

// Réserve du quiz « Qui vote comme ça ? » : les députés dont le profil de vote peut
// être tiré dans une partie. Lue par `quiz-qui-vote-queries.ts`, qui lit leurs accords
// de vote et construit les manches.
//
// Tenue à jour :
// - Des visages que le grand public peut reconnaître : présidents de groupe, anciens
//   ministres, chefs de parti, figures médiatiques. Pas des inconnus, le jeu deviendrait
//   une loterie.
// - Au moins trois députés par groupe : chaque manche cherche trois voisins de groupes
//   tous différents, et un groupe à un seul représentant ne fournirait jamais de
//   distracteur.
// - Un député qui quitte l'Assemblée (devenu ministre, démission) sort tout seul : la
//   lecture filtre sur `est_depute_actuel`. Son uid peut rester ici sans danger, mais
//   l'enlever au passage garde la liste lisible.
// - Le groupe noté en commentaire est celui du 2026-12-13, pour la lecture humaine
//   seulement : le groupe affiché est relu en base à chaque génération de la page.
// - Ajouter ou retirer un uid change l'empreinte du quiz (`QUIZ_QUI_VOTE_EMPREINTE`) :
//   les résultats enregistrés par les joueurs deviennent périmés et sont effacés, avec un
//   message (motif commun des quiz).

import { computeQuestionSetFingerprint } from '@/lib/quiz-utils'

export const QUIZ_QUI_VOTE_RESERVE: readonly string[] = [
  // Rassemblement national
  'PA720614', // Marine Le Pen
  'PA720468', // Sébastien Chenu
  'PA795778', // Jean-Philippe Tanguy
  'PA720822', // Bruno Bilde
  'PA795552', // Julien Odoul
  // Ensemble pour la République
  'PA722190', // Gabriel Attal
  'PA717161', // Élisabeth Borne
  'PA759832', // Agnès Pannier-Runacher
  'PA717379', // Sylvain Maillard
  // La France insoumise
  'PA720892', // Mathilde Panot
  'PA793444', // Manuel Bompard
  'PA721202', // Éric Coquerel
  'PA795318', // Louis Boyard
  // Socialistes
  'PA609332', // Olivier Faure
  'PA719930', // Boris Vallaud
  'PA1654', // François Hollande
  'PA1567', // Jérôme Guedj
  // Droite républicaine
  'PA267285', // Laurent Wauquiez
  'PA368', // Michel Barnier
  'PA346782', // Philippe Juvin
  'PA721816', // Ian Boucard
  // Écologiste et social
  'PA794008', // Cyrielle Chatelain
  'PA795076', // Sandrine Rousseau
  'PA722142', // François Ruffin
  'PA2940', // Dominique Voynet
  // Les Démocrates
  'PA719938', // Marc Fesneau
  'PA719914', // Geneviève Darrieussecq
  'PA720728', // Jean-Paul Mattei
  // Horizons & Indépendants
  'PA605782', // Laurent Marcangeli
  'PA267780', // Agnès Firmin Le Bodo
  'PA795350', // Frédéric Valletoux
  // Libertés, Indépendants, Outre-mer et Territoires
  'PA942', // Charles de Courson
  'PA721486', // Christophe Naegelen
  'PA227089', // Valérie Létard
  // Gauche démocrate et républicaine
  'PA721270', // Stéphane Peu
  'PA721896', // Elsa Faucillon
  'PA335612', // Jean-Paul Lecoq
  // Union des droites pour la République
  'PA330240', // Éric Ciotti
  'PA841207', // Charles Alloncle
  'PA841183', // Hanane Mansouri
  // Non-inscrits : sans groupe, ils ne servent que de cible ou de distracteur, jamais
  // de barre (les non-inscrits n'ont pas de position de groupe, D-313).
  'PA643175', // Stella Dupont
  'PA720100', // Aurélien Pradié
]

/**
 * Empreinte du quiz, tirée de cette liste seule, sans lecture en base : le hub et la page
 * du quiz, deux pages statiques régénérées séparément, en ont toujours la même. Calculée
 * en base, elle pouvait changer sur le hub pendant que la page du quiz, en échec de
 * régénération, gardait l'ancienne (D-136), et le hub aurait alors effacé chaque résultat
 * neuf. Un député sorti de l'Assemblée ne la change donc pas : sa ligne disparaît
 * simplement du détail d'un résultat enregistré.
 */
export const QUIZ_QUI_VOTE_EMPREINTE = computeQuestionSetFingerprint([...QUIZ_QUI_VOTE_RESERVE])

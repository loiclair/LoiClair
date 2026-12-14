// src/lib/search/amendement-format.ts
// Format texte de `/api/search-index/amendements/textes`, partagé par le serveur qui
// l'écrit (`amendement-textes.ts`) et le navigateur qui le lit (`amendement-index.ts`).
// À part des deux : le premier lit la base, et le second ne doit pas l'embarquer.
//
// Le corps : la version, un saut de ligne, puis une ligne par amendement, rangées par
// uid, séparées par `SEP_LIGNE`, chacune uid, dispositif, résumé français, résumé
// anglais et début de l'exposé des motifs (`debutExpose`) séparés par `SEP_CHAMP`.
// L'exposé est venu en dernier (format 3) : une copie IndexedDB de l'ancien format, à
// quatre champs, se lit avec un exposé vide le temps que la nouvelle arrive.

/** Séparateurs ASCII d'enregistrement et d'unité, retirés des textes avant l'envoi : ils
 *  ne peuvent pas apparaître dans un champ. */
export const SEP_LIGNE = '\u001e';
export const SEP_CHAMP = '\u001f';

/** Une ligne du format : `[uid, dispositif, résumé français, résumé anglais, début de
 *  l'exposé]`, chaîne vide pour ce qui manque. */
export function decouperLigne(ligne: string): [string, string, string, string, string] {
  const [uid = '', dispositif = '', fr = '', en = '', expose = ''] = ligne.split(SEP_CHAMP);
  return [uid, dispositif, fr, en, expose];
}

/** Caractères de l'exposé des motifs gardés pour la recherche. L'exposé entier pèse
 *  47 Mo bruts (2026-12-13) ; ses 300 premiers caractères ajoutent 10,2 Mo à l'index de
 *  la page Textes, et ils portent le sujet là où le dispositif ne dit que « Alinéas 14 à 19 Supprimer ces alinéas »
 *  (amendement II-49 du PLF 2027 au Sénat, sur les contrats photovoltaïques « S21 »). */
export const LONGUEUR_EXPOSE = 300;

/** Le début cherchable d'un exposé des motifs : ses `LONGUEUR_EXPOSE` premiers
 *  caractères, coupés au dernier blanc pour ne pas indexer un demi-mot, blancs réduits à
 *  une espace (la ligne qui l'affiche le coupe à deux lignes). Reçoit l'exposé entier ou
 *  ses `LONGUEUR_EXPOSE + 1` premiers caractères (`left(expose, 301)` en SQL), ce qui
 *  suffit à savoir s'il continue. Appelants : `amendement-textes.ts` (index de la page
 *  Textes) et la route `api/dossiers/[uid]/amendements/textes` (carte de la fiche). */
export function debutExpose(expose: string | null): string {
  if (!expose) return '';
  let debut = expose.slice(0, LONGUEUR_EXPOSE);
  if (expose.length > LONGUEUR_EXPOSE) {
    const coupe = debut.search(/\s\S*$/);
    if (coupe > 0) debut = debut.slice(0, coupe);
  }
  return debut.replace(/\s+/g, ' ').trim();
}

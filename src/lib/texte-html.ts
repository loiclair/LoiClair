// Texte d'une page HTML de l'Assemblée ou du Sénat, aplati sur une ligne, pour les résumés
// (`/api/resume-loi`). Sur `parse5` seul : `cheerio`, qui l'habillait, tirait des paquets
// à faille haute sans version corrigée.
//
// Le texte rendu est celui que rendait `cheerio`, contenu des `<script>` compris : le changer
// changerait la source des résumés déjà en cache.
//
// Le parcours est itératif : une page très imbriquée ne déborde pas la pile.

import { defaultTreeAdapter as arbre, parse, type DefaultTreeAdapterTypes } from 'parse5';

type Noeud = DefaultTreeAdapterTypes.Node;
type Element = DefaultTreeAdapterTypes.Element;

/** Le nœud et ses descendants, dans l'ordre du document. */
function* parcourir(racine: Noeud): Generator<Noeud> {
  const pile: Noeud[] = [racine];
  for (let n = pile.pop(); n; n = pile.pop()) {
    yield n;
    const enfants = 'content' in n ? n.content.childNodes : 'childNodes' in n ? n.childNodes : [];
    for (let i = enfants.length - 1; i >= 0; i--) pile.push(enfants[i]);
  }
}

function elements(racine: Noeud, garder: (e: Element) => boolean): Element[] {
  const trouves: Element[] = [];
  for (const n of parcourir(racine)) if (arbre.isElementNode(n) && garder(n)) trouves.push(n);
  return trouves;
}

function attribut(e: Element, nom: string): string | undefined {
  return e.attrs.find((a) => a.name === nom)?.value;
}

function texte(noeuds: Noeud[]): string {
  const morceaux: string[] = [];
  for (const noeud of noeuds) {
    for (const n of parcourir(noeud)) if (arbre.isTextNode(n)) morceaux.push(n.value);
  }
  return morceaux.join('').replace(/\s+/g, ' ').trim();
}

/** Le texte de la page, ou de son seul contenu sur senat.fr, où le menu et la colonne de
 *  côté se glisseraient dans le résumé. */
export function texteDeLaPage(html: string, hostname: string): string {
  const page = parse(html);

  if (hostname.includes('senat.fr')) {
    const contenu = elements(page, (e) => attribut(e, 'id') === 'formCorrection:contenu');
    if (contenu.length > 0) return texte(contenu);
    const colonnes = elements(page, (e) => (attribut(e, 'class') ?? '').split(/\s+/).includes('col-md-8'));
    if (colonnes.length >= 2) return texte([colonnes[1]]);
  }

  return texte(elements(page, (e) => e.tagName === 'body'));
}

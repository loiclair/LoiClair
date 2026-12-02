// Contour d'un département, lu côté serveur dans `public/departements.svg`, pour la
// couverture du bilan annuel (page et images de partage, `BilanCarte.tsx`). La fiche élu
// lit la même carte dans le navigateur et mesure le tracé par `getBBox()` ; une image
// générée sur le serveur n'a pas de navigateur, d'où l'emprise calculée ici.
//
// Serveur uniquement (lecture de fichier). Appelé par la page `/les-elus/[uid]/[annee]` et
// la route `api/og/bilan`.

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export type ContourDepartement = {
  /** Le `d` du tracé, sans son `transform` : il se dessine dans le repère de `viewBox`. */
  trace: string;
  /** Cadre carré autour du tracé, marge comprise, au format de l'attribut `viewBox`. */
  viewBox: string;
};

let carte: Promise<string> | null = null;

/** La carte lue une fois par processus ; un échec vide le cache pour l'appel suivant. */
function lireCarte(): Promise<string> {
  carte ??= readFile(join(process.cwd(), 'public', 'departements.svg'), 'utf8').catch((e) => {
    carte = null;
    throw e;
  });
  return carte;
}

/**
 * Emprise d'un tracé SVG dans son propre repère : extrémités et points de contrôle des
 * commandes. Un point de contrôle peut sortir de la courbe, l'emprise est alors un peu
 * large, ce qui ne coûte qu'un peu de marge. Commandes des tracés de la carte : M, L, H,
 * V, C, S, Q, T, A et Z, absolues ou relatives.
 */
export function emprise(d: string): { x: number; y: number; width: number; height: number } | null {
  const jetons = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? [];
  let x = 0, y = 0, debutX = 0, debutY = 0;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const point = (px: number, py: number) => {
    x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py);
  };
  let commande = '';
  let i = 0;
  const nombre = () => Number(jetons[i++]);
  while (i < jetons.length) {
    if (/[a-zA-Z]/.test(jetons[i])) commande = jetons[i++];
    const rel = commande === commande.toLowerCase();
    const bx = rel ? x : 0, by = rel ? y : 0;
    switch (commande.toUpperCase()) {
      case 'M':
      case 'L':
      case 'T': {
        x = bx + nombre(); y = by + nombre(); point(x, y);
        if (commande.toUpperCase() === 'M') { debutX = x; debutY = y; commande = rel ? 'l' : 'L'; }
        break;
      }
      case 'H': x = bx + nombre(); point(x, y); break;
      case 'V': y = by + nombre(); point(x, y); break;
      case 'C': {
        for (let k = 0; k < 2; k++) point(bx + nombre(), by + nombre());
        x = bx + nombre(); y = by + nombre(); point(x, y);
        break;
      }
      case 'S':
      case 'Q': {
        point(bx + nombre(), by + nombre());
        x = bx + nombre(); y = by + nombre(); point(x, y);
        break;
      }
      case 'A': {
        i += 5; // rayons, rotation, deux drapeaux
        x = bx + nombre(); y = by + nombre(); point(x, y);
        break;
      }
      case 'Z': x = debutX; y = debutY; break;
      default: i++; // jeton inattendu : ignoré plutôt que de boucler
    }
  }
  if (!Number.isFinite(x0)) return null;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/**
 * Le contour du département de numéro `numero` (« 54 », « 2A », « 971 »), ou `null` pour
 * un élu sans département dessiné (Français de l'étranger, collectivités hors de la carte).
 */
export async function contourDepartement(numero: string | null | undefined): Promise<ContourDepartement | null> {
  if (!numero || !/^[0-9AB]{2,3}$/.test(numero)) return null;
  const svg = await lireCarte();
  const balise = svg.match(new RegExp(`<path\\b[^>]*\\bid="d${numero}"[^>]*>`))?.[0];
  const trace = balise?.match(/\sd="([^"]+)"/)?.[1];
  if (!trace) return null;
  const b = emprise(trace);
  if (!b) return null;
  const cote = Math.max(b.width, b.height) * 1.12;
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  return { trace, viewBox: `${cx - cote / 2} ${cy - cote / 2} ${cote} ${cote}` };
}

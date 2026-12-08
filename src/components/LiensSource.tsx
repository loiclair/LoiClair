// Les liens vers une source officielle, communs aux tiroirs et à la page d'un amendement,
// et le bouton à contour qu'ils partagent avec « Voir le texte » de la carte du résultat
// d'un vote. Dans leur propre fichier pour rester légers : le tiroir d'un article les
// monte sans charger l'hémicycle ni les tableaux de vote.

import { ChevronRight, ExternalLink, Landmark } from 'lucide-react';
import { Link } from '@/i18n/navigation';

/** Pendant du badge IA pour ce qui vient des assemblées : même forme, lié à la page
 *  officielle. `stopPropagation` : `SectionRepliable` annule tout clic dans son titre, ce
 *  qui rendrait le lien inerte. */
export function BadgeSource({ href, children }: { href: string; children: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className="inline-flex items-center rounded-full bg-muted font-medium text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
      style={{ gap: 5, padding: '3px 10px', fontSize: 12, lineHeight: 1.35, textDecoration: 'none' }}
    >
      <Landmark aria-hidden size={13} strokeWidth={1.75} style={{ flex: 'none' }} />
      {children}
      <ExternalLink aria-hidden size={11} strokeWidth={1.75} style={{ flex: 'none' }} />
    </a>
  );
}

/** Bouton à contour de la couleur primaire. Sortant (`sortant`) : nouvel onglet et
 *  flèche de lien externe, comme la source officielle en bas d'un tiroir. Sinon une page
 *  du site, sans prefetch comme tous les liens vers une fiche, et un chevron. `petit` : à
 *  la taille d'un badge de statut, pour se poser sur sa ligne (carte du résultat d'un vote). */
export function BoutonContour({ href, children, sortant = false, petit = false }: {
  href: string;
  children: string;
  sortant?: boolean;
  petit?: boolean;
}) {
  const className = `inline-flex items-center ${petit ? 'gap-1' : 'gap-1.5'} rounded-full border transition-colors hover:bg-muted`;
  const style = {
    fontSize: petit ? '12px' : '13px', fontWeight: 600, padding: petit ? '3px 10px' : '6px 14px',
    ...(petit ? { lineHeight: 1.35 } : {}),
    borderColor: 'var(--primary)', color: 'var(--primary)', textDecoration: 'none',
  };
  const icone = { width: '13px', height: '13px' };
  if (sortant) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={className} style={style}>
        {children}
        <ExternalLink aria-hidden style={icone} />
      </a>
    );
  }
  return (
    <Link href={href} prefetch={false} className={className} style={style}>
      {children}
      <ChevronRight aria-hidden style={icone} />
    </Link>
  );
}

/** Les deux boutons du bas d'un tiroir : la page de l'élément et sa source officielle. Les
 *  tiroirs d'un vote, d'un amendement et d'un article les partagent, pour se présenter
 *  pareil. `onClick` : sur la page déjà ouverte, le lien referme le tiroir. */
export function BoutonsPageSource({ page, source }: {
  page: { href: string; libelle: string; onClick?: () => void } | null;
  source: { href: string; libelle: string } | null;
}) {
  if (!page && !source) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" style={{ marginTop: '32px' }}>
      {page && (
        <Link
          href={page.href}
          prefetch={false}
          onClick={page.onClick}
          className="inline-flex items-center gap-1.5 rounded-full transition-opacity hover:opacity-90"
          style={{ fontSize: '13px', fontWeight: 600, padding: '7px 14px', backgroundColor: 'var(--primary)', color: 'var(--primary-foreground)', textDecoration: 'none' }}
        >
          {page.libelle}
          <ChevronRight style={{ width: '14px', height: '14px' }} />
        </Link>
      )}
      {source && <BoutonContour href={source.href} sortant>{source.libelle}</BoutonContour>}
    </div>
  );
}

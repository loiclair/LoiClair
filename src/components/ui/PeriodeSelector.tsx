'use client';

// Sélecteur de période du score d'activité : « Depuis le début », puis une pastille par
// année du classement annuel. Deux usages : `/Activite`, où chaque pastille est un lien
// vers sa page figée (`href`), et la fiche élu, où la période change sans recharger la
// page (`onSelect`). Libellés reçus en props, comme tout `components/ui/`. Même dessin
// que les pastilles du tableau d'activité (`ActiviteTable`), dont il reprend les styles.

import { useState } from 'react';
import { Link } from '@/i18n/navigation';

export type PeriodeOption = {
  /** `'cumul'` pour « Depuis le début », sinon l'année (`'2025'`). */
  key: string;
  label: string;
  /** Lien de la pastille ; sans lui, elle est un bouton qui appelle `onSelect`. */
  href?: string;
};

interface PeriodeSelectorProps {
  options: PeriodeOption[];
  value: string;
  color: string;
  /** Texte devant les pastilles (« Période : »), aussi nom accessible du groupe. */
  label: string;
  onSelect?: (key: string) => void;
}

/** Une pastille du sélecteur : un lien quand l'option a un `href` (pages figées de
 *  `/Activite`), sinon un bouton qui appelle `onSelect` (fiche élu). Garde son propre
 *  état de survol, la teinte de fond dérivant de `color`. Appelée par `PeriodeSelector`. */
function Pastille({ option, active, color, onSelect }: {
  option: PeriodeOption;
  active: boolean;
  color: string;
  onSelect?: (key: string) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const className = 'px-3 py-1 rounded-full text-xs font-medium border transition-colors tabular-nums';
  const style = {
    backgroundColor: active ? color : hovered ? `${color}18` : 'transparent',
    color: active ? '#fff' : hovered ? color : 'var(--muted-foreground)',
    borderColor: active || hovered ? color : 'var(--border)',
  };
  const survol = { onMouseEnter: () => setHovered(true), onMouseLeave: () => setHovered(false) };
  if (option.href) {
    return (
      <Link
        href={option.href}
        prefetch={false}
        scroll={false}
        aria-current={active ? 'page' : undefined}
        className={className}
        style={style}
        {...survol}
      >
        {option.label}
      </Link>
    );
  }
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={() => onSelect?.(option.key)}
      className={className}
      style={style}
      {...survol}
    >
      {option.label}
    </button>
  );
}

/** Le groupe de pastilles, précédé de son libellé ; `value` désigne l'option active
 *  (`'cumul'` ou une année). Rendu par `ActiviteContenu` et `EluProfileClient`. */
export function PeriodeSelector({ options, value, color, label, onSelect }: PeriodeSelectorProps) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-2 flex-wrap">
      <span className="text-xs text-muted-foreground shrink-0" aria-hidden="true">{label}</span>
      {options.map((option) => (
        <Pastille
          key={option.key}
          option={option}
          active={option.key === value}
          color={color}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}

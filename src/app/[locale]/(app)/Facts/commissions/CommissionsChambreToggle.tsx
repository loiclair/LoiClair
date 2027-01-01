'use client';

// Sélecteur de chambre (Assemblée nationale / Sénat) pour `/Facts/commissions`.
// L'état vit dans le hash `#chambre=sn` (`useHashFilter`) pour rester compatible
// avec le rendu `force-static` et partageable par URL, tout en résistant aux ancres
// internes comme `#methodologie` qui remplacent `location.hash`.

import { useState, type ReactNode } from 'react';
import { useHashFilter } from '@/lib/search/use-hash-filter';

interface Props {
  color: string;
  labelAN: string;
  labelSN: string;
  ariaLabel: string;
  assemblee: ReactNode;
  senat: ReactNode;
}

export function CommissionsChambreToggle({
  color,
  labelAN,
  labelSN,
  ariaLabel,
  assemblee,
  senat,
}: Props) {
  const [chambreHash, setChambreHash] = useHashFilter('chambre');
  // Garde le dernier onglet choisi si une ancre interne (`#methodologie`) remplace
  // `location.hash` sans porter de paramètre `chambre`.
  const [fallback, setFallback] = useState<'AN' | 'SN'>('AN');
  const active: 'AN' | 'SN' =
    chambreHash === 'sn' ? 'SN' : chambreHash === 'an' ? 'AN' : fallback;

  const select = (next: 'AN' | 'SN') => {
    setFallback(next);
    setChambreHash(next === 'SN' ? 'sn' : 'an');
  };

  return (
    <div>
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="inline-flex rounded-lg border border-border bg-muted/40 p-1 mb-8 gap-1"
      >
        {(
          [
            { key: 'AN' as const, label: labelAN },
            { key: 'SN' as const, label: labelSN },
          ] as const
        ).map(({ key, label }) => {
          const isActive = active === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => select(key)}
              className={`px-4 py-2 rounded-md text-sm font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                isActive
                  ? 'text-white shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
              style={isActive ? { backgroundColor: color } : undefined}
            >
              {label}
            </button>
          );
        })}
      </div>

      <div role="tabpanel">{active === 'AN' ? assemblee : senat}</div>
    </div>
  );
}

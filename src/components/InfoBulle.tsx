'use client';

// L'icône ⓘ et sa bulle, ouvrable au survol comme au doigt. Dans son propre fichier
// pour qu'une page qui n'a besoin que d'elle ne charge pas le bandeau de contact.

import { useRef, useState } from 'react';
import { Info } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

/** Icône « i » posée après un titre, dont la bulle porte une explication (`texte`) :
 *  mentions de confidentialité du bandeau de contact, méthodes des chiffres de la fiche
 *  élu, sujets de prédilection de l'élu du jour sur l'accueil.
 *  Le tooltip Radix ignore le toucher : sur iPhone, un tap ne l'ouvrirait jamais. Il est donc
 *  piloté ici : le survol l'ouvre à la souris, un tap le bascule au doigt. Les `preventDefault`
 *  court-circuitent les gestionnaires internes de Radix (`composeEventHandlers` les saute), qui
 *  sinon refermeraient la bulle au même tap : appui, sortie du doigt et clic la ferment tous.
 *  `couleurs` sert hors du bandeau sombre (cartes de la fiche élu, élu du jour de l'accueil) :
 *  sans elle, l'icône garde les couleurs du bandeau, pâles sur fond clair.
 *  `grandeCible` porte la zone de tap de 20 à 44 px (accueil), là où rien d'autre ne se
 *  touche autour. */
export function InfoBulle({ ariaLabel, texte, couleurs = { repos: 'var(--bandeau-texte-pale)', actif: 'var(--bandeau-texte)' }, grandeCible = false }: {
  ariaLabel: string;
  texte: string;
  couleurs?: { repos: string; actif: string };
  grandeCible?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Type du dernier appui sur l'icône, vidé au clic qui le suit. Sert aussi à reconnaître le
  // focus provoqué par cet appui, que Radix traiterait comme un focus clavier et ouvrirait.
  const pointerRef = useRef<string | null>(null);
  const [hovered, setHovered] = useState(false);

  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <button
          ref={triggerRef}
          type="button"
          aria-label={ariaLabel}
          onPointerDown={(e) => {
            pointerRef.current = e.pointerType;
            e.preventDefault();
          }}
          onPointerEnter={(e) => e.pointerType === 'mouse' && setHovered(true)}
          onPointerLeave={(e) => {
            setHovered(false);
            if (e.pointerType === 'touch') e.preventDefault();
          }}
          onFocus={(e) => {
            if (pointerRef.current) e.preventDefault();
          }}
          onClick={(e) => {
            e.preventDefault();
            // À la souris, le survol a déjà ouvert la bulle : un clic ne doit pas la refermer.
            if (pointerRef.current === 'mouse') setOpen(true);
            else setOpen((o) => !o);
            pointerRef.current = null;
          }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            // Zone de tap élargie sans décaler le titre : le padding est repris par la marge.
            padding: grandeCible ? 16 : 4,
            margin: grandeCible ? -16 : -4,
            color: hovered || open ? couleurs.actif : couleurs.repos,
            background: 'transparent',
            border: 'none',
            cursor: 'help',
            transition: 'color 0.15s ease',
          }}
        >
          <Info size={12} />
        </button>
      </TooltipTrigger>
      <TooltipContent
        side="top"
        // Le tap sur l'icône est « hors de la bulle » pour Radix, qui la fermerait avant que
        // le clic ne la bascule, et elle se rouvrirait aussitôt.
        onPointerDownOutside={(e) => {
          if (triggerRef.current?.contains(e.target as Node)) e.preventDefault();
        }}
      >
        {texte}
      </TooltipContent>
    </Tooltip>
  );
}

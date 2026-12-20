// src/lib/utils.ts
import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Forme d'une adresse email, partagée par le formulaire de la newsletter et les routes
 * `/api/newsletter/*` et `/api/adhesion`. Le point est exclu des segments du domaine
 * (`[^\s@.]`) : s'il y était permis, le moteur essaierait tous les découpages possibles
 * et son temps de calcul croîtrait avec le carré de la longueur du texte reçu.
 */
export const EMAIL_RE = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/

import type { ReactNode } from "react"

/**
 * En-tête des deux sections de contenu réel de l'accueil, « Les lois dans l'actualité »
 * (`ActualiteLois`) et « L'élu du jour » (`EluDuJour`) : sur une seule ligne, le titre, un
 * badge IA facultatif (`badge`, quand des titres sont traduits) et la règle qui choisit ce
 * que la section montre. Plus discret que les titres des sections illustrées, qu'il ne doit
 * pas concurrencer (retours d'Alex du 2026-11-22). Passe à la ligne sur un écran étroit.
 */
export function EnteteActualite({ titre, sousTitre, badge }: { titre: string; sousTitre: string; badge?: ReactNode }) {
  return (
    <h2 style={{ fontSize: "1rem", lineHeight: 1.5, fontWeight: 400 }}>
      <span style={{ fontWeight: 700, fontSize: "1.0625rem", letterSpacing: "-0.01em" }}>{titre}</span>
      {badge && (
        <span className="accueil-badge-ia" style={{ display: "inline-block", marginLeft: 8, verticalAlign: "1px" }}>
          {badge}
        </span>
      )}
      <span className="text-muted-foreground"> · {sousTitre}</span>
    </h2>
  )
}

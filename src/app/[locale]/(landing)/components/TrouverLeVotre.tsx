"use client"

// La ligne « Et le vôtre ? » sous la carte de l'élu du jour : ouvre la fenêtre « Trouver mes
// élus » (`TrouverMonDeputeModal`, montée par la mise en page de l'accueil). Entrées : les
// deux libellés déjà traduits. Appelant : `EluDuJour.tsx`.

import { MapPin } from "lucide-react"

import { openTrouverMonDeputeModal } from "@/components/TrouverMonDeputeModal"
import { Button } from "@/components/ui/button"

/** La question en texte, puis le bouton qui ouvre la recherche par code postal ou par pays. */
export function TrouverLeVotre({ question, action }: { question: string; action: string }) {
  return (
    <p className="flex flex-wrap items-center justify-center" style={{ gap: "8px 12px", marginTop: 16, fontSize: 14 }}>
      <span className="text-muted-foreground">{question}</span>
      <Button type="button" variant="outline" className="elu-jour-bouton elu-jour-bouton-contour" onClick={() => openTrouverMonDeputeModal()}>
        <MapPin aria-hidden />
        {action}
      </Button>
    </p>
  )
}

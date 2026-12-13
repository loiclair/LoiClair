"use client"

// Les deux boutons de la section « Leur année 2026 au Parlement » de l'accueil : « Trouver
// mes élus » ouvre la fenêtre `TrouverMonDeputeModal` (montée par la mise en page de
// l'accueil, comme pour `TrouverLeVotre`), « Classement 2026 » mène à `/Activite/2026`.
// Entrées : les libellés déjà traduits et l'année. Appelant : `BilanAccueil.tsx`.

import { MapPin } from "lucide-react"

import { Link } from "@/i18n/navigation"
import { openTrouverMonDeputeModal } from "@/components/TrouverMonDeputeModal"
import { Button } from "@/components/ui/button"

export function BoutonsBilanAccueil({ annee, trouver, classement }: { annee: number; trouver: string; classement: string }) {
  return (
    <div className="flex flex-wrap" style={{ gap: 10, marginTop: 28 }}>
      <Button type="button" size="lg" className="elu-jour-bouton elu-jour-bouton-plein" onClick={() => openTrouverMonDeputeModal()}>
        <MapPin aria-hidden />
        {trouver}
      </Button>
      <Button asChild size="lg" variant="outline" className="elu-jour-bouton elu-jour-bouton-contour">
        <Link href={`/Activite/${annee}`} prefetch={false}>{classement}</Link>
      </Button>
    </div>
  )
}

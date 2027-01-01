"use client"

// Les deux boutons de la section « Leur année 2026 au Parlement » de l'accueil : « Trouver
// mes élus » ouvre la fenêtre `TrouverMonDeputeModal` (montée par la mise en page de
// l'accueil, comme pour `BoutonMesElus`), « Classement 2026 » mène à `/Activite/2026`,
// et un lien discret dessous mène à la liste de tous les élus (`/les-elus`).
// Entrées : les libellés déjà traduits et l'année. Appelant : `BilanAccueil.tsx`.

import { ChevronRight, MapPin } from "lucide-react"

import { Link } from "@/i18n/navigation"
import { openTrouverMonDeputeModal } from "@/components/TrouverMonDeputeModal"
import { Button } from "@/components/ui/button"

export function BoutonsBilanAccueil({
  annee, trouver, classement, tousLesElus,
}: { annee: number; trouver: string; classement: string; tousLesElus: string }) {
  return (
    <>
      <div className="flex flex-wrap" style={{ gap: 10, marginTop: 28 }}>
        <Button type="button" size="lg" className="elu-jour-bouton elu-jour-bouton-plein" onClick={() => openTrouverMonDeputeModal()}>
          <MapPin aria-hidden />
          {trouver}
        </Button>
        <Button asChild size="lg" variant="outline" className="elu-jour-bouton elu-jour-bouton-contour">
          <Link href={`/Activite/${annee}`} prefetch={false}>{classement}</Link>
        </Button>
      </div>
      <Link
        href="/les-elus"
        prefetch={false}
        className="inline-flex items-center text-muted-foreground hover:text-foreground underline-offset-4 hover:underline transition-colors"
        style={{ marginTop: 6, minHeight: 44, gap: 2, fontSize: 15 }}
      >
        {tousLesElus}
        <ChevronRight aria-hidden style={{ width: 16, height: 16 }} />
      </Link>
    </>
  )
}

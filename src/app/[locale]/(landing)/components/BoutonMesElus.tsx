"use client"

// « Trouver mes élus », l'action de la section « Vos élus » de l'accueil : un bouton à
// l'allure des liens des autres sections, qui ouvre la fenêtre de recherche par code postal
// ou par pays (`TrouverMonDeputeModal`, montée par la mise en page de l'accueil). Entrée :
// le libellé déjà traduit. Appelant : `ElusSection` (`SectionsBenefices.tsx`).

import { MapPin } from "lucide-react"

import { openTrouverMonDeputeModal } from "@/components/TrouverMonDeputeModal"

export function BoutonMesElus({ libelle }: { libelle: string }) {
  return (
    <button type="button" className="accueil-lien" onClick={() => openTrouverMonDeputeModal()}>
      <MapPin aria-hidden />
      {libelle}
    </button>
  )
}

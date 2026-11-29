// Pastille « 𝕏 @Loiclair_fr » qui ouvre la fenêtre « Suivre » de X
// (`ASSOCIATION.x.suivreUrl`). Rendue sous les ronds de partage (`FooterShare`)
// dans le pied de page et dans « Autres façons d'aider » de /nous-aider. Reprend
// les couleurs `--footer-share-*` des ronds, posées sur `:root` et `.dark`.
//
// Le texte visible n'est que le nom du compte, sans verbe : dans la demi-colonne
// du pied de page, large de 124 px à 320 px d'écran, « Suivre @Loiclair_fr »
// passait sur deux lignes et coupait le nom. Le verbe reste dans `aria-label`,
// qui commence par le texte visible pour la commande vocale.

import { useTranslations } from "next-intl"
import { ShareIconX } from "@/components/ShareIcons"
import { ASSOCIATION } from "@/lib/association"

export default function SuivreX() {
  const t = useTranslations("footer")
  const compte = ASSOCIATION.x.compte

  return (
    <a
      href={ASSOCIATION.x.suivreUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t("followXAria", { compte })}
      className="hover:opacity-80 transition-opacity"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "0.375rem",
        height: "2.5rem",
        maxWidth: "100%",
        padding: "0 0.75rem",
        borderRadius: "9999px",
        border: "1px solid var(--footer-share-border)",
        background: "var(--footer-share-bg)",
        color: "var(--footer-share-color)",
        fontSize: "0.8125rem",
        fontWeight: 500,
        textDecoration: "none",
        whiteSpace: "nowrap",
        alignSelf: "flex-start",
      }}
    >
      <span style={{ display: "inline-flex", flexShrink: 0 }}>
        <ShareIconX size={13} />
      </span>
      @{compte}
    </a>
  )
}

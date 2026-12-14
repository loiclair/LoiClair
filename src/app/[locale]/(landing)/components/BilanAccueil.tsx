import { getTranslations } from "next-intl/server"

import { BilanCarte, CadreCarte, type TraducteurBilan } from "@/components/bilan/BilanCarte"
import { anneeFigee, cartesDuBilan } from "@/lib/bilan-annuel"
import { bilanExemple } from "@/lib/bilan-exemple"
import { Bande } from "./Maquettes"
import { BoutonsBilanAccueil } from "./BoutonsBilanAccueil"

/**
 * Section « Leur année 2026 au Parlement » de l'accueil, juste sous le hero : badge, titre,
 * sous-titre, deux boutons (`BoutonsBilanAccueil`) et un éventail des six cartes du bilan
 * d'un élu fictif (`bilanExemple`, D-392). Les cartes sont les vraies (`BilanCarte`, format
 * 4:5), pour que l'accueil suive tout changement des cartes. Maquette approuvée :
 * `mockups/accueil-bilan/accueil-bilan-v3.html`. Appelée par `(landing)/page.tsx`.
 *
 * Rendue seulement pendant la mise en avant : le bilan de l'année est figé en base, et
 * l'on est au plus tard le jour `BILAN_ACCUEIL_FIN` (heure de Paris). L'accueil, statique,
 * est refait chaque nuit : la section disparaît seule le lendemain de cette date. Une base
 * injoignable la masque aussi, plutôt que de faire tomber l'accueil.
 */

/** Année du bilan mis en avant. */
const BILAN_ACCUEIL_ANNEE = 2026
/** Dernier jour d'affichage de la section, inclus. */
const BILAN_ACCUEIL_FIN = "2027-01-31"

/** Rotation de chaque carte de l'éventail, en degrés, de la couverture au récap. */
const ROTATIONS = [-6, -4, -2, 0, 2, 4]

/** Or des paliers des cartes (`BilanCarte`), repris pour le badge et l'année du titre. */
const OR = "#D4A54A"

/** Le jour civil à Paris, `YYYY-MM-DD` (format suédois, qui est l'ISO). */
function aujourdhuiParis(): string {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" })
}

async function enAvant(): Promise<boolean> {
  if (aujourdhuiParis() > BILAN_ACCUEIL_FIN) return false
  try {
    return await anneeFigee(BILAN_ACCUEIL_ANNEE)
  } catch (e) {
    console.error("[BilanAccueil] anneeFigee", e)
    return false
  }
}

export async function BilanAccueil({ locale }: { locale: string }) {
  if (!(await enAvant())) return null

  const [t, tBilan, tThemes] = await Promise.all([
    getTranslations({ locale, namespace: "landing.bilanAccueil" }),
    getTranslations({ locale, namespace: "bilan" }),
    getTranslations({ locale, namespace: "themesDossiers" }),
  ])
  const bilan = bilanExemple({ prenom: t("prenom"), nom: t("nom"), departement: t("departement") })
  // La carte de fin (bouton vers la fiche) n'a pas de sens pour un élu fictif.
  const cartes = cartesDuBilan(bilan.donnees).filter((c) => c.type !== "fin")

  return (
    <Bande ton="sombre">
      <div style={{ position: "relative", overflow: "hidden" }}>
        {/* La vague LoiClair, en grand et en transparence derrière la section. */}
        <svg
          viewBox="0 0 1000 400"
          preserveAspectRatio="none"
          aria-hidden
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}
        >
          <path
            d="M-40,380 C160,380 260,250 420,230 C560,212 620,300 760,300 C880,300 940,210 1060,160"
            fill="none"
            stroke="rgba(0,186,187,0.22)"
            strokeWidth={34}
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <section
          className="bilan-accueil max-w-[90rem] mx-auto px-10 lg:px-20"
          style={{ position: "relative", paddingBlock: "clamp(4.5rem, 9vw, 8rem)" }}
        >
          <div style={{ minWidth: 0 }}>
            <span
              style={{
                display: "inline-block", backgroundColor: OR, color: "#1C1917", borderRadius: 999,
                padding: "3px 11px", fontSize: 12, fontWeight: 700, letterSpacing: "0.06em",
                textTransform: "uppercase", marginBottom: 16,
              }}
            >
              {t("badge", { annee: BILAN_ACCUEIL_ANNEE })}
            </span>
            <h2 style={{ fontSize: "clamp(2rem, 3.8vw, 3.3rem)", fontWeight: 700, lineHeight: 1.04, letterSpacing: "-0.04em" }}>
              {t.rich("titre", { annee: BILAN_ACCUEIL_ANNEE, an: (chunks) => <span style={{ color: OR }}>{chunks}</span> })}
            </h2>
            <p className="text-muted-foreground" style={{ marginTop: 16, maxWidth: "34rem", fontSize: "clamp(1.05rem, 0.4vw + 0.95rem, 1.25rem)", lineHeight: 1.5 }}>
              {t("sousTitre")}
            </p>
            <BoutonsBilanAccueil annee={BILAN_ACCUEIL_ANNEE} trouver={t("trouver")} classement={t("classement", { annee: BILAN_ACCUEIL_ANNEE })} tousLesElus={t("tousLesElus")} />
          </div>
          <div style={{ minWidth: 0 }}>
            {/* Décoratif : les cartes ne disent rien d'un élu réel. La mention, elle, se lit. */}
            <div className="bilan-accueil-eventail" aria-hidden>
              {cartes.map((carte, i) => (
                <div
                  key={carte.type}
                  className="bilan-accueil-carte"
                  style={{ ["--i" as string]: i, ["--r" as string]: `${ROTATIONS[i] ?? 0}deg`, zIndex: i + 1 }}
                >
                  <CadreCarte>
                    <BilanCarte
                      carte={carte}
                      bilan={bilan}
                      locale={locale}
                      t={tBilan as unknown as TraducteurBilan}
                      tThemes={tThemes as unknown as (cle: string) => string}
                      u="1cqw"
                      format="feed"
                      photo={null}
                      contour={null}
                      periodes={null}
                    />
                  </CadreCarte>
                </div>
              ))}
            </div>
            <p className="text-muted-foreground" style={{ marginTop: 14, textAlign: "right", fontSize: 12, fontStyle: "italic" }}>
              {t("fictif")}
            </p>
          </div>
        </section>
      </div>
    </Bande>
  )
}

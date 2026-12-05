import type { ReactNode } from "react"
import { ArrowRight, FileText, Mail, MessageSquareText, Vote, type LucideIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { InfoBulle } from "@/components/InfoBulle"
import PhotoEluVignette from "@/components/PhotoEluVignette"
import { Button } from "@/components/ui/button"
import { GroupLogoImage } from "@/components/ui/GroupLogoImage"
import { Link } from "@/i18n/navigation"
import { AIBadgeTitre } from "@/app/[locale]/(app)/dossiers-legislatifs/[uid]/resume-ia/AICardElements"
import { fragmentElu, seanceVersSlug } from "@/app/[locale]/(app)/dossiers-legislatifs/[uid]/debats/seance-slug"
import { TrouverLeVotre } from "./TrouverLeVotre"
import { lireEluDuJour } from "@/lib/elu-du-jour"
import { formatJourNu } from "@/lib/jour-paris"
import { LOGOS } from "@/lib/logos-groupes"
import { appellation, buildMailto, type Locale } from "@/lib/mailto"
import { SCRUTIN_COLORS } from "@/lib/scrutin-affichage"
import { libelleTheme } from "@/lib/themes-dossiers"
import { titreDossier, titreTraduit } from "@/lib/titre-dossier"

/** Teintes des trois sujets, dans l'ordre : prises dans la palette apolitique
 *  (`BRAND_ID.md` §8), en fond pâle sous un texte à la couleur normale. */
const TEINTES_THEMES = ["var(--primary)", "var(--gold)", "var(--element-quiz)"]

/** Couleurs de l'ⓘ sur le fond d'une carte, celles par défaut visant un bandeau sombre. */
const COULEURS_INFO = { repos: "var(--muted-foreground)", actif: "var(--foreground)" }

/** Une ligne « libellé, valeur » de l'identité de l'élu. Sur téléphone, les valeurs qui se
 *  comprennent seules se suivent sur la même ligne, leur libellé réservé aux lecteurs
 *  d'écran ; `libelleUtile` garde le sien à l'écran, sur sa propre ligne (`globals.css`). */
function Ligne({ libelle, libelleUtile = false, children }: { libelle: string; libelleUtile?: boolean; children: ReactNode }) {
  return (
    <div className={`elu-jour-ligne${libelleUtile ? " elu-jour-ligne-entiere" : ""}`}>
      <dt className="text-muted-foreground" style={{ textWrap: "balance" }}>{libelle}</dt>
      <dd style={{ margin: 0, minWidth: 0 }}>{children}</dd>
    </div>
  )
}

/**
 * Un fait récent de l'élu (vote, prise de parole, texte), toute la ligne cliquable : son
 * icône, son intitulé, sa date, une mention facultative (`mention`, la position d'un
 * vote), le titre coupé et une flèche. Les lignes se partagent la hauteur de la colonne,
 * pour qu'elle finisse au niveau de celle de l'identité. Survol, filet entre deux lignes
 * et ce qui change avec la largeur (icône, flèche absente sur téléphone, titre sur deux
 * ou trois lignes) : classes `.elu-jour-*` de `globals.css`.
 */
function Fait({ href, icone: Icone, intitule, date, mention, titre }: {
  href: string
  icone: LucideIcon
  intitule: string
  date: string
  mention?: ReactNode
  titre: string
}) {
  return (
    <Link
      href={href}
      prefetch={false}
      className="elu-jour-fait"
      style={{ display: "flex", alignItems: "center", gap: 14, flex: "1 0 auto", padding: "12px 14px" }}
    >
      <span aria-hidden className="elu-jour-pastille" style={{ display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>
        <Icone style={{ width: 18, height: 18 }} />
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span className="flex flex-wrap items-center" style={{ gap: "2px 8px", fontSize: 12.5, lineHeight: 1.5 }}>
          <span style={{ fontWeight: 700 }}>{intitule}</span>
          <span className="text-muted-foreground">{date}</span>
          {mention}
        </span>
        <span
          className="elu-jour-titre"
          style={{
            display: "-webkit-box",
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
            marginTop: 2,
            fontSize: 14,
            lineHeight: 1.45,
          }}
        >
          {titre.charAt(0).toUpperCase() + titre.slice(1)}
        </span>
      </span>
      <ArrowRight aria-hidden className="elu-jour-fleche" style={{ width: 16, height: 16, flex: "none", color: "var(--primary)" }} />
    </Link>
  )
}

/**
 * Un taux en grand chiffre, son intitulé (suivi d'une bulle facultative, `info`) et une jauge : la part de l'élu en couleur, la
 * moyenne de sa chambre en repère vertical, reprise devant la ligne qui la chiffre.
 * `part` et `repere` sont des fractions ; `compte` précise facultativement le dénombrement.
 */
function Taux({ valeur, intitule, info, part, repere, compte, moyenne }: {
  valeur: string
  intitule: string
  info?: ReactNode
  part: number
  repere: number | null
  compte?: string
  moyenne: string | null
}) {
  const largeur = (f: number) => `${Math.min(100, Math.max(0, f * 100))}%`
  return (
    <div className="border bg-card" style={{ borderRadius: 14, padding: "12px 16px" }}>
      <p style={{ fontSize: "1.625rem", lineHeight: 1.2, fontWeight: 700, letterSpacing: "-0.02em", fontVariantNumeric: "tabular-nums" }}>{valeur}</p>
      <p style={{ marginTop: 1, fontSize: 13, lineHeight: 1.4, fontWeight: 600 }}>
        {intitule}
        {info && <span style={{ display: "inline-block", marginLeft: 6, verticalAlign: "-1px" }}>{info}</span>}
      </p>
      <div aria-hidden style={{ position: "relative", height: 8, margin: "10px 0 8px", borderRadius: 999, backgroundColor: "var(--muted)" }}>
        <div style={{ width: largeur(part), minWidth: part > 0 ? 8 : 0, height: "100%", borderRadius: 999, backgroundColor: "var(--primary)" }} />
        {repere != null && (
          <div style={{ position: "absolute", top: -3, left: largeur(repere), width: 2, height: 14, marginLeft: -1, borderRadius: 2, backgroundColor: "var(--foreground)" }} />
        )}
      </div>
      {compte && <p className="text-muted-foreground" style={{ fontSize: 12.5, lineHeight: 1.4 }}>{compte}</p>}
      {moyenne && (
        <p className="text-muted-foreground flex items-center" style={{ gap: 6, fontSize: 12.5, lineHeight: 1.4 }}>
          <span aria-hidden style={{ width: 2, height: 11, flex: "none", borderRadius: 2, backgroundColor: "var(--foreground)" }} />
          {moyenne}
        </p>
      )}
    </div>
  )
}

/**
 * « L'élu du jour », sous « Les lois dans l'actualité » : un député ou un sénateur en
 * mandat tiré au sort chaque jour (`lireEluDuJour`) : son portrait, qui c'est et comment
 * lui écrire, puis ce qu'il fait. Trois colonnes à partir de 1280 px, deux à partir de
 * `lg` (le portrait en vignette à côté du nom), empilées en dessous. Ni score
 * d'activité ni rang. Une donnée absente retire son bloc, sans jamais écrire « aucun ».
 * Sous la carte, `TrouverLeVotre` renvoie le lecteur à ses propres élus.
 * Rendue par `(landing)/page.tsx`, côté serveur ; la page est statique, donc l'élu ne
 * change pas à minuit : il change quand chaque langue se recalcule, à sa première visite
 * après le `/api/revalidate` qui suit la mise à jour quotidienne des données
 * (`sync-data-nightly.yml`).
 */
export async function EluDuJour({ locale }: { locale: string }) {
  const [t, tElus, tThemes, elu] = await Promise.all([
    getTranslations({ locale, namespace: "landing.eluDuJour" }),
    getTranslations({ locale, namespace: "elus" }),
    getTranslations({ locale, namespace: "themesDossiers" }),
    lireEluDuJour(),
  ])
  if (!elu) return null

  const feminin = elu.civ === "Mme"
  // `PhotoEluVignette` est un composant client : elle ne reçoit que ce qu'elle lit, pour
  // que le reste de l'élu ne parte pas dans les données de la page.
  const portrait = { uid: elu.uid, url_profil_officiel: elu.url_profil_officiel, prenom: elu.prenom, nom: elu.nom }
  const nom = [elu.prenom, elu.nom].filter(Boolean).join(" ")
  const fiche = `/les-elus/${elu.uid}`
  const role = elu.chambre === "AN"
    ? tElus(feminin ? "roleDeputee" : "roleDepute")
    : tElus(feminin ? "roleSenatrice" : "roleSenateur")
  const courriel = buildMailto({ ...elu, chambre: elu.chambre }, { locale: locale as Locale })

  const jour = (iso: string) =>
    formatJourNu(iso, locale === "en" ? "en-GB" : "fr-FR", { day: "numeric", month: "long", year: "numeric" })
  // Une décimale sur la participation d'un sénateur, comme sur sa fiche : presque tous
  // dépassent 98 %.
  const pourcent = (fraction: number, decimales = 0) =>
    new Intl.NumberFormat(locale, { style: "percent", minimumFractionDigits: decimales, maximumFractionDigits: decimales }).format(fraction)
  const decimales = elu.chambre === "SN" ? 1 : 0
  const nombre = new Intl.NumberFormat(locale)
  const moyenne = (valeur: string) => t(elu.chambre === "AN" ? "moyenneAssemblee" : "moyenneSenat", { valeur })

  const { dernierVote: vote, dernierePrise: prise, dernierTexte: texte, participation, amendements } = elu
  const aDesFaits = !!(vote || prise || texte || participation || amendements)
  // Le logo dit le groupe à lui seul, son nom au survol et aux lecteurs d'écran ; le nom
  // n'est écrit que pour un groupe sans logo. Sur fond blanc dans les deux thèmes :
  // plusieurs logos sont sombres. Posé en face du nom, ou sous le grand portrait quand
  // celui-ci a sa propre colonne.
  const logo = elu.groupe && LOGOS[elu.groupe.uid] ? (
    <span role="img" aria-label={elu.groupe.libelle} title={elu.groupe.libelle} className="elu-jour-logo" style={{ display: "inline-flex", justifyContent: "center", padding: "6px 10px", borderRadius: 12, backgroundColor: "#fff", border: "1px solid var(--border)" }}>
      <GroupLogoImage groupeUid={elu.groupe.uid} />
    </span>
  ) : null
  const titresTraduits = [vote, prise, texte].some((d) => d && titreTraduit(d, locale))

  const POSITION = {
    pour: { libelle: "votePositionPour", couleur: SCRUTIN_COLORS.pour },
    contre: { libelle: "votePositionContre", couleur: SCRUTIN_COLORS.contre },
    abstentions: { libelle: "votePositionAbstention", couleur: "var(--muted-foreground)" },
  } as const

  return (
    <section
      className="max-w-[90rem] mx-auto px-10 lg:px-20"
      style={{ paddingBottom: "clamp(3rem, 6vw, 5rem)" }}
    >
      {/* Même en-tête que « Les lois dans l'actualité » : titre et règle sur une ligne. */}
      <h2 style={{ fontSize: "1rem", lineHeight: 1.5, fontWeight: 400 }}>
        <span style={{ fontWeight: 700, fontSize: "1.0625rem", letterSpacing: "-0.01em" }}>{t("titre")}</span>
        {titresTraduits && (
          <span style={{ display: "inline-block", marginLeft: 8, verticalAlign: "1px" }}>
            <AIBadgeTitre pluriel />
          </span>
        )}
        <span className="text-muted-foreground"> · {t("sousTitre")}</span>
      </h2>

      <div
        className={`elu-jour-carte${aDesFaits ? " elu-jour-carte-faits lg:grid-cols-2" : ""} border bg-card grid grid-cols-1`}
        style={{ marginTop: "1rem", borderRadius: 16, overflow: "hidden" }}
      >
        {/* Le grand portrait, première colonne à partir de 1280 px (`globals.css`). Ses 29 px
            du haut le calent sur les majuscules du nom : 24 de marge, 5 d'interligne. */}
        <div className="elu-jour-portrait-grand" style={{ flexDirection: "column", gap: 14, padding: "29px 0 24px 24px" }}>
          <Link href={fiche} prefetch={false} aria-hidden tabIndex={-1} style={{ display: "flex", width: 240 }}>
            <PhotoEluVignette acteur={portrait} taille={240} />
          </Link>
          {logo}
        </div>

        {/* Qui c'est */}
        <div style={{ minWidth: 0, padding: "clamp(1.125rem, 2vw, 1.5rem)" }}>
          <div className="flex items-center" style={{ gap: 16 }}>
            <span className="elu-jour-portrait-petit" style={{ flex: "none" }}><PhotoEluVignette acteur={portrait} taille={88} /></span>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between" style={{ flex: 1, minWidth: 0, gap: 10 }}>
              <div style={{ minWidth: 0 }}>
                <h3 style={{ fontSize: "1.25rem", lineHeight: 1.25, fontWeight: 700, letterSpacing: "-0.01em" }}>
                  <Link href={fiche} prefetch={false} className="hover:underline">{nom}</Link>
                </h3>
                <p style={{ marginTop: 3, fontSize: 14, lineHeight: 1.4 }}>{role}</p>
                {elu.groupe && !logo && (
                  <p className="flex items-start text-muted-foreground" style={{ gap: 7, marginTop: 3, fontSize: 13.5, lineHeight: 1.4 }}>
                    <span aria-hidden style={{ width: 8, height: 8, marginTop: 5, flex: "none", borderRadius: 999, backgroundColor: elu.groupe.couleur }} />
                    {elu.groupe.libelle}
                  </p>
                )}
              </div>
              {logo && <span className="elu-jour-logo-nom self-start sm:self-center" style={{ flex: "none" }}>{logo}</span>}
            </div>
          </div>

          <dl className="elu-jour-identite" style={{ marginTop: 16, fontSize: 14, lineHeight: 1.45 }}>
            {elu.departement && (
              <Ligne libelle={elu.chambre === "AN" && elu.numCirco ? tElus("metaCirco") : t("departement")}>
                {elu.departement}
                {elu.chambre === "AN" && elu.numCirco ? `, ${tElus("circoOrdinal", { num: elu.numCirco })}` : ""}
              </Ligne>
            )}
            {elu.age != null && <Ligne libelle={tElus("metaAge")}>{tElus("yearsOld", { age: elu.age })}</Ligne>}
            {elu.profession && <Ligne libelle={t("metier")}>{elu.profession}</Ligne>}
            {elu.dateMandat && (
              <Ligne libelleUtile libelle={tElus("metaDebutMandat", { nature: elu.dateMandat.nature, genre: feminin ? "F" : "M" })}>
                {jour(elu.dateMandat.date)}
              </Ligne>
            )}
          </dl>

          {elu.themes.length > 0 && (
            <div style={{ marginTop: 18 }}>
              <p className="flex items-center" style={{ gap: 7, fontSize: 14, fontWeight: 700 }}>
                {tElus("themesPredilectionTitre")}
                <InfoBulle ariaLabel={tElus("infoBulleAria")} texte={tElus("themesPredilectionInfo")} couleurs={COULEURS_INFO} />
              </p>
              {/* Des étiquettes, plus petites et sans contour : elles ne doivent pas peser
                  autant que les boutons, juste en dessous. */}
              <ul className="flex flex-wrap" style={{ gap: 6, marginTop: 8, padding: 0, listStyle: "none" }}>
                {elu.themes.map((theme, i) => {
                  const teinte = TEINTES_THEMES[i % TEINTES_THEMES.length]
                  return (
                    <li
                      key={theme}
                      className="flex items-center"
                      style={{
                        gap: 6,
                        borderRadius: 6,
                        padding: "2px 8px",
                        fontSize: 12.5,
                        lineHeight: 1.5,
                        backgroundColor: `color-mix(in srgb, ${teinte} 10%, transparent)`,
                      }}
                    >
                      <span aria-hidden style={{ width: 6, height: 6, flex: "none", borderRadius: 999, backgroundColor: teinte }} />
                      {libelleTheme(theme, tThemes)}
                    </li>
                  )
                })}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap" style={{ gap: 10, marginTop: 32 }}>
            <Button asChild size="lg" className="elu-jour-bouton elu-jour-bouton-plein">
              <Link href={fiche} prefetch={false}>
                {t("voirFiche")}
                <ArrowRight aria-hidden />
              </Link>
            </Button>
            {courriel && (
              <Button asChild size="lg" variant="outline" className="elu-jour-bouton elu-jour-bouton-contour">
                <a href={courriel}>
                  <Mail aria-hidden />
                  {tElus("contact.writeBtn", { nom: appellation(elu, locale as Locale) })}
                </a>
              </Button>
            )}
          </div>
        </div>

        {/* Ce qu'il ou elle fait */}
        {aDesFaits && (
          <div
            className="border-t lg:border-t-0 lg:border-l"
            style={{ display: "flex", flexDirection: "column", gap: 12, minWidth: 0, padding: "clamp(1.125rem, 2vw, 1.5rem)", backgroundColor: "color-mix(in srgb, var(--muted) 60%, transparent)" }}
          >
            {(vote || prise || texte) && (
              <div className="border bg-card" style={{ display: "flex", flexDirection: "column", flex: "1 0 auto", borderRadius: 14, overflow: "hidden" }}>
                {vote && (
                  <Fait
                    href={`/Scrutins/${vote.uid}`}
                    icone={Vote}
                    intitule={t("dernierVote")}
                    date={jour(vote.date_scrutin)}
                    mention={
                      <>
                        <span
                          style={{
                            borderRadius: 999,
                            padding: "0 9px",
                            fontWeight: 700,
                            color: POSITION[vote.position].couleur,
                            backgroundColor: `color-mix(in srgb, ${POSITION[vote.position].couleur} 14%, transparent)`,
                          }}
                        >
                          {tElus(POSITION[vote.position].libelle)}
                        </span>
                        {(vote.sort_code === "adopté" || vote.sort_code === "rejeté") && (
                          <span className="text-muted-foreground">{t("resultat", { sort: vote.sort_code === "adopté" ? "adopte" : "rejete" })}</span>
                        )}
                      </>
                    }
                    titre={titreDossier(vote, locale)}
                  />
                )}
                {prise && (
                  <Fait
                    href={`/dossiers-legislatifs/${prise.dossier_uid}/debats/${seanceVersSlug(prise.seance_uid)}${fragmentElu(elu.uid)}`}
                    icone={MessageSquareText}
                    intitule={t("dernierePrise")}
                    date={jour(prise.date_seance)}
                    titre={titreDossier(prise, locale)}
                  />
                )}
                {texte && (
                  <Fait
                    href={`/dossiers-legislatifs/${texte.dossier_uid}/resume-ia`}
                    icone={FileText}
                    intitule={t("dernierTexte", { role: texte.role })}
                    date={jour(texte.date)}
                    titre={titreDossier(texte, locale)}
                  />
                )}
              </div>
            )}
            {(participation || amendements) && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 10rem), 1fr))", gap: 12 }}>
                {participation && (
                  <Taux
                    valeur={pourcent(participation.taux / 100, decimales)}
                    intitule={t("participation")}
                    info={<InfoBulle ariaLabel={tElus("infoBulleAria")} texte={tElus("tooltipVotesFinaux")} couleurs={COULEURS_INFO} />}
                    part={participation.taux / 100}
                    repere={participation.moyenne != null ? participation.moyenne / 100 : null}
                    moyenne={participation.moyenne != null ? moyenne(pourcent(participation.moyenne / 100, decimales)) : null}
                  />
                )}
                {amendements && (
                  <Taux
                    valeur={pourcent(amendements.adoptes / amendements.deposes)}
                    intitule={t("amendements")}
                    part={amendements.adoptes / amendements.deposes}
                    repere={amendements.moyenne}
                    compte={t("amendementsCompte", { adoptes: nombre.format(amendements.adoptes), deposes: nombre.format(amendements.deposes) })}
                    moyenne={amendements.moyenne != null ? moyenne(pourcent(amendements.moyenne)) : null}
                  />
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <TrouverLeVotre question={t("etLeVotre")} action={t("trouverMonDepute")} />
    </section>
  )
}

import type { ReactNode } from "react"
import { getTranslations } from "next-intl/server"
import { ArrowRight } from "lucide-react"

import { Link } from "@/i18n/navigation"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { MARGE_SECTION, STYLE_TITRE_SECTION } from "./Maquettes"

/**
 * La FAQ de la landing, seule FAQ du site : le titre, l'adresse de contact et le lien vers
 * la méthode à gauche (collés en haut de l'écran à partir de `md`), onze questions en
 * quatre catégories à droite. Rendue par `(landing)/page.tsx`, après « La lettre du lundi ».
 *
 * Une question par sujet : celles qui se recoupaient (publicité, soutien, sources, erreurs
 * de l'IA, jugement des élus, cookies, message à un élu) sont passées dans la réponse de
 * leur voisine, sans perdre un fait. « Sans éditorialiser » vit dans la réponse `parti`
 * (D-184), « open source » dans `equipe`, « sans compte » dans `gratuite`.
 *
 * Toutes les questions sont repliées au départ. Sans `forceMount`, Radix ne monte pas le
 * contenu d'une question fermée, et les réponses manqueraient au HTML que lisent les
 * moteurs de recherche ; montées de force, la classe `[[data-state=closed]>&]:hidden`
 * les cache tant que leur `AccordionContent` est fermé.
 */

/** Une question : sa clé, son intitulé, sa réponse, et un complément éventuel sous elle. */
type Question = { cle: string; question: string; reponse: ReactNode; complement?: ReactNode }

/** Les briques techniques citées par la réponse sur l'équipe, des noms propres. */
const BRIQUES = ["Next.js", "PostgreSQL", "Coolify", "Python", "GitHub Actions", "GPT-6 Luna (OpenAI, via Mammouth)", "Claude Haiku 5.5 (Anthropic)", "Claude Code"]

const STYLE_REPONSE = { fontSize: "0.9375rem", lineHeight: 1.6 } as const

export async function FaqAccueil({ locale }: { locale: string }) {
  const t = await getTranslations({ locale, namespace: "landing.faq" })
  // Balise d'une réponse qui devient un lien souligné vers `href`.
  const lien = (href: string) =>
    function LienReponse(chunks: ReactNode) {
      return (
        <Link href={href} className="accueil-lien-phrase hover:text-foreground">
          {chunks}
        </Link>
      )
    }
  // Chaque question est un objet `{ q, a }` de `landing.faq`.
  const question = (cle: string, reponse?: ReactNode): Pick<Question, "cle" | "question" | "reponse"> => ({
    cle,
    question: t(`${cle}.q`),
    reponse: reponse ?? t(`${cle}.a`),
  })

  const etapes = t.raw("fonctionnement.steps") as { title: string; desc: string }[]
  const categories: { titre: string; questions: Question[] }[] = [
    {
      titre: t("catLoiclair"),
      questions: [
        question("gratuite"),
        {
          ...question("equipe", t.rich("equipe.a", { lien: lien("/nous-aider") })),
          complement: (
            <div className="flex flex-wrap" style={{ gap: 8, marginTop: 12 }}>
              {BRIQUES.map((brique) => (
                <span key={brique} className="border text-muted-foreground" style={{ fontSize: 12, padding: "3px 10px", borderRadius: 999 }}>
                  {brique}
                </span>
              ))}
            </div>
          ),
        },
      ],
    },
    {
      titre: t("catMethode"),
      questions: [
        {
          ...question("fonctionnement"),
          // Les sept étapes, numérotées, de la donnée brute à l'information publiée.
          complement: (
            <ol style={{ display: "grid", gap: 12, marginTop: 14 }}>
              {etapes.map((etape, i) => (
                <li key={i} className="flex" style={{ gap: 12 }}>
                  <span
                    className="flex items-center justify-center bg-primary text-primary-foreground"
                    style={{ width: 24, height: 24, flex: "none", marginTop: 1, borderRadius: 999, fontSize: 13, fontWeight: 700 }}
                  >
                    {i + 1}
                  </span>
                  <span className="text-muted-foreground" style={STYLE_REPONSE}>
                    <span className="text-foreground" style={{ fontWeight: 600 }}>{etape.title}</span> — {etape.desc}
                  </span>
                </li>
              ))}
            </ol>
          ),
        },
        question("resumeIa"),
        question("chiffres"),
        question("modelesIa", t.rich("modelesIa.a", { prompts: lien("/documentation/choix-modele-ia") })),
      ],
    },
    {
      titre: t("catNeutralite"),
      questions: [
        question("parti"),
        question("officiel"),
        question("erreur", t.rich("erreur.a", { lien: lien("/documentation/corrections") })),
      ],
    },
    {
      titre: t("catDonnees"),
      questions: [
        {
          ...question("appareil"),
          // Deux listes plutôt qu'un paragraphe : le lecteur cherche d'un coup d'œil si une
          // donnée précise part ou reste. Chaque ligne décrit le code tel qu'il est ; un
          // envoi ajouté au site doit s'y ajouter.
          complement: (
            <div className="text-muted-foreground" style={{ ...STYLE_REPONSE, display: "grid", gap: 14, marginTop: 12 }}>
              {(["reste", "part"] as const).map((liste) => (
                <div key={liste}>
                  <p className="text-foreground" style={{ fontWeight: 600 }}>{t(`appareil.${liste}Titre`)}</p>
                  <ul style={{ display: "grid", gap: 6, marginTop: 6, paddingLeft: 20, listStyle: "disc" }}>
                    {(t.raw(`appareil.${liste}`) as string[]).map((ligne) => (
                      <li key={ligne}>{ligne}</li>
                    ))}
                  </ul>
                </div>
              ))}
              <p>{t("appareil.cookies")}</p>
              <p>{t.rich("appareil.fin", { confidentialite: lien("/confidentialite") })}</p>
            </div>
          ),
        },
        question("newsletter"),
      ],
    },
  ]

  return (
    <section className="max-w-[90rem] mx-auto px-10 lg:px-20" style={{ paddingBlock: MARGE_SECTION }}>
      <div className="grid grid-cols-1 md:grid-cols-3" style={{ gap: "2rem clamp(2rem, 5vw, 5rem)" }}>
        {/* Collé sous le menu pendant qu'on lit les réponses, à partir de `md` seulement :
          en une colonne, le titre défile avec le reste. `top` fixe : Safari ne recalcule
          pas la contrainte d'un `sticky` dont le `top` change (ARCHITECTURE.md §Pièges). */}
        <div className="md:sticky" style={{ top: "5.5rem", alignSelf: "start", minWidth: 0 }}>
          <h2 className="text-balance" style={STYLE_TITRE_SECTION}>
            {t("titre")}
          </h2>
          <p className="text-muted-foreground" style={{ marginTop: "0.9rem", fontSize: "1.0625rem", lineHeight: 1.6 }}>
            {t.rich("sousTitre", {
              mail: (chunks) => (
                <a href="mailto:contact@loiclair.fr" className="accueil-lien-phrase hover:text-foreground">
                  {chunks}
                </a>
              ),
            })}
          </p>
          {/* Le lien de l'ancienne section « Pourquoi nous faire confiance ». */}
          <Link
            href="/about"
            className="accueil-lien"
            style={{ marginTop: "0.4rem" }}
          >
            {t("methodeLien")}
            <ArrowRight aria-hidden />
          </Link>
        </div>
        <div className="md:col-span-2" style={{ display: "flex", flexDirection: "column", gap: "2.25rem", minWidth: 0 }}>
          {categories.map(({ titre, questions }) => (
            <div key={titre}>
              <h3 style={{ fontSize: "1.25rem", fontWeight: 700, lineHeight: 1.3, letterSpacing: "-0.02em" }}>{titre}</h3>
              <Accordion type="multiple" style={{ marginTop: "0.6rem" }}>
                {questions.map(({ cle, question, reponse, complement }) => (
                  <AccordionItem key={cle} value={cle} className="border-t border-b-0 last:border-b border-foreground/15">
                    <AccordionTrigger niveau="h4" className="font-semibold hover:no-underline" style={{ paddingBlock: "1.05rem", fontSize: "1.0625rem", lineHeight: 1.4 }}>
                      {question}
                    </AccordionTrigger>
                    <AccordionContent forceMount className="[[data-state=closed]>&]:hidden">
                      <div style={{ maxWidth: "44rem", paddingBottom: "0.6rem" }}>
                        <p className="text-muted-foreground" style={STYLE_REPONSE}>
                          {reponse}
                        </p>
                        {complement}
                      </div>
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

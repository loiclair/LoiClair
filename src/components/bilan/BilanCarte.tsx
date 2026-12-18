// Une carte du bilan annuel (« Mon année N au Parlement », LOI-96), dessinée une seule fois
// pour deux moteurs : la page `/les-elus/[uid]/[annee]` (navigateur) et les images de
// partage `api/og/bilan` (Satori, via `ImageResponse`). Ce que l'élu voit est donc
// exactement ce qu'il partage.
//
// Deux conséquences sur l'écriture, à ne pas défaire :
//   - Satori n'est pas un navigateur : flexbox seulement (pas de grille), tout conteneur
//     de plusieurs enfants en `display: flex`, aucun hook, aucune classe CSS. Tout est en
//     `style={{}}`, ce qui est aussi la règle du projet pour Safari.
//   - Les mesures sont en unités `u` = 1/100 de la largeur de la carte. Satori reçoit des
//     pixels (`u` nombre, 10,8 pour 1080 px) ; la page reçoit `'1cqw'` et pose
//     `containerType: 'inline-size'` sur le cadre, ce que fait `CadreCarte`.
//
// Composant serveur pur : le traducteur `t` (namespace `bilan`) et le traducteur des
// thèmes arrivent en props. Mise en page reprise de la maquette v5 approuvée
// (`mockups/bilan-annuel/bilan-annuel-v5.html`).

import type { CSSProperties, ReactNode } from 'react';
import LogoLc from '@/components/LogoLc';
import { libelleTheme } from '@/lib/themes-dossiers';
import type { ContourDepartement } from '@/lib/contour-departement';
import {
  genreElu,
  mandatPartiel,
  type TypeJoursEcartes,
  type Bilan,
  type CarteBilan,
  type MesureAffichee,
  type Palier,
  type RecapBloc,
} from '@/lib/bilan-annuel';

/** Traducteur du namespace `bilan`, tel que `getTranslations` le rend, élargi. */
export type TraducteurBilan = (cle: string, valeurs?: Record<string, string | number>) => string;

export type FormatCarte = 'story' | 'feed';

/** Proportions des deux formats de carte : 9:16 (story) et 4:5 (publication). */
export const HAUTEUR_U: Record<FormatCarte, number> = { story: 177.78, feed: 125 };

// Couleurs de la maquette v5 : teal Lc et vague, or des paliers, couleurs d'éléments
// (apolitiques) pour les cartes, sauf la brique de `textes`, choisie par Alex pour ne pas
// la confondre avec le teal de `force` (LOI-95). Fixes, quel que soit le thème : une image
// partagée n'en a pas.
const C = {
  lc: '#00babb',
  trait: '#00787d',
  or: '#D4A54A',
  encre: '#1C1917',
  gris: '#6B635C',
  grisClair: '#A8A29E',
  clair: '#F7F5F2',
  fond: {
    force: '#0E6468',
    distinctions: '#85650C',
    chiffres: '#5A4275',
    sujets: '#6D3A5D',
    textes: '#944A32',
    fin: '#1C1917',
  },
};

const VAGUE_D = 'M-20,300 C60,300 120,230 180,190 C230,160 260,150 290,150 C330,150 350,190 390,190 C410,190 420,175 440,160';

export type ContexteCarte = {
  bilan: Bilan;
  locale: string;
  t: TraducteurBilan;
  /** Traducteur du namespace `themesDossiers`. */
  tThemes: (cle: string) => string;
  /** Pixels par unité (images) ou longueur CSS d'une unité (`'1cqw'`, page). */
  u: number | string;
  format: FormatCarte;
  /** Portrait officiel : l'URL de la chambre (page) ou son contenu en data URL (image). */
  photo: string | null;
  /** Adresse de la fiche de l'élu, pour le bouton de la carte de fin : un lien dans la
   *  page, absent dans les images (le bouton y reste un visuel). */
  lienFiche?: string;
  /** Logo du groupe de l'élu : son adresse (page) ou son contenu en data URL (image),
   *  `null` sans logo. */
  logoGroupe?: string | null;
  contour: ContourDepartement | null;
  /** Les périodes comptées de l'année en toutes lettres, chez un élu à jours écartés ;
   *  `null` sinon, ou sur un bilan figé avant la colonne. */
  periodes: string | null;
};

/** Une longueur de `n` unités, en pixels ou en `calc()`. */
function mesureur(u: number | string) {
  return (n: number): number | string => (typeof u === 'number' ? n * u : `calc(${n} * ${u})`);
}

// ─── Formats de nombres et de dates ────────────────────────────────────────────

export function formatNombre(n: number, locale: string): string {
  return new Intl.NumberFormat(locale).format(n);
}

/** La valeur d'une mesure : un taux arrondi pour la participation, un compte sinon. */
export function formatValeur(m: MesureAffichee, locale: string): string {
  if (m.mesure === 'cpPart') {
    return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(m.valeur / 100);
  }
  return formatNombre(m.valeur, locale);
}

/** « 15 décembre 2026 » ; la date du gel est un jour civil, lu en UTC. */
export function formatDateGel(jour: string, locale: string): string {
  const date = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${jour}T00:00:00Z`));
  // « 1er décembre » : `Intl` écrit « 1 décembre », que l'usage français n'admet pas.
  return locale === 'fr' ? date.replace(/^1 /, '1er ') : date;
}

/** Le libellé d'une mesure, accordé au nombre et au genre de l'élu. */
export function libelleMesure(t: TraducteurBilan, m: MesureAffichee, genre: 'F' | 'M'): string {
  return t(`mesure.${m.mesure}`, { n: m.valeur, genre });
}

/** Le nom complet, la ligne de mandat (« Député · Meurthe-et-Moselle ») et le groupe. */
export function identite(bilan: Bilan, t: TraducteurBilan) {
  const { elu } = bilan.donnees;
  const mandat = t('mandat', { chambre: bilan.chambre, genre: genreElu(bilan.donnees) });
  return {
    nom: `${elu.prenom} ${elu.nom}`,
    mandat: elu.departement ? `${mandat} · ${elu.departement}` : mandat,
    groupe: elu.groupe?.libelle ?? null,
  };
}

/** Un texte coupé à `max` caractères, sur un espace, avec « … » : les cartes ont une
 *  hauteur fixe et les deux moteurs ne savent pas tous deux limiter un nombre de lignes. */
function couper(texte: string, max: number): string {
  if (texte.length <= max) return texte;
  const coupe = texte.slice(0, max);
  return `${coupe.slice(0, Math.max(coupe.lastIndexOf(' '), max - 12)).replace(/[\s,;:’'-]+$/, '')}…`;
}

// ─── Briques ───────────────────────────────────────────────────────────────────

function Vague({ hauteur = '45%', opacite = 1 }: { hauteur?: string; opacite?: number }) {
  return (
    <svg
      viewBox="0 0 400 300"
      preserveAspectRatio="none"
      width="100%"
      height={hauteur}
      style={{ position: 'absolute', left: 0, bottom: 0, width: '100%', height: hauteur, opacity: opacite }}
    >
      <path d={VAGUE_D} fill="none" stroke={C.trait} strokeWidth="22" strokeLinecap="round" />
    </svg>
  );
}

function Marque({ x, couleur = '#fff' }: { x: ContexteCarte; couleur?: string }) {
  const p = mesureur(x.u);
  return (
    <div style={{ position: 'absolute', left: p(7), bottom: p(6), display: 'flex', alignItems: 'center', gap: p(2), color: couleur, opacity: 0.9 }}>
      <LogoLc taille={typeof x.u === 'number' ? 6 * x.u : `calc(6 * ${x.u})`} style={{ color: couleur }} />
      <span style={{ fontSize: p(4.2), fontWeight: 700, letterSpacing: p(-0.08) }}>LoiClair</span>
    </div>
  );
}

function DateGel({ x }: { x: ContexteCarte }) {
  const p = mesureur(x.u);
  return (
    <div style={{ position: 'absolute', right: p(7), bottom: p(6.6), display: 'flex', fontSize: p(2.8), fontWeight: 600, opacity: 0.8 }}>
      {x.t('dateGel', { date: formatDateGel(x.bilan.figeLe, x.locale) })}
    </div>
  );
}

function Surtitre({ x, children, couleur }: { x: ContexteCarte; children: ReactNode; couleur?: string }) {
  const p = mesureur(x.u);
  return (
    <div style={{ display: 'flex', fontSize: p(3), fontWeight: 700, letterSpacing: p(0.42), textTransform: 'uppercase', opacity: 0.85, color: couleur, margin: `0 0 ${css(x, 6)}`, flexShrink: 0 }}>
      {children}
    </div>
  );
}

/** La pilule or « TOP 5 % ». `taille` : hauteur de lettre du pourcentage, en unités. */
function PiluleTop({ x, palier, taille = 5.4 }: { x: ContexteCarte; palier: Palier; taille?: number }) {
  const p = mesureur(x.u);
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: p(1.4), flex: 'none', alignSelf: 'flex-start', backgroundColor: C.or, color: C.encre, borderRadius: 999, padding: `${css(x, 1.4)} ${css(x, 3.6)}`, lineHeight: 1 }}>
      <span style={{ fontSize: p(3), fontWeight: 700, letterSpacing: p(0.42) }}>{x.t('top')}</span>
      <span style={{ fontSize: p(taille), fontWeight: 700, letterSpacing: p(-0.2), whiteSpace: 'nowrap' }}>{x.t('palier', { palier })}</span>
    </div>
  );
}

/** Le portrait rond, ou les initiales quand la chambre n'en publie pas. */
function Portrait({ x, taille, bord = 1 }: { x: ContexteCarte; taille: number; bord?: number }) {
  const p = mesureur(x.u);
  const { elu } = x.bilan.donnees;
  const cadre: CSSProperties = {
    // `relative` : peint au-dessus de la vague, en position absolue, qui le précède.
    position: 'relative', width: p(taille), height: p(taille), borderRadius: 9999, flex: 'none',
    border: `${css(x, bord)} solid rgba(255,255,255,0.9)`,
    backgroundColor: 'rgba(255,255,255,0.2)',
  };
  if (!x.photo) {
    return (
      <div style={{ ...cadre, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: p(taille * 0.36), fontWeight: 700, color: '#fff' }}>
        {`${elu.prenom[0] ?? ''}${elu.nom[0] ?? ''}`}
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element -- portrait officiel servi par la chambre, jamais copié par `next/image` (photo-elu.ts)
  return <img src={x.photo} alt="" width={typeof x.u === 'number' ? taille * x.u : undefined} height={typeof x.u === 'number' ? taille * x.u : undefined} style={{ ...cadre, objectFit: 'cover' }} />;
}

/** La ligne « Thibault Bazin · Député · Meurthe-et-Moselle » en tête des cartes : partagée
 *  seule, une carte dit toujours de qui elle parle (retour d'Alex du 2026-12-01). */
function NomEnTete({ x }: { x: ContexteCarte }) {
  const p = mesureur(x.u);
  const id = identite(x.bilan, x.t);
  return (
    <div style={{ display: 'flex', fontSize: p(3), fontWeight: 600, opacity: 0.8, marginBottom: p(x.format === 'feed' ? 3 : 5), whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flexShrink: 0 }}>
      {`${id.nom} · ${id.mandat}`}
    </div>
  );
}

/** Hauteur réservée en bas de carte à la marque et à la date, en unités : le corps ne
 *  peut pas y descendre (un contenu trop long passait sous le logo). */
const PIED_U: Record<FormatCarte, number> = { story: 16, feed: 13 };

/** Le cadre commun : fond, marges, nom de l'élu en tête, marque et date de gel. La
 *  couverture (`sansNom`) et le récap (`sansPied`) portent déjà le nom en grand.
 *  `decor` : les éléments en position absolue (vague, contour, adresse, récap entier),
 *  posés directement dans le cadre : Satori les place par rapport à leur parent direct,
 *  et le corps, qui coupe ce qui dépasserait sa hauteur, est en retrait des marges. */
function Cadre({ x, fond, children, decor, sansPied = false, sansNom = false }: { x: ContexteCarte; fond: string; children: ReactNode; decor?: ReactNode; sansPied?: boolean; sansNom?: boolean }) {
  const feed = x.format === 'feed';
  return (
    <div
      style={{
        position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column',
        width: '100%',
        // Une clé de style à `undefined` fait échouer Satori : elle n'est posée que si elle sert.
        ...(typeof x.u === 'number' ? { height: '100%' } : { aspectRatio: `100 / ${HAUTEUR_U[x.format]}` }),
        backgroundColor: fond, color: '#fff', fontFamily: '"IBM Plex Sans", system-ui, sans-serif',
        padding: `${feed ? css(x, 9) : css(x, 12)} ${css(x, 7)} ${sansPied ? css(x, 7) : css(x, PIED_U[x.format])}`,
        boxSizing: 'border-box', lineHeight: 1.3,
      }}
    >
      {decor}
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'hidden' }}>
        {!sansPied && !sansNom && <NomEnTete x={x} />}
        {children}
      </div>
      {!sansPied && <Marque x={x} />}
      {!sansPied && <DateGel x={x} />}
    </div>
  );
}

/** Longueur CSS de `n` unités, toujours en texte (pour les raccourcis `padding`, `margin`). */
function css(x: ContexteCarte, n: number): string {
  return typeof x.u === 'number' ? `${n * x.u}px` : `calc(${n} * ${x.u})`;
}

// ─── Les cartes ────────────────────────────────────────────────────────────────

function Couverture({ x }: { x: ContexteCarte }) {
  const p = mesureur(x.u);
  const feed = x.format === 'feed';
  const id = identite(x.bilan, x.t);
  const partiel = mandatPartiel(x.bilan);
  const longue = partiel !== null && partiel.type !== 'depuis' && partiel.type !== 'jours'
    && ligneEcartes(x, partiel.type, partiel.n).length > LIGNE_LONGUE;
  const cote = x.contour ? Number(x.contour.viewBox.split(' ')[2]) : 0;
  return (
    <Cadre x={x} fond={C.lc} sansNom decor={[
      <Vague key="vague" />,
      x.contour && (
        <svg
          key="contour"
          viewBox={x.contour.viewBox}
          width={typeof x.u === 'number' ? (feed ? 22 : 40) * x.u : undefined}
          height={typeof x.u === 'number' ? (feed ? 22 : 40) * x.u : undefined}
          // Sous la pastille du logo du groupe, qu'il touchait à 50 %, et plus bas encore
          // sous une ligne de jours écartés longue.
          style={{ position: 'absolute', right: feed ? p(5) : p(7), top: feed ? p(13) : longue ? '61%' : '57%', width: p(feed ? 22 : 40), height: p(feed ? 22 : 40) }}
        >
          <path d={x.contour.trace} fill="rgba(255,255,255,0.14)" stroke="#fff" strokeWidth={cote * 0.008} strokeLinejoin="round" />
        </svg>
      ),
    ]}>
      <Surtitre x={x}>{x.t('surtitreCouverture')}</Surtitre>
      <div style={{ display: 'flex', fontSize: p(feed ? 24 : 30), fontWeight: 700, letterSpacing: p(feed ? -1.4 : -1.8), lineHeight: 0.85, margin: `${css(x, feed ? 2 : 6)} 0 ${css(x, feed ? 5 : 4)}` }}>
        {String(x.bilan.annee)}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: p(4), position: 'relative' }}>
        <Portrait x={x} taille={feed ? 24 : 30} />
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
          <span style={{ fontSize: p(6.2), fontWeight: 700, letterSpacing: p(-0.12), lineHeight: 1.15 }}>{x.bilan.donnees.elu.prenom}</span>
          <span style={{ fontSize: p(6.2), fontWeight: 700, letterSpacing: p(-0.12), lineHeight: 1.15 }}>{x.bilan.donnees.elu.nom}</span>
          <span style={{ fontSize: p(3.4), opacity: 0.92, marginTop: p(1.5), lineHeight: 1.4 }}>{id.mandat}</span>
          {id.groupe && <span style={{ fontSize: p(3.4), opacity: 0.92, lineHeight: 1.4 }}>{id.groupe}</span>}
          {partiel && (
            <span style={{ fontSize: p(3.2), fontWeight: 600, marginTop: p(1), lineHeight: 1.4 }}>
              {partiel.type === 'depuis'
                ? x.t('mandatDepuis', { date: formatDateGel(partiel.date, x.locale) })
                : partiel.type === 'jours'
                  ? x.t('mandatJours', { n: partiel.n, annee: x.bilan.annee })
                  : ligneEcartes(x, partiel.type, partiel.n)}
            </span>
          )}
          {/* Le logo du groupe dans une pastille blanche, où il garde ses couleurs (retour
              d'Alex du 2026-12-02). Un logo de LoiClair, pas un portrait : rien à demander. */}
          {x.logoGroupe && (
            <div style={{ display: 'flex', alignSelf: 'flex-start', alignItems: 'center', marginTop: p(2.5), backgroundColor: '#fff', borderRadius: p(1.6), padding: `${css(x, 1.2)} ${css(x, 2.2)}` }}>
              {/* Taille fixe, logo contenu dedans : Satori exige une largeur explicite. */}
              {/* eslint-disable-next-line @next/next/no-img-element -- logo servi par le site, et image Satori */}
              <img src={x.logoGroupe} alt="" width={typeof x.u === 'number' ? 22 * x.u : undefined} height={typeof x.u === 'number' ? 7 * x.u : undefined} style={{ width: p(22), height: p(7), objectFit: 'contain' }} />
            </div>
          )}
        </div>
      </div>
    </Cadre>
  );
}

function Force({ x, carte }: { x: ContexteCarte; carte: Extract<CarteBilan, { type: 'force' }> }) {
  const p = mesureur(x.u);
  const feed = x.format === 'feed';
  const elus = x.t('chambreElus', { chambre: x.bilan.chambre });
  const genre = genreElu(x.bilan.donnees);
  // En 4:5, dès trois mesures (deux rangées), le contenu dépasse la hauteur et Satori écrase
  // les blocs les uns sur les autres : le titre passait sur la définition, la définition sur
  // la pilule. Constaté d'abord avec la note d'une année incomplète, puis sans elle sur 91
  // des 300 premiers emails du bilan, qui utilisent ce format : 51 sénateurs « Examiner les
  // textes » (3 mesures depuis les interventions en commission, LOI-124) et 40 « Contrôler ».
  const serre = feed && carte.mesures.length > 2;
  return (
    <Cadre x={x} fond={C.fond.force}>
      <Surtitre x={x}>{x.t('surtitreForce')}</Surtitre>
      <Milieu x={x}>
        <div style={{ display: 'flex', fontSize: p(serre ? 7.5 : feed ? 9 : 10), fontWeight: 700, letterSpacing: p(-0.3), lineHeight: 1.02 }}>{x.t(`fonction.${carte.fonction}`)}</div>
        <div style={{ display: 'flex', fontSize: p(serre ? 3.4 : 4), lineHeight: serre ? 1.3 : 1.45, opacity: 0.92, marginTop: p(serre ? 2 : 3) }}>{x.t(`definition.${carte.fonction}`)}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: p(4), marginTop: p(serre ? 2 : feed ? 4 : 7) }}>
          <PiluleTop x={x} palier={carte.palier} />
          <span style={{ fontSize: p(serre ? 3.4 : 4), lineHeight: serre ? 1.25 : 1.35, fontWeight: 600 }}>{x.t('phrasePalier', { palier: carte.palier, elus, genre })}</span>
        </div>
        {carte.mesures.length > 0 && (
          // Deux colonnes : Légiférer compte quatre mesures, qui débordaient sur une ligne.
          <div style={{ display: 'flex', flexWrap: 'wrap', rowGap: p(serre ? 1.8 : feed ? 3 : 5), marginTop: p(serre ? 2.5 : feed ? 4 : 8), paddingTop: p(serre ? 2.5 : feed ? 3 : 6), borderTop: '1px solid rgba(255,255,255,0.25)' }}>
            {carte.mesures.map((m) => (
              <div key={m.mesure} style={{ display: 'flex', flexDirection: 'column', width: '50%', paddingRight: p(3), boxSizing: 'border-box' }}>
                <span style={{ fontSize: p(carte.mesures.length <= 2 ? (feed ? 10 : 14) : (serre ? 5.8 : feed ? 7 : 9)), fontWeight: 700, letterSpacing: p(-0.3), lineHeight: 1 }}>{formatValeur(m, x.locale)}</span>
                <span style={{ fontSize: p(3.3), opacity: 0.9, marginTop: p(serre ? 0.8 : 1.4), lineHeight: 1.3 }}>{libelleMesure(x.t, m, genre)}</span>
                {m.palier != null && (
                  <span style={{ fontSize: p(3.3), fontWeight: 700, color: C.or, marginTop: p(0.6) }}>{x.t('mesureTop', { palier: m.palier })}</span>
                )}
              </div>
            ))}
          </div>
        )}
      </Milieu>
      <NoteProrata x={x} />
    </Cadre>
  );
}

function Distinctions({ x, carte }: { x: ContexteCarte; carte: Extract<CarteBilan, { type: 'distinctions' }> }) {
  const p = mesureur(x.u);
  const feed = x.format === 'feed';
  const genre = genreElu(x.bilan.donnees);
  // Quatre distinctions (la participation s'ajoute aux trois autres) : tailles réduites.
  const serre = carte.items.length >= 4;
  return (
    <Cadre x={x} fond={C.fond.distinctions}>
      <Surtitre x={x}>{x.t('surtitreDistinctions', { elus: x.t('chambreElus', { chambre: x.bilan.chambre }) })}</Surtitre>
      <Milieu x={x}>
        {/* La meilleure distinction en vedette (chiffre très grand), les autres dessous. */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: p(feed ? 2 : 3) }}>
          {carte.items[0].palier != null && <PiluleTop x={x} palier={carte.items[0].palier} taille={feed ? 5.4 : 6.6} />}
          <span style={{ fontSize: p(feed ? (serre ? 12 : 16) : (serre ? 20 : 24)), fontWeight: 700, letterSpacing: p(-1), lineHeight: 0.95 }}>{formatValeur(carte.items[0], x.locale)}</span>
          <span style={{ fontSize: p(feed ? 4.4 : 5.4), fontWeight: 600, lineHeight: 1.25 }}>{libelleMesure(x.t, carte.items[0], genre)}</span>
        </div>
        {carte.items.length > 1 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: p(feed ? (serre ? 2.2 : 3.5) : (serre ? 4.5 : 6)), marginTop: p(feed ? (serre ? 3 : 5) : (serre ? 6 : 9)), paddingTop: p(feed ? (serre ? 3 : 4) : (serre ? 5 : 7)), borderTop: '1px solid rgba(255,255,255,0.25)' }}>
            {carte.items.slice(1).map((m) => (
              <div key={m.mesure} style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: p(feed ? 1.2 : 1.8) }}>
                {m.palier != null && <PiluleTop x={x} palier={m.palier} taille={feed ? 4 : 4.8} />}
                <span style={{ fontSize: p(feed ? 4.6 : 5.6), fontWeight: 700, letterSpacing: p(-0.12), lineHeight: 1.15 }}>
                  {`${formatValeur(m, x.locale)} ${libelleMesure(x.t, m, genre)}`}
                </span>
              </div>
            ))}
          </div>
        )}
      </Milieu>
      <NoteProrata x={x} />
    </Cadre>
  );
}

function Chiffres({ x, carte }: { x: ContexteCarte; carte: Extract<CarteBilan, { type: 'chiffres' }> }) {
  const p = mesureur(x.u);
  const feed = x.format === 'feed';
  const genre = genreElu(x.bilan.donnees);
  const partiel = mandatPartiel(x.bilan);
  // En 4:5, cinq ou six chiffres et la note des jours écartés remplissaient la carte : la
  // note collait au dernier libellé.
  const serre = feed && carte.items.length > 4 && partiel !== null && partiel.type !== 'depuis' && partiel.type !== 'jours';
  return (
    <Cadre x={x} fond={C.fond.chiffres}>
      <Surtitre x={x}>{x.t('surtitreChiffres')}</Surtitre>
      <Milieu x={x}>
        {/* Le chiffre-vedette (le premier, choisi par `cartesDuBilan`) en très grand, les
            autres en grille dessous (retour d'Alex du 2026-12-02). */}
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <span style={{ fontSize: p(serre ? 13 : feed ? 18 : 26), fontWeight: 700, letterSpacing: p(-1), lineHeight: 0.95 }}>{formatValeur(carte.items[0], x.locale)}</span>
          <span style={{ fontSize: p(feed ? 4.4 : 5.4), fontWeight: 600, marginTop: p(serre ? 1 : 2), lineHeight: 1.25 }}>{libelleMesure(x.t, carte.items[0], genre)}</span>
        </div>
        {carte.items.length > 1 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', rowGap: p(serre ? 2 : feed ? 4 : 6), marginTop: p(serre ? 2.5 : feed ? 5 : 9), paddingTop: p(serre ? 2.5 : feed ? 4 : 7), borderTop: '1px solid rgba(255,255,255,0.25)' }}>
            {carte.items.slice(1).map((m) => (
              <div key={m.mesure} style={{ display: 'flex', flexDirection: 'column', width: '50%', paddingRight: p(3), boxSizing: 'border-box' }}>
                <span style={{ fontSize: p(serre ? 5.6 : feed ? 7 : 9), fontWeight: 700, letterSpacing: p(-0.36), lineHeight: 1 }}>{formatValeur(m, x.locale)}</span>
                <span style={{ fontSize: p(serre ? 3.1 : 3.4), opacity: 0.9, marginTop: p(serre ? 0.8 : 1.4), lineHeight: 1.3 }}>{libelleMesure(x.t, m, genre)}</span>
              </div>
            ))}
          </div>
        )}
      </Milieu>
      <NoteProrata x={x} siEcartes />
    </Cadre>
  );
}

/** Le contenu d'une carte, centré dans la hauteur entre son titre et son pied (ou sa
 *  note), un peu au-dessus du milieu : collé en haut, il laissait un grand blanc au milieu
 *  de la carte (retour d'Alex du 2026-12-02). */
function Milieu({ x, children }: { x: ContexteCarte; children: ReactNode }) {
  const p = mesureur(x.u);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', flex: 1, minHeight: 0, paddingBottom: p(x.format === 'feed' ? 3 : 8) }}>
      {children}
    </div>
  );
}

/** Libellés d'une année aux jours écartés : la ligne d'identité (couverture, récapitulatif)
 *  et la note sous les chiffres. */
const CLES_ECARTES: Record<TypeJoursEcartes, { mandat: string; dates: string; note: string }> = {
  horsPresidence: { mandat: 'mandatHorsPresidence', dates: 'mandatHorsPresidenceDates', note: 'noteProrataHorsPresidence' },
  horsGouvernement: { mandat: 'mandatHorsGouvernement', dates: 'mandatHorsGouvernementDates', note: 'noteProrataHorsGouvernement' },
  horsPresidenceGouvernement: { mandat: 'mandatHorsPresidenceGouvernement', dates: 'mandatHorsPresidenceGouvernementDates', note: 'noteProrataHorsPresidenceGouvernement' },
};

/** Longueur au-delà de laquelle la ligne d'identité prend quatre lignes : deux périodes
 *  comptées, ou presque. */
const LIGNE_LONGUE = 100;

/** La ligne d'identité d'une année aux jours écartés : avec les dates comptées, qui disent
 *  l'année, ou à défaut avec l'année seule. */
function ligneEcartes(x: ContexteCarte, type: TypeJoursEcartes, n: number): string {
  return x.periodes
    ? x.t(CLES_ECARTES[type].dates, { n, periodes: x.periodes })
    : x.t(CLES_ECARTES[type].mandat, { n, annee: x.bilan.annee });
}

/** Pour un élu qui n'a pas siégé toute l'année, sous les chiffres : « Classement rapporté à
 *  mes 222 jours de mandat en 2026 » (Alex, 2026-12-02). Le classement divise déjà chaque
 *  compte par les jours de mandat (D-376) ; sans le dire, des chiffres bruts bas à côté d'un
 *  bon palier paraissaient incohérents. Rien pour une année complète. `siEcartes` : seulement
 *  quand des jours sont écartés, pour la carte des chiffres bruts, qui ne montre aucun palier. */
function NoteProrata({ x, siEcartes = false }: { x: ContexteCarte; siEcartes?: boolean }) {
  const jours = x.bilan.donnees.activite?.jours_actifs;
  const partiel = mandatPartiel(x.bilan);
  if (!partiel || jours == null) return null;
  const ecartes = partiel.type === 'depuis' || partiel.type === 'jours' ? null : CLES_ECARTES[partiel.type];
  if (siEcartes && !ecartes) return null;
  return <NoteBas x={x} discret>{x.t(ecartes?.note ?? 'noteProrata', { n: jours, annee: x.bilan.annee })}</NoteBas>;
}

function NoteBas({ x, children, discret = false }: { x: ContexteCarte; children: ReactNode; discret?: boolean }) {
  const p = mesureur(x.u);
  return (
    <div style={{ display: 'flex', paddingTop: p(3), flexShrink: 0, fontSize: p(discret ? 3 : 3.2), lineHeight: 1.45, opacity: discret ? 0.75 : 0.92 }}>
      {children}
    </div>
  );
}

function Sujets({ x, carte }: { x: ContexteCarte; carte: Extract<CarteBilan, { type: 'sujets' }> }) {
  const p = mesureur(x.u);
  const feed = x.format === 'feed';
  const tailles = feed ? [8, 6.6, 5.6] : [10, 8, 6.6];
  // Un thème long (« Affaires étrangères et coopération ») passait sur trois lignes et
  // poussait la note sous le pied : le corps baisse avec la longueur, deux lignes au plus.
  const taille = (libelle: string, i: number) => Math.min(tailles[i], (feed ? 190 : 230) / Math.max(libelle.length, 1));
  return (
    <Cadre x={x} fond={C.fond.sujets}>
      <Surtitre x={x}>{x.t('surtitreSujets')}</Surtitre>
      <Milieu x={x}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: p(feed ? 3.5 : 5), marginTop: p(feed ? 1 : 4) }}>
          {carte.themes.map((theme, i) => (
            <div key={theme} style={{ display: 'flex', alignItems: 'center', gap: p(3) }}>
              <span style={{ fontSize: p(6), fontWeight: 700, opacity: 0.55, width: p(6), flex: 'none' }}>{String(i + 1)}</span>
              <span style={{ display: 'flex', backgroundColor: '#fff', color: C.fond.sujets, fontWeight: 700, fontSize: p(taille(libelleTheme(theme, x.tThemes), i)), letterSpacing: p(-0.12), lineHeight: 1.05, padding: `${css(x, 2)} ${css(x, 3.4)}`, borderRadius: p(1.2) }}>
                {libelleTheme(theme, x.tThemes)}
              </span>
            </div>
          ))}
        </div>
      </Milieu>
      <NoteBas x={x}>{x.t('noteSujets', { annee: x.bilan.annee, elus: x.t('chambreElus', { chambre: x.bilan.chambre }) })}</NoteBas>
    </Cadre>
  );
}

function Textes({ x, carte }: { x: ContexteCarte; carte: Extract<CarteBilan, { type: 'textes' }> }) {
  const p = mesureur(x.u);
  const feed = x.format === 'feed';
  const genre = genreElu(x.bilan.donnees);
  // Titres coupés selon la place : jusqu'à 95 caractères (trois lignes au plus) quand les
  // trois tiennent ensemble, sinon 75 (retours d'Alex du 2026-12-02 : 65 laissait de la
  // place vide, 120 faisait des titres de cinq lignes).
  const titres = carte.textes.map((t) => (x.locale === 'en' && t.titre_en ? t.titre_en : t.titre));
  const limite = feed
    ? (titres.reduce((n, t) => n + Math.min(t.length, 90), 0) <= 190 ? 90 : 65)
    : (titres.reduce((n, t) => n + Math.min(t.length, 95), 0) <= 220 ? 95 : 75);
  return (
    <Cadre x={x} fond={C.fond.textes}>
      <Surtitre x={x}>{x.t('surtitreTextes', { genre })}</Surtitre>
      <Milieu x={x}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: p(feed ? 3 : 6) }}>
          {carte.textes.map((texte, i) => {
            const titre = x.locale === 'en' && texte.titre_en ? texte.titre_en : texte.titre;
            // Les rôles d'abord, puis les comptes non nuls.
            const detail = [
              texte.rapporteur ? x.t('roleRapporteur', { genre }) : null,
              texte.auteur ? x.t('roleAuteur', { genre }) : null,
              texte.interventions > 0 ? x.t('texteInterventions', { n: texte.interventions }) : null,
              texte.amendements > 0 ? x.t('texteAmendements', { n: texte.amendements }) : null,
              (texte.reunions ?? 0) > 0 ? x.t('texteReunions', { n: texte.reunions ?? 0 }) : null,
            ].filter(Boolean).join(' · ');
            return (
              <div key={texte.uid} style={{ display: 'flex', gap: p(3.5) }}>
                <span style={{ fontSize: p(feed ? 6 : 8), fontWeight: 700, opacity: 0.5, lineHeight: 1, width: p(7), flex: 'none' }}>{String(i + 1)}</span>
                <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
                  <span style={{ fontSize: p(feed ? 4 : 5), fontWeight: 700, lineHeight: 1.25, letterSpacing: p(-0.05) }}>{couper(titre, limite)}</span>
                  <span style={{ fontSize: p(feed ? 3.2 : 3.6), opacity: 0.85, marginTop: p(feed ? 1 : 1.6) }}>{detail}</span>
                </div>
              </div>
            );
          })}
        </div>
      </Milieu>
      {/* Un titre traduit par l'IA porte la mention IA (D-002, `lib/titre-dossier.ts`). */}
      <NoteBas x={x}>
        {x.t('noteTextes', { annee: x.bilan.annee, chambre: x.bilan.chambre })
          + (x.locale === 'en' && carte.textes.some((t) => t.titre_en) ? ` ${x.t('mentionTraductionIA')}` : '')}
      </NoteBas>
    </Cadre>
  );
}

function Recap({ x, carte }: { x: ContexteCarte; carte: Extract<CarteBilan, { type: 'recap' }> }) {
  const p = mesureur(x.u);
  const feed = x.format === 'feed';
  const id = identite(x.bilan, x.t);
  const genre = genreElu(x.bilan.donnees);
  // Les jours écartés se redisent ici : le récapitulatif circule seul, sans la couverture.
  const partiel = mandatPartiel(x.bilan);
  let ecartes = partiel && partiel.type !== 'depuis' && partiel.type !== 'jours'
    ? ligneEcartes(x, partiel.type, partiel.n)
    : null;
  // En 4:5, une ligne longue coupait le nom en haut du bandeau : l'année remplace alors les
  // dates, que la couverture dit.
  if (feed && ecartes && ecartes.length > LIGNE_LONGUE && partiel && partiel.type !== 'depuis' && partiel.type !== 'jours') {
    ecartes = ligneEcartes({ ...x, periodes: null }, partiel.type, partiel.n);
  }
  // Hauteur du bandeau en unités et non en % : une marge en % se calcule sur la largeur
  // (constaté dans Satori, et c'est la règle CSS), ce qui faisait remonter le corps dessous.
  // 34 % en story (40 % avant le bloc du texte n° 1, qui manquait alors de place).
  // 34 % aussi en 4:5 avec la ligne des jours écartés, qui poussait le nom contre le bord.
  const tete = (feed && !ecartes ? 0.3 : 0.34) * HAUTEUR_U[x.format];
  // Quatre lignes à gauche (trois distinctions et la participation aux votes) : en story,
  // le corps dépassait jusqu'à 55 px une fois les pastilles remises sur leur ligne (mesuré
  // le 2026-12-17 sur les 922 bilans 2026). Les espacements se resserrent, pas les textes.
  // La liste passe aussi en 3,3 et la pastille en 2,5 en story (3,6 et 2,8 avant) : à la
  // taille d'avant, « Amendements » et sa pastille ne tenaient pas sur une ligne.
  const serre = !feed && carte.gauche.items.length >= 4;
  // `flex: 1` : sans lui, la liste prend sa largeur minimale dans sa colonne, et chaque
  // mot passe à la ligne (constaté en 4:5).
  const liste = (titre: string, lignes: ReactNode[]) => (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
      <span style={{ fontSize: p(feed ? 2.9 : 3.4), fontWeight: 500, color: C.gris, marginBottom: p(feed ? 1.4 : 2) }}>{titre}</span>
      <div style={{ display: 'flex', flexDirection: 'column', gap: p(feed ? 0.8 : serre ? 1 : 1.4), fontSize: p(feed ? 3 : 3.3), fontWeight: 600, lineHeight: 1.3 }}>
        {lignes.map((ligne, i) => (
          <div key={i} style={{ display: 'flex', gap: p(1.6), alignItems: 'flex-start' }}>
            <span style={{ color: C.grisClair, flex: 'none' }}>{String(i + 1)}</span>
            {/* `minWidth: 0` : sans lui, un libellé long ne passe pas à la ligne et se fait couper. */}
            <div style={{ display: 'flex', flex: 1, minWidth: 0 }}>{ligne}</div>
          </div>
        ))}
      </div>
    </div>
  );
  const pilule = (palier: Palier, taille: number) => (
    <span style={{ display: 'flex', backgroundColor: C.or, color: C.encre, fontWeight: 700, fontSize: p(taille), borderRadius: 999, padding: `0 ${css(x, taille * 0.5)}`, whiteSpace: 'nowrap', flex: 'none', lineHeight: 1.35 }}>
      {x.t('recapTop', { palier })}
    </span>
  );
  const gauche = carte.gauche.type === 'distinctions'
    ? liste(x.t('recapDistinctions'), carte.gauche.items.map((m) => (
        // `flex: 1` : sans largeur définie, Satori renvoyait la pastille à la ligne même
        // derrière un libellé court (« Speeches », 2026-12-17) ; en story, 59 récaps sur 922
        // dépassaient ainsi du corps et perdaient le texte n° 1 (Thibault Bazin).
        <div key={m.mesure} style={{ display: 'flex', flex: 1, alignItems: 'center', flexWrap: 'wrap', columnGap: p(1.6), rowGap: p(0.6), minWidth: 0 }}>
          <span style={{ flex: '0 1 auto', minWidth: 0 }}>{x.t(`mesureCourte.${m.mesure}`, { genre })}</span>
          {m.palier != null && pilule(m.palier, feed ? 2.4 : 2.5)}
        </div>
      )))
    // Lignes courtes (« 37 % · Participation aux votes ») : les libellés longs des
    // mesures faisaient déborder le récap sur son pied.
    : liste(x.t('recapAnnee'), carte.gauche.items.map((m) => (
        <span key={m.mesure}>{`${formatValeur(m, x.locale)} · ${x.t(`mesureCourte.${m.mesure}`, { genre })}`}</span>
      )));
  const bloc = (b: RecapBloc) => {
    const titre = { classement: 'recapClassement', force: 'recapForce', forcePalier: 'recapForcePalier', chiffre: null }[b.type];
    const grand = (contenu: ReactNode, mot = false) => (
      <div style={{ display: 'flex', fontSize: p(mot ? (feed ? 4.8 : 6) : (feed ? 7 : 8)), fontWeight: 700, letterSpacing: p(-0.3), lineHeight: mot ? 1.15 : 1.05 }}>{contenu}</div>
    );
    return (
      <div key={b.type} style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
        <span style={{ fontSize: p(feed ? 2.9 : 3.4), fontWeight: 500, color: C.gris, marginBottom: p(feed ? 1.4 : 2) }}>
          {b.type === 'chiffre' ? libelleMesure(x.t, b.item, genre).replace(/^./, (c) => c.toUpperCase()) : x.t(titre!)}
        </span>
        {b.type === 'classement' || b.type === 'forcePalier'
          ? <div style={{ display: 'flex' }}>{pilule(b.palier, feed ? 4.6 : 6)}</div>
          : b.type === 'force' ? grand(x.t(`fonction.${b.fonction}`), true) : grand(formatValeur(b.item, x.locale))}
      </div>
    );
  };
  return (
    // Tout en `decor` : Satori place un élément absolu par rapport à son parent direct, et
    // le corps du cadre est en retrait de ses marges (le bandeau perdait sa pleine largeur).
    <Cadre x={x} fond={C.clair} sansPied decor={[
      <div key="tete" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: p(tete), display: 'flex', alignItems: 'flex-end', gap: p(4), padding: `0 ${css(x, 7)} ${css(x, 5)}`, backgroundColor: C.lc, color: '#fff', overflow: 'hidden', boxSizing: 'border-box' }}>
        <Vague hauteur="100%" opacite={0.9} />
        <div style={{ position: 'absolute', top: p(feed ? 2.5 : 4), left: p(6), display: 'flex', fontSize: p(feed ? 11 : 17), fontWeight: 700, letterSpacing: p(-1), color: 'rgba(255,255,255,0.28)', lineHeight: 1 }}>{String(x.bilan.annee)}</div>
        <Portrait x={x} taille={feed ? 20 : 26} />
        <div style={{ display: 'flex', flexDirection: 'column', position: 'relative', flex: 1, minWidth: 0 }}>
          <span style={{ fontSize: p(6.6), fontWeight: 700, letterSpacing: p(-0.2), lineHeight: 1.05 }}>{x.bilan.donnees.elu.prenom}</span>
          <span style={{ fontSize: p(6.6), fontWeight: 700, letterSpacing: p(-0.2), lineHeight: 1.05 }}>{x.bilan.donnees.elu.nom}</span>
          <span style={{ fontSize: p(3.2), opacity: 0.92, marginTop: p(1) }}>{id.groupe ? `${id.mandat} · ${id.groupe}` : id.mandat}</span>
          {ecartes && <span style={{ fontSize: p(2.9), fontWeight: 600, marginTop: p(0.8), lineHeight: 1.35 }}>{ecartes}</span>}
        </div>
      </div>,
      // Le corps tient entre le bandeau et le pied, les grands blocs collés en bas ; ce qui
      // dépasserait est coupé plutôt que de passer sous le pied.
      <div key="corps" style={{ position: 'absolute', top: p(tete + (feed ? 4 : 6)), bottom: p(feed ? 14 : 18), left: p(7), right: p(7), display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: p(feed || serre ? 4 : 6), color: C.encre, overflow: 'hidden' }}>
        {/* Rien ne rapetisse pour tenir : le corps est centré, donc ce qui dépasse est coupé en
            haut comme en bas, sans erreur. Une taille ou un espacement changé ici se remesure sur
            tous les bilans de l'année (hauteur du corps rendu, au format story et 4:5). */}
        {/* Une colonne vide (élu sans thème, ou sans aucun chiffre) laissait son titre seul. */}
        {(carte.gauche.items.length > 0 || x.bilan.donnees.themes.length > 0) && (
          <div style={{ display: 'flex', gap: p(5), flexShrink: 0 }}>
            {carte.gauche.items.length > 0 && <div style={{ display: 'flex', flex: 1, minWidth: 0 }}>{gauche}</div>}
            {x.bilan.donnees.themes.length > 0 && (
              <div style={{ display: 'flex', flex: 1, minWidth: 0 }}>
                {liste(x.t('recapSujets'), x.bilan.donnees.themes.slice(0, 3).map((theme) => <span key={theme}>{libelleTheme(theme, x.tThemes)}</span>))}
              </div>
            )}
          </div>
        )}
        {carte.blocs.length > 0 && <div style={{ display: 'flex', gap: p(5), flexShrink: 0 }}>{carte.blocs.map(bloc)}</div>}
        {/* Le texte n° 1 de l'année, pour que le récap résume aussi la carte des textes
            (retour d'Alex du 2026-12-02). Absent pour un élu sans texte dans l'année. */}
        {x.bilan.donnees.textes[0] && (() => {
          const t = x.bilan.donnees.textes[0];
          const titre = x.locale === 'en' && t.titre_en ? t.titre_en : t.titre;
          const role = t.rapporteur ? x.t('roleRapporteur', { genre }) : t.auteur ? x.t('roleAuteur', { genre }) : null;
          return (
            <div style={{ display: 'flex', flexDirection: 'column', flexShrink: 0, paddingTop: p(feed ? 3 : serre ? 3.5 : 5), borderTop: `1px solid ${C.grisClair}` }}>
              <span style={{ fontSize: p(feed ? 2.9 : 3.4), fontWeight: 500, color: C.gris, marginBottom: p(feed ? 1 : 1.6) }}>{x.t('recapTexte', { genre })}</span>
              <span style={{ fontSize: p(feed ? 3.4 : 4.2), fontWeight: 700, lineHeight: 1.25 }}>{couper(titre, feed ? 60 : 75)}</span>
              {role && <span style={{ fontSize: p(feed ? 2.8 : 3.3), color: C.gris, marginTop: p(0.8) }}>{role}</span>}
            </div>
          );
        })()}
      </div>,
      <div key="pied" style={{ position: 'absolute', left: p(7), right: p(7), bottom: p(feed ? 4.5 : 6), display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: C.encre, fontWeight: 700 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: p(2) }}>
          <LogoLc taille={typeof x.u === 'number' ? 6 * x.u : `calc(6 * ${x.u})`} style={{ color: C.encre }} />
          <span style={{ fontSize: p(4.2), letterSpacing: p(-0.08) }}>LoiClair</span>
        </div>
        {/* Même date que les autres cartes (« Données au 2 décembre 2026 »). */}
        <span style={{ fontSize: p(2.8), fontWeight: 600, opacity: 0.8 }}>{x.t('dateGel', { date: formatDateGel(x.bilan.figeLe, x.locale) })}</span>
      </div>,
    ]}>
      {null}
    </Cadre>
  );
}

function Fin({ x }: { x: ContexteCarte }) {
  const p = mesureur(x.u);
  const elus = x.t('chambreElus', { chambre: x.bilan.chambre });
  return (
    <Cadre x={x} fond={C.fond.fin}>
      <Surtitre x={x}>{x.t('surtitreFin')}</Surtitre>
      <Milieu x={x}>
        <div style={{ display: 'flex', fontSize: p(6.2), fontWeight: 600, letterSpacing: p(-0.12), lineHeight: 1.15 }}>
          {x.t('finTexte')}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', marginTop: p(8), fontSize: p(3.3), lineHeight: 1.45, opacity: 0.8 }}>
          <span style={{ fontWeight: 700 }}>{x.t('caveatTitre')}</span>
          <span>{x.t('caveatTexte', { elus })}</span>
        </div>
        {/* Un bouton plutôt que l'adresse, qui ne se cliquait pas (retour d'Alex du
            2026-12-02) : un vrai lien vers la fiche dans la page, un visuel dans l'image. */}
        {x.lienFiche ? (
          <a href={x.lienFiche} style={{ ...styleCta(x), textDecoration: 'none' }}>{x.t('finCta')}</a>
        ) : (
          <div style={styleCta(x)}>{x.t('finCta')}</div>
        )}
      </Milieu>
    </Cadre>
  );
}

/** Le bouton de la carte de fin : pilule teal, à gauche, sous le texte. */
function styleCta(x: ContexteCarte): CSSProperties {
  const p = mesureur(x.u);
  return {
    display: 'flex', alignSelf: 'flex-start', marginTop: p(x.format === 'feed' ? 6 : 10),
    backgroundColor: C.lc, color: '#fff', fontSize: p(4.6), fontWeight: 700,
    padding: `${css(x, 2.6)} ${css(x, 5.5)}`, borderRadius: 999,
  };
}

/** Une carte du bilan, selon son type. */
export function BilanCarte({ carte, ...x }: ContexteCarte & { carte: CarteBilan }) {
  switch (carte.type) {
    case 'couverture': return <Couverture x={x} />;
    case 'force': return <Force x={x} carte={carte} />;
    case 'distinctions': return <Distinctions x={x} carte={carte} />;
    case 'chiffres': return <Chiffres x={x} carte={carte} />;
    case 'sujets': return <Sujets x={x} carte={carte} />;
    case 'textes': return <Textes x={x} carte={carte} />;
    case 'recap': return <Recap x={x} carte={carte} />;
    case 'fin': return <Fin x={x} />;
  }
}

/**
 * L'aperçu de lien (1200 × 630), image Open Graph de la page du bilan : le teal de la
 * couverture, le portrait, le nom, l'année et jusqu'à trois paliers. `u` = 12 px.
 */
export function BilanApercu({ x, cartes }: { x: Omit<ContexteCarte, 'format'>; cartes: CarteBilan[] }) {
  const ctx: ContexteCarte = { ...x, format: 'story' };
  const p = mesureur(x.u);
  const id = identite(x.bilan, x.t);
  const genre = genreElu(x.bilan.donnees);
  const force = cartes.find((c) => c.type === 'force');
  const distinctions = cartes.find((c) => c.type === 'distinctions');
  const lignes: { palier: Palier; texte: string }[] = [
    ...(force && force.type === 'force' ? [{ palier: force.palier, texte: x.t(`fonction.${force.fonction}`) }] : []),
    ...(distinctions && distinctions.type === 'distinctions'
      ? distinctions.items.filter((m) => m.palier != null).map((m) => ({ palier: m.palier as Palier, texte: x.t(`mesureCourte.${m.mesure}`, { genre }) }))
      : []),
  ].slice(0, 3);
  // Mise en page propre au paysage (52,5 u de haut) : la colonne de gauche porte l'année et
  // l'élu, celle de droite les paliers ; marque en haut à droite, date en bas à droite.
  return (
    <div style={{ position: 'relative', overflow: 'hidden', display: 'flex', width: '100%', height: '100%', backgroundColor: C.lc, color: '#fff', fontFamily: '"IBM Plex Sans"', padding: `${css(ctx, 5)} ${css(ctx, 6)}`, boxSizing: 'border-box', lineHeight: 1.3 }}>
      <Vague hauteur="60%" />
      <div style={{ display: 'flex', flexDirection: 'column', width: '56%' }}>
        <span style={{ fontSize: p(1.8), fontWeight: 700, letterSpacing: p(0.25), textTransform: 'uppercase', opacity: 0.85 }}>{x.t('surtitreCouverture')}</span>
        <div style={{ display: 'flex', fontSize: p(12), fontWeight: 700, letterSpacing: p(-0.7), lineHeight: 0.9, margin: `${css(ctx, 2.4)} 0 ${css(ctx, 3.4)}` }}>{String(x.bilan.annee)}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: p(2.4) }}>
          <Portrait x={ctx} taille={12} bord={0.5} />
          <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
            <span style={{ fontSize: p(3.4), fontWeight: 700, lineHeight: 1.1 }}>{id.nom}</span>
            <span style={{ fontSize: p(1.8), opacity: 0.92, marginTop: p(0.6) }}>{id.mandat}</span>
            {id.groupe && <span style={{ fontSize: p(1.8), opacity: 0.92 }}>{id.groupe}</span>}
          </div>
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: p(2), width: '44%', paddingLeft: p(2) }}>
        {lignes.map((l) => (
          <div key={l.texte} style={{ display: 'flex', alignItems: 'center', gap: p(1.4) }}>
            <span style={{ display: 'flex', flex: 'none', backgroundColor: C.or, color: C.encre, fontWeight: 700, fontSize: p(2.1), borderRadius: 999, padding: `${css(ctx, 0.5)} ${css(ctx, 1.3)}`, whiteSpace: 'nowrap' }}>
              {x.t('mesureTop', { palier: l.palier }).toUpperCase()}
            </span>
            <span style={{ fontSize: p(2.6), fontWeight: 700, lineHeight: 1.15, minWidth: 0 }}>{l.texte}</span>
          </div>
        ))}
      </div>
      <div style={{ position: 'absolute', right: p(6), top: p(4.6), display: 'flex', alignItems: 'center', gap: p(1.2), opacity: 0.9 }}>
        <LogoLc taille={typeof x.u === 'number' ? 3.4 * x.u : `calc(3.4 * ${x.u})`} style={{ color: '#fff' }} />
        <span style={{ fontSize: p(2.5), fontWeight: 700 }}>LoiClair</span>
      </div>
      <div style={{ position: 'absolute', right: p(6), bottom: p(3.4), display: 'flex', fontSize: p(1.6), fontWeight: 600, opacity: 0.85 }}>
        {x.t('dateGel', { date: formatDateGel(x.bilan.figeLe, x.locale) })}
      </div>
    </div>
  );
}

/** Le cadre d'une carte dans la page : fixe la largeur de référence de l'unité `cqw`. */
export function CadreCarte({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return <div style={{ containerType: 'inline-size', width: '100%', ...style }}>{children}</div>;
}

'use client';

// Le lecteur du bilan annuel (LOI-96). Reçoit les cartes déjà dessinées par le serveur
// (`BilanCarte`, en nœuds React), leurs adresses d'image et tous ses libellés en props :
// aucune traduction ne part au navigateur pour lui. Appelé par `page.tsx` du même dossier.
//
// Deux mises en page, choisies par la largeur dès le premier affichage (feuille de style
// en bas, pour que le serveur rende déjà la bonne) :
//   - téléphone (< 768 px) : la carte en plein écran dès l'ouverture, qui défile seule
//     toutes les 7 s. On glisse pour changer de carte, on touche pour faire apparaître
//     les boutons (Retour, Partager, Télécharger) quelques secondes, on maintient pour la
//     pause. Retour revient à la page d'où l'on venait, à défaut à la fiche de l'élu.
//   - ordinateur : un paquet de cartes, la courante devant, les autres empilées de part
//     et d'autre ; flèches, clavier et clic sur une carte font glisser le paquet, à la
//     main. « Voir mon année » lance le diaporama en plein écran (API
//     Fullscreen, calque fixe à défaut) ; « Revoir » à la fin, qui quitte le plein écran.
// Retours d'Alex du 2026-12-01.
//
// Deux actions : « Partager » partage le lien de la page (`ShareButton` : feuille du
// téléphone, réseaux sur ordinateur) ; « Télécharger les N cartes » télécharge les PNG.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as PointerEventReact, type ReactNode } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Download, Play, RotateCcw, Share, X } from 'lucide-react';
import ShareButton from '@/components/ShareButton';
import { useRouter } from '@/i18n/navigation';

export type CarteLecteur = {
  type: string;
  noeud: ReactNode;
  /** Image PNG de la carte, au format story (1080 × 1920). */
  image: string;
};

export type LibellesLecteur = {
  toutTelecharger: string;
  lienPartage: string;
  precedente: string;
  suivante: string;
  /** « Carte {i} sur 8 » : `{i}` est remplacé ici par le numéro de la carte. */
  carteNumero: string;
  aideMobile: string;
  erreurImage: string;
  lancer: string;
  revoir: string;
  retour: string;
};

type Props = {
  cartes: CarteLecteur[];
  libelles: LibellesLecteur;
  /** Préfixe des fichiers téléchargés : `loiclair-2026-PA642847`. */
  nomFichier: string;
  shareUrl: string;
  messagePartage: string;
  /** Chemin de la fiche de l'élu, sans la langue : la sortie de Retour à défaut d'historique. */
  fiche: string;
};

/** accueil : feuilletage à la main, sans défilement ; lecture : diaporama ; fin : Revoir. */
type Phase = 'accueil' | 'lecture' | 'fin';

const DUREE_MS = 7000;
const sansAbonnement = () => () => {};
/** Temps d'affichage des boutons après un toucher, lecture en pause pendant ce temps. */
const BOUTONS_MS = 4000;
/** Au-delà, un glissement horizontal change de carte ; en deçà, c'est un toucher. */
const SEUIL_GLISSE_PX = 40;
/** Un appui plus long met en pause sans rien faire d'autre au relâcher. */
const APPUI_LONG_MS = 300;

const ecouterLargeur = (rappel: () => void) => {
  const mq = window.matchMedia('(max-width: 767px)');
  mq.addEventListener('change', rappel);
  return () => mq.removeEventListener('change', rappel);
};

/** Lit l'image d'une carte en fichier PNG. */
async function fichierCarte(url: string, nom: string): Promise<File> {
  const reponse = await fetch(url);
  if (!reponse.ok) throw new Error(`image ${reponse.status}`);
  return new File([await reponse.blob()], nom, { type: 'image/png' });
}

/** Fait télécharger un fichier par le navigateur. */
function telechargerFichier(fichier: File) {
  const lien = document.createElement('a');
  lien.href = URL.createObjectURL(fichier);
  lien.download = fichier.name;
  document.body.appendChild(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(lien.href), 10_000);
}

export default function BilanLecteur({ cartes, libelles, nomFichier, shareUrl: shareUrlServeur, messagePartage, fiche }: Props) {
  // L'adresse partagée est celle de la page où l'on est : sur l'app d'essai, l'adresse de
  // loiclair.fr que calcule le serveur menait à une version qui n'a pas forcément le
  // bilan. Celle du serveur sert au premier rendu, avant que le navigateur ne la donne.
  const shareUrl = useSyncExternalStore(
    sansAbonnement,
    () => `${window.location.origin}${window.location.pathname}`,
    () => shareUrlServeur,
  );
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>('accueil');
  const [index, setIndex] = useState(0);
  // Sens du dernier pas, pour l'entrée de la carte : par la droite en avançant.
  const [sens, setSens] = useState<1 | -1>(1);
  const [pause, setPause] = useState(false);
  const [boutons, setBoutons] = useState(false);
  const [pleinOrdi, setPleinOrdi] = useState(false);
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState(false);
  const geste = useRef<{ x: number; y: number; t: number } | null>(null);
  const minuteurAppui = useRef<ReturnType<typeof setTimeout> | null>(null);
  const minuteurBoutons = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cadreOrdi = useRef<HTMLDivElement>(null);
  const dernier = cartes.length - 1;

  // Faux au rendu du serveur ; la feuille de style choisit déjà la bonne mise en page.
  const telephone = useSyncExternalStore(ecouterLargeur, () => window.matchMedia('(max-width: 767px)').matches, () => false);
  // Sur téléphone, la lecture part dès l'ouverture, sans « Voir mon année ».
  const phaseVue: Phase = telephone && phase === 'accueil' ? 'lecture' : phase;
  const arrete = pause || boutons;

  const aller = useCallback((i: number) => {
    const cible = Math.max(0, Math.min(dernier, i));
    setSens(cible >= index ? 1 : -1);
    setIndex(cible);
    // Avant « Voir mon année », on feuillette sans que le diaporama parte. Après la fin,
    // le téléphone reprend la lecture ; l'ordinateur revient au feuilletage à la main.
    setPhase((p) => (p === 'fin' ? (telephone ? 'lecture' : 'accueil') : p));
  }, [dernier, index, telephone]);

  /** Ordinateur : refermer le plein écran arrête le diaporama et rend le feuilletage à la
   *  main (« Voir mon année » revient sur la couverture). La fin garde « Revoir ». */
  const fermerPlein = useCallback(() => {
    setPleinOrdi(false);
    setPhase((p) => (p === 'lecture' ? 'accueil' : p));
  }, []);

  function quitterPleinEcran() {
    fermerPlein();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
  }

  function lancer() {
    setSens(1);
    setIndex(0);
    setPause(false);
    setBoutons(false);
    setPhase('lecture');
    if (!telephone) {
      setPleinOrdi(true);
      // Le vrai plein écran exige ce clic ; refusé ou absent, le calque fixe suffit.
      cadreOrdi.current?.requestFullscreen?.().catch(() => undefined);
    }
  }

  // Défilement automatique ; après la dernière carte, la fin et « Revoir ».
  useEffect(() => {
    if (phaseVue !== 'lecture' || arrete) return;
    const minuteur = setTimeout(() => {
      if (index >= dernier) {
        setPhase('fin');
        // Les boutons du toucher n'existent que sur téléphone : sur ordinateur, ils
        // laisseraient le diaporama arrêté après la fin.
        if (telephone) setBoutons(true);
        setPleinOrdi(false);
        if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
      } else {
        setSens(1);
        setIndex(index + 1);
      }
    }, DUREE_MS);
    return () => clearTimeout(minuteur);
  }, [phaseVue, arrete, index, dernier, telephone]);

  // Sortie du plein écran par le navigateur (Échap) : le calque se referme aussi.
  useEffect(() => {
    const changement = () => { if (!document.fullscreenElement) fermerPlein(); };
    document.addEventListener('fullscreenchange', changement);
    return () => document.removeEventListener('fullscreenchange', changement);
  }, [fermerPlein]);

  // Clavier sur ordinateur : flèches pendant la lecture, Échap quitte le calque.
  useEffect(() => {
    if (telephone) return;
    const touche = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') aller(index + 1);
      if (e.key === 'ArrowLeft') aller(index - 1);
      if (e.key === 'Escape') fermerPlein();
    };
    window.addEventListener('keydown', touche);
    return () => window.removeEventListener('keydown', touche);
  }, [telephone, phase, index, aller, fermerPlein]);

  // Plein écran (téléphone, ou calque sur ordinateur) : la page dessous ne défile plus.
  useEffect(() => {
    if (!telephone && !pleinOrdi) return;
    const avant = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = avant; };
  }, [telephone, pleinOrdi]);

  function montrerBoutons() {
    setBoutons(true);
    if (minuteurBoutons.current) clearTimeout(minuteurBoutons.current);
    minuteurBoutons.current = setTimeout(() => setBoutons(false), BOUTONS_MS);
  }

  function appuyer(e: PointerEventReact) {
    // Un toucher sur un lien de la carte (« Voir sur LoiClair » de la carte de fin) ne
    // compte pas comme geste : il ouvre le lien sans afficher les boutons ni poser la
    // pause. Sinon, sur iPhone, ce lien demandait deux touchers : le premier affichait
    // les boutons (constaté par Alex le 2026-12-07). `relacher` sort alors sans rien faire.
    if (e.target instanceof Element && e.target.closest('a')) {
      geste.current = null;
      return;
    }
    geste.current = { x: e.clientX, y: e.clientY, t: Date.now() };
    minuteurAppui.current = setTimeout(() => setPause(true), APPUI_LONG_MS);
  }

  function relacher(e: PointerEventReact) {
    if (minuteurAppui.current) clearTimeout(minuteurAppui.current);
    const debut = geste.current;
    geste.current = null;
    setPause(false);
    if (!debut) return;
    const dx = e.clientX - debut.x;
    const dy = e.clientY - debut.y;
    if (Math.abs(dx) > SEUIL_GLISSE_PX && Math.abs(dx) > Math.abs(dy)) {
      // Vers l'avant sur la carte de fin, il n'y a rien après : `aller` resterait sur la
      // dernière carte mais quitterait la fin, et « Revoir » disparaîtrait 7 s.
      if (phaseVue === 'fin' && dx < 0) return;
      setBoutons(false);
      aller(index + (dx < 0 ? 1 : -1));
    } else if (Date.now() - debut.t < APPUI_LONG_MS) {
      if (boutons && phaseVue !== 'fin') setBoutons(false);
      else montrerBoutons();
    }
  }

  function retour() {
    const depuisLeSite = document.referrer.startsWith(window.location.origin) && window.history.length > 1;
    if (depuisLeSite) router.back();
    else router.push(fiche);
  }

  const nom = (i: number) => `${nomFichier}-${String(i + 1).padStart(2, '0')}-${cartes[i].type}.png`;

  async function toutTelecharger() {
    setOccupe(true);
    setErreur(false);
    try {
      for (let i = 0; i < cartes.length; i++) {
        telechargerFichier(await fichierCarte(cartes[i].image, nom(i)));
        // Un temps entre deux fichiers : certains navigateurs n'en gardent qu'un sinon.
        await new Promise((r) => setTimeout(r, 300));
      }
    } catch {
      setErreur(true);
    } finally {
      setOccupe(false);
    }
  }

  const etiquette = libelles.carteNumero.replace('{i}', String(index + 1));

  const progres = (
    <div className={`bilan-progres${arrete ? ' pause' : ''}`} aria-hidden>
      {cartes.map((c, i) => (
        <span key={c.type} className={i < index || (phaseVue === 'fin' && i === index) ? 'fait' : i === index && phaseVue === 'lecture' ? 'encours' : ''}>
          <i key={`${i}-${index}-${phaseVue}`} />
        </span>
      ))}
    </div>
  );

  /** La carte en cours ; `key` la remonte à chaque pas, ce qui rejoue son entrée. */
  const carte = (
    <div key={`${index}-${phaseVue === 'accueil'}`} className={phaseVue === 'accueil' ? '' : sens === 1 ? 'bilan-entre-droite' : 'bilan-entre-gauche'}>
      {cartes[index].noeud}
    </div>
  );

  /** Les deux actions, dans la page sur ordinateur et dans les boutons du toucher sur
   *  téléphone : partager le lien, télécharger les cartes. */
  /** Téléphone : la feuille de partage du système avec le lien (le lien dans le texte,
   *  comme `ShareButton`, certaines applis ignorant `url`), à défaut le lien copié. */
  function partagerLien() {
    if (navigator.share) {
      navigator.share({ text: `${messagePartage}\n${shareUrl}` }).catch(() => undefined);
    } else {
      navigator.clipboard?.writeText(shareUrl).catch(() => undefined);
    }
  }

  /** Ordinateur : le bouton de partage du site, avec ses réseaux. */
  const actions = (
    <div className="bilan-actions">
      <ShareButton url={shareUrl} message={messagePartage} label={libelles.lienPartage} />
      <button type="button" className="bilan-bouton" onClick={toutTelecharger} disabled={occupe}>
        <Download size={16} aria-hidden />
        {libelles.toutTelecharger}
      </button>
    </div>
  );

  return (
    <div className="bilan-lecteur">
      <style>{`
        .bilan-lecteur { display: flex; flex-direction: column; align-items: center; gap: 16px; }
        .bilan-centre { position: relative; overflow: hidden; }
        .bilan-progres { position: absolute; top: 10px; left: 12px; right: 12px; display: flex; gap: 4px; z-index: 3; }
        .bilan-progres span { flex: 1; height: 3px; border-radius: 2px; background: rgba(255,255,255,0.35); overflow: hidden; }
        .bilan-progres i { display: block; height: 100%; width: 0; background: #fff; }
        .bilan-progres .fait i { width: 100%; }
        .bilan-progres .encours i { animation: bilan-remplir ${DUREE_MS}ms linear forwards; }
        .bilan-progres.pause .encours i { animation-play-state: paused; }
        @keyframes bilan-remplir { to { width: 100%; } }
        .bilan-entre-droite { animation: bilan-entree-d 450ms cubic-bezier(.2,.7,.2,1) both; }
        .bilan-entre-gauche { animation: bilan-entree-g 450ms cubic-bezier(.2,.7,.2,1) both; }
        @keyframes bilan-entree-d { from { opacity: 0; transform: translateX(12%) scale(.97); } to { opacity: 1; transform: none; } }
        @keyframes bilan-entree-g { from { opacity: 0; transform: translateX(-12%) scale(.97); } to { opacity: 1; transform: none; } }
        .bilan-geste { display: inline-flex; align-items: center; gap: 10px; font: inherit; font-size: 1.0625rem; font-weight: 700; border: 0; border-radius: 999px; padding: 14px 26px; cursor: pointer; background: #fff; color: #1C1917; box-shadow: 0 10px 30px rgba(0,0,0,0.25); }
        .bilan-voile { position: absolute; inset: 0; z-index: 4; display: flex; align-items: flex-end; justify-content: center; padding-bottom: 24%; pointer-events: none; }
        .bilan-voile > * { pointer-events: auto; }
        .bilan-actions { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 10px; }
        .bilan-bouton { display: inline-flex; align-items: center; gap: 8px; font: inherit; font-size: 0.875rem; font-weight: 600; border-radius: 999px; padding: 10px 18px; cursor: pointer; border: 1px solid var(--border); background: transparent; color: var(--foreground); }
        .bilan-bouton.primaire { background: #00babb; border-color: #00babb; color: #fff; }
        .bilan-bouton:disabled { opacity: 0.6; cursor: progress; }
        .bilan-aide { margin: 0; text-align: center; font-size: 0.8125rem; color: var(--muted-foreground); }

        /* Téléphone : la carte en plein écran dès le premier affichage. */
        .bilan-mobile { position: fixed; inset: 0; z-index: 1000; background: #000; display: flex; align-items: center; justify-content: center; touch-action: none; -webkit-user-select: none; user-select: none; }
        .bilan-mobile .bilan-centre { width: min(100vw, calc(100dvh * 9 / 16)); }
        .bilan-commandes { position: absolute; inset: 0; z-index: 5; display: flex; flex-direction: column; justify-content: space-between; padding: calc(10px + env(safe-area-inset-top)) 12px calc(12px + env(safe-area-inset-bottom)); background: linear-gradient(rgba(0,0,0,0.5), transparent 14%, transparent 82%, rgba(0,0,0,0.6)); opacity: 0; pointer-events: none; transition: opacity .2s; }
        /* Visible, le calque reste transparent aux touchers : seuls ses boutons les
           prennent. Il couvre toute la carte, et le bouton « Voir sur LoiClair » de la
           carte de fin, où le calque reste affiché, ne s'ouvrait pas. Les bandes .haut et
           .bas s'étirent sur toute la largeur : elles laissent passer le reste. */
        .bilan-commandes.visibles { opacity: 1; }
        .bilan-commandes.visibles button { pointer-events: auto; }
        .bilan-commandes .haut { display: flex; align-items: center; gap: 12px; }
        .bilan-commandes .haut .bilan-aide { flex: 1; text-align: left; font-size: 0.6875rem; line-height: 1.35; }
        .bilan-actions-mobile { display: flex; gap: 8px; }
        .bilan-mini { display: inline-flex; align-items: center; gap: 6px; font: inherit; font-size: 0.8125rem; font-weight: 600; white-space: nowrap; height: 38px; padding: 0 14px; border-radius: 999px; cursor: pointer; border: 1px solid rgba(255,255,255,0.45); background: rgba(0,0,0,0.35); color: #fff; }
        .bilan-mini.plein { background: #fff; border-color: #fff; color: #1C1917; }
        .bilan-mini:disabled { opacity: 0.6; }
        .bilan-commandes .bas { display: flex; flex-direction: column; align-items: center; gap: 8px; }
        .bilan-commandes .bilan-aide { color: rgba(255,255,255,0.75); max-width: 330px; font-size: 0.75rem; }
        .bilan-rond { display: inline-flex; align-items: center; gap: 6px; font: inherit; font-size: 0.875rem; font-weight: 600; height: 40px; padding: 0 14px 0 10px; border-radius: 999px; border: 0; background: rgba(0,0,0,0.45); color: #fff; cursor: pointer; }
        .bilan-page { display: none; }

        @media (min-width: 768px) {
          .bilan-mobile { display: none; }
          .bilan-page { display: flex; flex-direction: column; align-items: center; gap: 20px; width: 100%; overflow-x: clip; --l: 340px; --decal: 105px; }
          .bilan-scene { display: flex; align-items: center; justify-content: center; gap: 24px; width: 100%; }
          /* isolate : sans lui, les z-index des cartes (97 à 100) passent devant la recherche et la barre du haut (50). */
          .bilan-pile { position: relative; isolation: isolate; flex: 1; height: calc(var(--l) * 16 / 9 + var(--l) * 0.06); }
          .bilan-pile-carte { position: absolute; top: 0; left: 50%; width: var(--l); margin-left: calc(var(--l) / -2); border-radius: 16px; overflow: hidden; box-shadow: 0 14px 40px rgba(0,0,0,0.25); cursor: pointer; transform-origin: 50% 100%; filter: saturate(0.35); transition: transform .55s cubic-bezier(.2,.7,.2,1), opacity .55s, filter .55s; }
          .bilan-pile-carte.devant { cursor: default; filter: none; box-shadow: 0 0 0 1px rgba(0,0,0,0.04), 0 28px 70px rgba(0,0,0,0.38); }
          .bilan-pile-voile { position: absolute; inset: 0; background: var(--background); transition: opacity .55s; pointer-events: none; }
          .bilan-page.plein .bilan-pile-voile { background: #111; }
          /* Devant le paquet : sur une tablette, les cartes du fond recouvrent les flèches. */
          .bilan-fleche { position: relative; z-index: 1; display: inline-flex; align-items: center; justify-content: center; width: 44px; height: 44px; flex: none; border-radius: 50%; border: 1px solid var(--border); background: var(--background); color: var(--foreground); cursor: pointer; }
          .bilan-fleche:disabled { opacity: 0.35; cursor: default; }
          .bilan-fermer { display: none; }
          /* Plein écran : API Fullscreen sur ce cadre, ou calque fixe à défaut. */
          .bilan-page.plein { position: fixed; inset: 0; z-index: 1000; background: #111; justify-content: center; color: #fff; }
          /* Hauteur de carte = écran moins 170 px : la carte devant grossit de 4 % vers le haut
             (origine en bas), et le paquet descend ses cartes du fond ; à 96 px, le haut de la
             carte était coupé sur un écran de portable (constaté par Alex le 2026-12-02). */
          .bilan-page.plein { padding-top: 24px; box-sizing: border-box; --l: calc((100vh - 170px) * 9 / 16); --decal: min(calc(var(--l) * 0.26), calc((100vw - 220px - var(--l) * 0.75) / 6)); }
          .bilan-page.plein .bilan-fleche { background: rgba(255,255,255,0.08); border-color: rgba(255,255,255,0.2); color: #fff; }
          .bilan-page.plein .bilan-actions { display: none; }
          .bilan-page.plein .bilan-fermer { display: inline-flex; position: absolute; top: 18px; right: 18px; align-items: center; justify-content: center; width: 44px; height: 44px; border-radius: 50%; border: 0; background: rgba(255,255,255,0.1); color: #fff; cursor: pointer; }
        }
        @media (min-width: 768px) and (max-width: 1023px) { .bilan-page { --l: 300px; --decal: 78px; } }
        @media (prefers-reduced-motion: reduce) {
          .bilan-progres .encours i { animation: none; width: 100%; }
          .bilan-entre-droite, .bilan-entre-gauche { animation: none; }
          .bilan-pile-carte { transition: none; }
        }
      `}</style>

      {/* ── Téléphone ── */}
      <div
        className="bilan-mobile"
        role="dialog"
        aria-modal={telephone}
        aria-label={etiquette}
        onPointerDown={appuyer}
        onPointerUp={relacher}
        onPointerCancel={() => {
          // Le minuteur de l'appui long aussi : sinon il pose la pause après coup.
          if (minuteurAppui.current) clearTimeout(minuteurAppui.current);
          geste.current = null;
          setPause(false);
        }}
      >
        <div className="bilan-centre">
          {progres}
          {carte}
        </div>
        {/* Les boutons vivent dans les bandes noires au-dessus et au-dessous de la carte ;
            sur un écran sans bande, le dégradé les garde lisibles. Le calque, lui, couvre
            toute la carte : seuls ses boutons prennent les touchers. */}
        <div className={`bilan-commandes${boutons || phaseVue === 'fin' ? ' visibles' : ''}`} onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
            <div className="haut">
              <button type="button" className="bilan-rond" onClick={retour}>
                <ArrowLeft size={18} aria-hidden />
                {libelles.retour}
              </button>
              <p className="bilan-aide" role={erreur ? 'alert' : undefined}>{erreur ? libelles.erreurImage : libelles.aideMobile}</p>
            </div>
            <div className="bas">
              {phaseVue === 'fin' && (
                <button type="button" className="bilan-geste" onClick={lancer}>
                  <RotateCcw size={18} aria-hidden />
                  {libelles.revoir}
                </button>
              )}
              {/* Compacts et sur une ligne : ils tiennent dans la bande noire sous la carte. */}
              <div className="bilan-actions-mobile">
                <button type="button" className="bilan-mini plein" onClick={partagerLien}>
                  <Share size={16} aria-hidden />
                  {libelles.lienPartage}
                </button>
                <button type="button" className="bilan-mini" onClick={toutTelecharger} disabled={occupe}>
                  <Download size={16} aria-hidden />
                  {libelles.toutTelecharger}
                </button>
              </div>
            </div>
        </div>
      </div>

      {/* ── Ordinateur ── */}
      <div ref={cadreOrdi} className={`bilan-page${pleinOrdi ? ' plein' : ''}`}>
        <div className="bilan-scene">
          <button type="button" className="bilan-fleche" onClick={() => aller(index - 1)} disabled={index === 0} aria-label={libelles.precedente}>
            <ChevronLeft size={22} aria-hidden />
          </button>
          {/* Le paquet : toutes les cartes, la courante devant, les autres empilées de part
              et d'autre, plus petites, inclinées et estompées à mesure qu'elles s'éloignent.
              Changer de carte fait glisser tout le paquet (transition sur `transform`). */}
          <div className="bilan-pile">
            {cartes.map((c, i) => {
              const d = i - index;
              const ecart = Math.abs(d);
              // Au-delà de 3 cartes, invisible et ramenée au bord : elle ne pousse pas la page.
              const pos = Math.max(-3.5, Math.min(3.5, d));
              const devant = d === 0;
              return (
                <div
                  key={c.type}
                  className={`bilan-pile-carte${devant ? ' devant' : ''}`}
                  role={devant ? 'group' : undefined}
                  aria-label={devant ? etiquette : undefined}
                  aria-hidden={devant ? undefined : true}
                  onClick={devant ? undefined : () => aller(i)}
                  style={{
                    transform: `translateX(calc(${pos} * var(--decal))) translateY(calc(${Math.abs(pos)} * var(--l) * 0.025)) rotate(${pos * 2.5}deg) scale(${devant ? 1.04 : Math.max(0.6, 0.94 - Math.abs(pos) * 0.08)})`,
                    zIndex: 100 - ecart,
                    opacity: ecart > 3 ? 0 : 1,
                    pointerEvents: ecart > 3 ? 'none' : undefined,
                  }}
                >
                  {devant && progres}
                  {c.noeud}
                  {/* Les cartes du fond restent opaques (transparentes, elles se voyaient les
                      unes à travers les autres) et s'effacent sous un voile couleur de page. */}
                  {!devant && <div className="bilan-pile-voile" style={{ opacity: Math.min(0.8, 0.38 + ecart * 0.12) }} />}
                  {/* « Voir mon année » sur la couverture ; « Revoir » à la fin du diaporama. */}
                  {devant && ((phase === 'accueil' && index === 0) || phase === 'fin') && (
                    <div className="bilan-voile">
                      <button type="button" className="bilan-geste" onClick={lancer}>
                        {phase === 'accueil' ? <Play size={20} fill="currentColor" aria-hidden /> : <RotateCcw size={18} aria-hidden />}
                        {phase === 'accueil' ? libelles.lancer : libelles.revoir}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <button type="button" className="bilan-fleche" onClick={() => aller(index + 1)} disabled={index === dernier} aria-label={libelles.suivante}>
            <ChevronRight size={22} aria-hidden />
          </button>
        </div>
        <button type="button" className="bilan-fermer" onClick={quitterPleinEcran} aria-label={libelles.retour}>
          <X size={22} aria-hidden />
        </button>
        {actions}
      </div>
      {erreur && <p role="alert" className="bilan-aide">{libelles.erreurImage}</p>}
    </div>
  );
}

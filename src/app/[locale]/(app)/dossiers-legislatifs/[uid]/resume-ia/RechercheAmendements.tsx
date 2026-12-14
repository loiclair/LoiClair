'use client';

// Mini-recherche de la carte « Amendements adoptés par auteur » (`BlocAmendements`, dans
// `ModificationsSection.tsx`, seul appelant), montée quand le dossier a plus
// d'amendements adoptés que la carte n'en montre. Le lecteur cherche un sujet, un
// article ou un nom sans connaître l'auteur : « photovoltaïque », « 82 », « Bonneau ».
//
// Recherche 100 % locale : la requête ne part jamais au serveur, comme celle de la page
// Textes. À la première frappe, l'appelant charge la liste entière (la même que le
// panneau, `/api/dossiers/[uid]/amendements`) et ce composant le début de l'exposé de
// chaque amendement (`/api/dossiers/[uid]/amendements/textes`). Chaque mot de la requête
// (normalisé, mots vides retirés) doit commencer un mot du numéro, de l'article, du nom
// de l'auteur ou du début de l'exposé ; un mot qui porte un chiffre doit être un mot
// entier, sans quoi « 82 » trouverait aussi l'article 182 et « 1 » tout le budget.
//
// Requête non vide : les résultats remplacent la liste des auteurs (`children`). La carte
// en montre `DANS_LA_CARTE`, à peu près la hauteur de ses dix auteurs, pour garder sa
// hauteur bornée ; au-delà, « Voir les N » ouvre le panneau latéral de la carte
// (`Panneau`), qui reprend le champ et la même requête, et liste tous les résultats par
// lots de vingt (« Voir plus »). Champ et styles du détail des votes
// (`ScrutinVotesDetail.tsx`).

import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { FR_STOPWORDS, normalizeFr } from '@/lib/search/normalize';
import type { AmendementAdopte } from './ModificationsSection';
import { BoutonVoirTout, Panneau } from './SourcesSection';

/** Un amendement adopté, avec le nom de son auteur tel que la carte l'affiche. */
export type AmendementCherchable = { amendement: AmendementAdopte; auteur: string };

/** Résultats montrés dans la carte : une ligne de résultat en fait cinq de texte, et
 *  cinq résultats tiennent à peu près dans la hauteur des dix auteurs (retour d'Alex du
 *  2026-12-13 : vingt allongeaient la section sans fin). */
const DANS_LA_CARTE = 5;
/** Lignes du panneau, puis ajoutées par « Voir plus » : un mot court peut trouver des
 *  milliers d'amendements dans le budget. */
const LOT = 20;

const DEUX_LIGNES: CSSProperties = {
  display: '-webkit-box',
  WebkitLineClamp: 2,
  WebkitBoxOrient: 'vertical',
  overflow: 'hidden',
};

/** Les mots d'un texte, normalisés comme la requête : minuscules, sans accents. */
const mots = (s: string) => normalizeFr(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Les amendements dont chaque mot de `requete` commence un mot (ou, s'il porte un
 *  chiffre, est un mot entier). `cherchables` porte, par amendement, ses mots entourés
 *  d'espaces : un `includes` suffit alors pour le début de mot comme pour le mot entier. */
function chercher(cherchables: { el: AmendementCherchable; texte: string }[], requete: string): AmendementCherchable[] {
  const termes = mots(requete).filter((m) => !FR_STOPWORDS.has(m));
  if (termes.length === 0) return [];
  const motifs = termes.map((m) => (/\d/.test(m) ? ` ${m} ` : ` ${m}`));
  return cherchables.filter((c) => motifs.every((m) => c.texte.includes(m))).map((c) => c.el);
}

/** `tous` : la liste entière, `null` tant qu'elle n'est pas arrivée ; `etatListe` dit
 *  si elle charge ou a échoué. `onPremiereFrappe` est appelé quand la requête passe de
 *  vide à non vide : l'appelant y lance le chargement de la liste, qu'un échec relance
 *  ainsi à la prochaine requête tapée dans un champ vidé. `rendreLigne` : la ligne d'amendement de la carte, à
 *  laquelle s'ajoute `dessous` (auteur et début de l'exposé). */
export default function RechercheAmendements({ uid, tous, etatListe, onPremiereFrappe, rendreLigne, children }: {
  uid: string;
  tous: AmendementCherchable[] | null;
  etatListe: 'chargement' | 'echec' | null;
  onPremiereFrappe: () => void;
  rendreLigne: (a: AmendementAdopte, dessous: ReactNode) => ReactNode;
  children: ReactNode;
}) {
  const t = useTranslations('resumeIA');
  const [requete, setRequete] = useState('');
  const [nombre, setNombre] = useState(LOT);
  const [panneau, setPanneau] = useState(false);
  const [textes, setTextes] = useState<Record<string, string> | null>(null);
  const [echecTextes, setEchecTextes] = useState(false);
  const [enCours, setEnCours] = useState(false);

  const chargerTextes = () => {
    if (textes || enCours) return;
    setEnCours(true);
    setEchecTextes(false);
    fetch(`/api/dossiers/${encodeURIComponent(uid)}/amendements/textes`)
      .then((r) => (r.ok ? r.json() as Promise<{ textes: Record<string, string> }> : Promise.reject(new Error(String(r.status)))))
      .then((d) => setTextes(d.textes))
      .catch(() => setEchecTextes(true))
      .finally(() => setEnCours(false));
  };

  const cherchables = useMemo(() => (tous && textes ? tous.map((el) => ({
    el,
    texte: ` ${mots(`${el.amendement.numero} ${el.amendement.article ?? ''} ${el.auteur} ${textes[el.amendement.uid] ?? ''}`).join(' ')} `,
  })) : null), [tous, textes]);

  // Rangés par chambre puis par numéro, chiffres compris (« II-49 » avant « II-50 ») :
  // les amendements identiques, déposés à la suite, se suivent. L'uid départage.
  const resultats = useMemo(() => {
    if (!cherchables || !requete.trim()) return [];
    return chercher(cherchables, requete).sort((a, b) =>
      a.amendement.chambre.localeCompare(b.amendement.chambre)
      || a.amendement.numero.localeCompare(b.amendement.numero, 'fr', { numeric: true })
      || a.amendement.uid.localeCompare(b.amendement.uid));
  }, [cherchables, requete]);

  const actif = requete.trim() !== '';
  const echec = etatListe === 'echec' || echecTextes;
  const pret = !!cherchables;

  const surSaisie = (v: string) => {
    if (v.trim() && !requete.trim()) {
      onPremiereFrappe();
      chargerTextes();
    }
    setRequete(v);
    setNombre(LOT);
  };

  const champ = (
    <div className="relative" style={{ marginBottom: '8px' }}>
      <Search
        className="absolute text-muted-foreground pointer-events-none"
        style={{ width: '13px', height: '13px', left: '9px', top: '50%', transform: 'translateY(-50%)' }}
      />
      <input
        type="search"
        value={requete}
        onChange={(e) => surSaisie(e.target.value)}
        placeholder={t('rechercheAmendementsPlaceholder')}
        aria-label={t('rechercheAmendementsLabel')}
        className="w-full rounded-md border bg-transparent focus:outline-none focus:ring-1 focus:ring-primary"
        style={{ fontSize: '12px', padding: '6px 10px 6px 26px' }}
      />
    </div>
  );

  const statut = (texte: string, marge = '0') => (
    <p role="status" className="text-muted-foreground" style={{ fontSize: '0.75rem', lineHeight: 1.45, margin: marge }}>{texte}</p>
  );

  /** Les `combien` premiers résultats, sous leur nombre. */
  const liste = (combien: number) => (
    <>
      {statut(t('rechercheAmendementsNombre', { count: resultats.length }), '0 0 4px')}
      <ul>
        {resultats.slice(0, combien).map(({ amendement: a, auteur }) => rendreLigne(a, (
          <>
            <span className="block text-muted-foreground" style={{ fontSize: '0.75rem', lineHeight: 1.4 }}>{auteur}</span>
            {textes?.[a.uid] && (
              <span className="block text-muted-foreground" style={{ ...DEUX_LIGNES, fontSize: '0.75rem', lineHeight: 1.45, marginTop: '2px' }}>
                {textes[a.uid]}
              </span>
            )}
          </>
        )))}
      </ul>
    </>
  );

  // Ce qui se dit en une phrase à la place des résultats ; `null` quand il y en a.
  const etat = echec ? statut(t('amendementsEchec'))
    : !pret ? statut(t('rechercheAmendementsChargement'))
    : resultats.length === 0 ? statut(t('rechercheAmendementsAucun'))
    : null;

  return (
    <>
      {champ}
      {!actif ? children : etat ?? (
        <>
          {liste(DANS_LA_CARTE)}
          {resultats.length > DANS_LA_CARTE && (
            <BoutonVoirTout onClick={() => setPanneau(true)}>{t('sourcesVoirTout', { count: resultats.length })}</BoutonVoirTout>
          )}
        </>
      )}
      {/* Le champ du panneau partage la requête de la carte : la modifier là change
          aussi les résultats de la carte. Vidé, il laisse le panneau vide, et la carte
          retrouve ses auteurs. */}
      <Panneau titre={t('rechercheAmendementsLabel')} ouvert={panneau} onOpenChange={setPanneau}>
        {champ}
        {!actif ? null : etat ?? (
          <>
            {liste(nombre)}
            {resultats.length > nombre && (
              <button
                type="button"
                onClick={() => setNombre((n) => n + LOT)}
                className="text-xs font-medium text-primary hover:underline"
                style={{ marginTop: '4px', padding: '4px 0' }}
              >
                {t('rechercheAmendementsVoirPlus')}
              </button>
            )}
          </>
        )}
      </Panneau>
    </>
  );
}

// L'encart « Mon année N au Parlement » de la fiche élu (LOI-96) : un lien teal vers la
// page du bilan annuel, posé dans le pied du bandeau, au-dessus de la bande de contact.
// Textes déjà traduits par le serveur (`chargerEncartBilan`). Appelé par
// `EluProfileClient`, seulement quand l'élu en exercice a un bilan visible.

import { Link } from '@/i18n/navigation';
import type { EncartBilan } from '@/components/bilan/contexte';

// Vague dessinée pour un bandeau large (repère 1000 × 100), et non celle des cartes
// étirée : `slice` la recadre sans la déformer, à toutes les largeurs.
const VAGUE_D = 'M-20,118 C140,118 250,58 400,52 C540,46 600,84 720,84 C830,84 900,46 1020,30';

export default function EncartBilanAnnuel({ uid, encart }: { uid: string; encart: EncartBilan }) {
  return (
    <Link
      href={`/les-elus/${uid}/${encart.annee}`}
      prefetch={false}
      className="encart-bilan"
      style={{
        position: 'relative', overflow: 'hidden', display: 'flex', alignItems: 'center', flexWrap: 'wrap',
        gap: '12px 18px', padding: '14px 20px', borderRadius: '14px', backgroundColor: '#00babb',
        color: '#fff', textDecoration: 'none', marginBottom: '12px',
      }}
    >
      <style>{`
        .encart-bilan:hover .encart-bilan-cta { background: #F7F5F2; }
        .encart-bilan:focus-visible { outline: 2px solid var(--foreground); outline-offset: 2px; }
      `}</style>
      <svg viewBox="0 0 1000 100" preserveAspectRatio="xMidYMid slice" aria-hidden style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0.7, pointerEvents: 'none' }}>
        <path d={VAGUE_D} fill="none" stroke="#00787d" strokeWidth="12" strokeLinecap="round" />
      </svg>
      <span aria-hidden style={{ position: 'relative', fontSize: '40px', fontWeight: 700, letterSpacing: '-0.05em', lineHeight: 1 }}>{encart.annee}</span>
      <span style={{ position: 'relative', display: 'flex', flexDirection: 'column', flex: '1 1 200px', minWidth: 0, fontSize: '15px', lineHeight: 1.4 }}>
        <strong style={{ fontSize: '17px' }}>{encart.titre}</strong>
        <span>{encart.accroche}</span>
      </span>
      <span className="encart-bilan-cta" style={{ position: 'relative', backgroundColor: '#fff', color: '#1C1917', borderRadius: '999px', padding: '9px 16px', fontWeight: 600, fontSize: '14px', whiteSpace: 'nowrap' }}>
        {encart.cta} →
      </span>
    </Link>
  );
}

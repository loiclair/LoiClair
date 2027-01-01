// Page `/Facts/commissions` : présence et prises de parole des parlementaires en
// commission (Assemblée nationale et Sénat). Server Component statique avec toggle
// client par chambre (`CommissionsChambreToggle`). Données lues par
// `getCommissionsStats()` (`lib/facts-queries`), alignées sur `activite_elus_mv` ;
// textes dans `answerCommissions`.
export const revalidate = 172800; // Rafraîchie chaque nuit par /api/revalidate : les 48 h ne sont qu'un filet.
export const dynamic = 'force-static';

import { Link } from '@/i18n/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { getCommissionsStats, type CommissionActeur } from '@/lib/facts-queries';
import { boxStats } from '@/lib/stats';
import { Separator } from '@/components/ui/separator';
import { ExploreSection } from '@/components/ui/ExploreSection';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { GroupeBarChart } from '@/components/ui/GroupeBarChart';
import { BoxPlotChart } from '@/components/ui/BoxPlotChart';
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from '@/components/ui/accordion';
import { Target, Calculator, Filter, Scale, AlertTriangle } from 'lucide-react';
import { resolveGroupeColor } from '@/lib/groupe-colors';
import { CommissionsSearch, type CommissionsSearchEntry } from '@/components/ui/CommissionsSearch';
import { Surligne } from '@/components/ui/Surligne';
import { CommissionsChambreToggle } from './CommissionsChambreToggle';

import type { Metadata } from 'next';
import { buildAlternates, buildOpenGraph } from '@/lib/og-metadata';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'answerCommissions' });
  const title = `${t('pageTitle')} — LoiClair`;
  const description = t('pageDescription');
  return {
    title,
    description,
    alternates: buildAlternates(locale, '/Facts/commissions'),
    openGraph: buildOpenGraph(locale, '/Facts/commissions', title, description),
  };
}

const COLOR = '#4f46e5';

/**
 * Ancienneté minimale en jours actifs dans la fenêtre pour figurer dans les
 * classements individuels et recevoir un rang dans la recherche : même seuil que
 * le score d'activité (`/Activite`), pour qu'un élu arrivé récemment ne se retrouve
 * pas en bas de classement faute de temps de mandat.
 */
const MIN_JOURS_ACTIFS = 180;

/**
 * Graduation de l'affichage des réunions sans compte rendu écrit (AN) :
 * - à partir de 1 % : mention discrète en gris (transparence pour tous) ;
 * - à partir de 20 % : alerte ambre avec icône (cas significativement sous-évalués).
 */
const SEUIL_INFO_VIDEO = 1;
const SEUIL_ALERTE_VIDEO = 20;

type LeaderRow = {
  uid: string;
  nom: string;
  groupe: string | null;
  value: number;
  isGroupPresident?: boolean;
  pctSansCrEcrit?: number;
};

export default async function CommissionsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'answerCommissions' });

  const {
    deputes,
    senateurs,
    presencesAN,
    presencesSN,
    interventionsAN,
    interventionsSN,
    meanPresencesAN,
    meanPresencesSN,
    medianPresencesAN,
    medianPresencesSN,
    meanInterventionsAN,
    meanInterventionsSN,
    nbIntervNonApplicableSN,
    reunionsAN,
    reunionsSN,
    moyReunionsComperAN,
    moyReunionsComperSN,
    semainesActivesAN,
    semainesActivesSN,
    presParSemaineAN,
    presParSemaineSN,
    comperParSemaineAN,
    comperParSemaineSN,
    intervParSemaineAN,
    intervParSemaineSN,
    intervParReunionAN,
    medianIntervParReunionAN,
    intervParReunionSN,
    medianIntervParReunionSN,
    concentrationAN,
    concentrationSN,
    crAN,
    crSN,
    couvertureComperAN,
    organes,
  } = await getCommissionsStats();

  const pctSansCrDe = (a: CommissionActeur) =>
    a.pctSansCrEcrit !== null && a.pctSansCrEcrit >= SEUIL_INFO_VIDEO
      ? a.pctSansCrEcrit
      : undefined;

  // ── Moyennes par groupe politique ─────────────────────────────────────
  const buildGroupeMeans = (
    rows: CommissionActeur[],
    getValue: (a: CommissionActeur) => number | null,
  ) => {
    const byGroup = new Map<string, number[]>();
    for (const a of rows) {
      if (!a.groupe) continue;
      const v = getValue(a);
      if (v === null) continue;
      const list = byGroup.get(a.groupe) ?? [];
      list.push(v);
      byGroup.set(a.groupe, list);
    }
    return Array.from(byGroup.entries())
      .map(([uid, values]) => {
        const info = organes[uid];
        if (!info || values.length === 0) return null;
        const avg = Math.round(values.reduce((acc, n) => acc + n, 0) / values.length);
        return {
          uid,
          groupe: info.libelle,
          value: avg,
          fill: resolveGroupeColor(info.couleur, COLOR),
        };
      })
      .filter((x): x is { uid: string; groupe: string; value: number; fill: string } => x !== null)
      .sort((a, b) => b.value - a.value || a.uid.localeCompare(b.uid));
  };

  const groupePresencesAN = buildGroupeMeans(deputes, (a) => a.nb_commission_presences);
  const groupeInterventionsAN = buildGroupeMeans(deputes, (a) =>
    a.interv_non_applicable ? null : a.nb_interventions_commission,
  );
  const groupePresencesSN = buildGroupeMeans(senateurs, (a) => a.nb_commission_presences);
  const groupeInterventionsSN = buildGroupeMeans(senateurs, (a) =>
    a.interv_non_applicable ? null : a.nb_interventions_commission,
  );

  // ── Couverture écrite des commissions permanentes (AN) ────────────────
  const couvertureANChartData = couvertureComperAN.map((c) => ({
    groupe: c.libelle,
    value: c.pctEcrit,
    fill: COLOR,
  }));

  // ── Classements individuels (seuil MIN_JOURS_ACTIFS, hors présidents de chambre)
  const buildLeaderboard = (
    rows: CommissionActeur[],
    getValue: (a: CommissionActeur) => number | null,
    direction: 'top' | 'bot',
    withVideoWarning = false,
  ): LeaderRow[] => {
    const mapped = rows
      .filter((a) => !a.est_president_chambre && a.jours_actifs >= MIN_JOURS_ACTIFS)
      .map((a): LeaderRow | null => {
        const value = getValue(a);
        if (value === null) return null;
        return {
          uid: a.uid,
          nom: `${a.prenom ?? ''} ${a.nom ?? ''}`.trim(),
          groupe: a.groupe ? (organes[a.groupe]?.libelle ?? null) : null,
          value,
          isGroupPresident: a.est_president_groupe,
          pctSansCrEcrit: withVideoWarning ? pctSansCrDe(a) : undefined,
        };
      })
      .filter((r): r is LeaderRow => r !== null);

    return direction === 'top'
      ? mapped.sort((a, b) => b.value - a.value || a.uid.localeCompare(b.uid)).slice(0, 50)
      : mapped.sort((a, b) => a.value - b.value || a.uid.localeCompare(b.uid)).slice(0, 50);
  };

  const topPresencesAN = buildLeaderboard(deputes, (a) => a.nb_commission_presences, 'top');
  const botPresencesAN = buildLeaderboard(deputes, (a) => a.nb_commission_presences, 'bot');
  const topInterventionsAN = buildLeaderboard(
    deputes,
    (a) => (a.interv_non_applicable ? null : a.nb_interventions_commission),
    'top',
    true,
  );
  const botInterventionsAN = buildLeaderboard(
    deputes,
    (a) => (a.interv_non_applicable ? null : a.nb_interventions_commission),
    'bot',
    true,
  );
  const topPresencesSN = buildLeaderboard(senateurs, (a) => a.nb_commission_presences, 'top');
  const botPresencesSN = buildLeaderboard(senateurs, (a) => a.nb_commission_presences, 'bot');
  const topInterventionsSN = buildLeaderboard(
    senateurs,
    (a) => (a.interv_non_applicable ? null : a.nb_interventions_commission),
    'top',
  );
  const botInterventionsSN = buildLeaderboard(
    senateurs,
    (a) => (a.interv_non_applicable ? null : a.nb_interventions_commission),
    'bot',
  );

  // ── Recherche parlementaire (séparée par chambre) ─────────────────────
  const rankBy = (
    rows: CommissionActeur[],
    getValue: (a: CommissionActeur) => number | null,
  ) => {
    const eligible = rows
      .filter(
        (a) =>
          !a.est_president_chambre &&
          a.jours_actifs >= MIN_JOURS_ACTIFS &&
          getValue(a) !== null,
      )
      .sort((a, b) => (getValue(b) as number) - (getValue(a) as number) || a.uid.localeCompare(b.uid));
    const map = new Map<string, number>();
    eligible.forEach((a, i) => map.set(a.uid, i + 1));
    return { map, total: eligible.length };
  };

  const presANRanks = rankBy(deputes, (a) => a.nb_commission_presences);
  const intervANRanks = rankBy(deputes, (a) =>
    a.interv_non_applicable ? null : a.nb_interventions_commission,
  );
  const presSNRanks = rankBy(senateurs, (a) => a.nb_commission_presences);
  const intervSNRanks = rankBy(senateurs, (a) =>
    a.interv_non_applicable ? null : a.nb_interventions_commission,
  );

  const searchEntriesAN: CommissionsSearchEntry[] = deputes.map((a) => ({
    uid: a.uid,
    nom: `${a.prenom ?? ''} ${a.nom ?? ''}`.trim(),
    groupe: a.groupe ? (organes[a.groupe]?.libelle ?? null) : null,
    type: 'depute',
    isGroupPresident: a.est_president_groupe,
    presences:
      typeof a.nb_commission_presences === 'number'
        ? {
            value: a.nb_commission_presences,
            rank: presANRanks.map.get(a.uid),
            total: presANRanks.map.has(a.uid) ? presANRanks.total : undefined,
          }
        : undefined,
    interventions: a.interv_non_applicable
      ? { nonApplicable: true }
      : {
          nonApplicable: false,
          value: a.nb_interventions_commission,
          rank: intervANRanks.map.get(a.uid),
          total: intervANRanks.map.has(a.uid) ? intervANRanks.total : undefined,
          pctSansCrEcrit: pctSansCrDe(a),
        },
  }));

  const searchEntriesSN: CommissionsSearchEntry[] = senateurs.map((a) => ({
    uid: a.uid,
    nom: `${a.prenom ?? ''} ${a.nom ?? ''}`.trim(),
    groupe: a.groupe ? (organes[a.groupe]?.libelle ?? null) : null,
    type: 'senateur',
    isGroupPresident: a.est_president_groupe,
    presences:
      typeof a.nb_commission_presences === 'number'
        ? {
            value: a.nb_commission_presences,
            rank: presSNRanks.map.get(a.uid),
            total: presSNRanks.map.has(a.uid) ? presSNRanks.total : undefined,
          }
        : undefined,
    interventions: a.interv_non_applicable
      ? { nonApplicable: true }
      : {
          nonApplicable: false,
          value: a.nb_interventions_commission,
          rank: intervSNRanks.map.get(a.uid),
          total: intervSNRanks.map.has(a.uid) ? intervSNRanks.total : undefined,
        },
  }));

  const searchLabels = {
    noResult: t('searchNoResult'),
    rankLabel: t('searchRankLabel'),
    outOfLabel: t('searchOutOf'),
    deputeLabel: t('searchDepute'),
    senateurLabel: t('searchSenateur'),
    groupPresidentLabel: t('groupPresidentLabel'),
    presencesLabel: t('searchPresences'),
    interventionsLabel: t('searchInterventions'),
    nonApplicableLabel: t('searchNonApplicable'),
    videoWarningShort: t.raw('videoWarningShort') as string,
    noPresenceDataLabel: t('searchNoPresenceData'),
  };

  const renderLeaderItem = (p: LeaderRow, i: number, prefix: string, unit: string) => (
    <li key={`${prefix}-${p.uid}`} className="flex gap-3 items-start">
      <span className="text-xs font-medium text-muted-foreground mt-0.5 w-5 shrink-0 text-right tabular-nums">
        {i + 1}
      </span>
      <div className="flex-1 min-w-0">
        <Link
          href={`/les-elus/${p.uid}`}
          prefetch={false}
          className="text-sm leading-tight font-medium hover:underline hover:text-primary transition-colors"
        >
          {p.nom}
        </Link>
        {(p.groupe || p.isGroupPresident) && (
          <p className="text-xs text-muted-foreground mt-0.5">
            {p.groupe}
            {p.groupe && p.isGroupPresident ? ' · ' : ''}
            {p.isGroupPresident ? (
              <span className="font-medium text-foreground/80">{t('groupPresidentLabel')}</span>
            ) : null}
          </p>
        )}
        {p.pctSansCrEcrit !== undefined && (
          <p
            className={
              p.pctSansCrEcrit >= SEUIL_ALERTE_VIDEO
                ? 'inline-flex items-center gap-1 text-xs mt-0.5 font-medium'
                : 'text-xs mt-0.5 text-muted-foreground'
            }
            style={p.pctSansCrEcrit >= SEUIL_ALERTE_VIDEO ? { color: 'var(--alerte)' } : undefined}
          >
            {p.pctSansCrEcrit >= SEUIL_ALERTE_VIDEO && (
              <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
            )}
            <span>{t('videoWarningInline', { pct: p.pctSansCrEcrit })}</span>
          </p>
        )}
      </div>
      <div className="flex flex-col items-end shrink-0 mt-0.5">
        <span className="inline-flex items-center gap-1 text-xs tabular-nums font-semibold" style={{ color: COLOR }}>
          {p.pctSansCrEcrit !== undefined && p.pctSansCrEcrit >= SEUIL_ALERTE_VIDEO && (
            <AlertTriangle
              className="h-3.5 w-3.5 shrink-0"
              style={{ color: 'var(--alerte)' }}
              aria-hidden="true"
            />
          )}
          {p.value.toLocaleString(locale)}
        </span>
        <span className="text-xs text-muted-foreground leading-tight">{unit}</span>
      </div>
    </li>
  );

  // ── Volets « À comprendre » (rôle d'une commission en premier, ouvert par défaut)
  const conceptItems = [
    {
      value: 'role-commission',
      title: t('concept0Title'),
      desc: t('concept0Desc'),
    },
    {
      value: 'perimetre',
      title: t('concept1Title'),
      desc: t('concept1Desc', {
        reunionsAN: reunionsAN.toLocaleString(locale),
        reunionsSN: reunionsSN.toLocaleString(locale),
      }),
    },
    {
      value: 'video-an',
      title: t('concept3Title'),
      desc: t('concept3Desc', {
        pctVideoAN: crAN.pctVideo.toLocaleString(locale),
        crAN: crAN.total.toLocaleString(locale),
        crSN: crSN.total.toLocaleString(locale),
        pctVideoSN: crSN.pctVideo.toLocaleString(locale),
      }),
    },
    {
      value: 'definition-intervention',
      title: t('concept4Title'),
      desc: t('concept4Desc', {
        nbPresidentsSN: nbIntervNonApplicableSN.toLocaleString(locale),
      }),
    },
    {
      value: 'lien-score',
      title: t('concept5Title'),
      desc: t('concept5Desc'),
      hasActiviteLink: true,
    },
  ];

  const boxPresAN = presencesAN.length > 0 ? boxStats(presencesAN) : null;
  const boxPresSN = presencesSN.length > 0 ? boxStats(presencesSN) : null;
  const boxIntervSN = interventionsSN.length > 0 ? boxStats(interventionsSN) : null;

  // ── Panneau Assemblée nationale ───────────────────────────────────────
  const assembleePanel = (
    <div className="space-y-6">
      {/* Héros AN — 3 repères d'ordre de grandeur (hors trêves) */}
      <Card>
        <CardHeader>
          <CardTitle>{t('heroANTitle')}</CardTitle>
          <CardDescription>
            {t('heroANDesc', { semaines: semainesActivesAN.toLocaleString(locale) })}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              {
                label: t('heroPresSemLabel'),
                value: presParSemaineAN.toLocaleString(locale),
                unit: t('unitParSemaine'),
                sub: t('heroPresTotalSub', {
                  mean: meanPresencesAN.toLocaleString(locale),
                  median: medianPresencesAN.toLocaleString(locale),
                }),
              },
              {
                label: t('heroIntervParReunionANLabel'),
                value: intervParReunionAN.toLocaleString(locale),
                unit: t('unitParReunion'),
                sub: t('heroIntervParReunionANSub', {
                  median: medianIntervParReunionAN.toLocaleString(locale),
                  sem: intervParSemaineAN.toLocaleString(locale),
                  pctVideo: crAN.pctVideo.toLocaleString(locale),
                }),
              },
              {
                label: t('heroComperRythmeLabel'),
                value: comperParSemaineAN.toLocaleString(locale),
                unit: t('unitParSemaine'),
                sub: t('heroComperVolumeSub', {
                  total: moyReunionsComperAN.toLocaleString(locale),
                }),
              },
            ].map((row) => (
              <div
                key={row.label}
                className="flex flex-col items-start md:items-center text-left md:text-center"
              >
                <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground mb-2">
                  {row.label}
                </span>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-5xl font-bold tabular-nums" style={{ color: COLOR }}>
                    {row.value}
                  </span>
                  {row.unit && <span className="text-sm text-muted-foreground">{row.unit}</span>}
                </div>
                <p className="text-xs text-muted-foreground mt-1">{row.sub}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Mise en garde AN */}
      <div style={{ borderLeft: `2px solid ${COLOR}`, paddingLeft: '1rem' }}>
        <p className="leading-relaxed text-foreground/80" style={{ fontSize: '0.9375rem' }}>
          <span className="font-semibold text-foreground">{t('caveatANTitle')}</span>{' '}
          {t('caveatANBody', {
            pctVideoAN: crAN.pctVideo.toLocaleString(locale),
            intervAN: meanInterventionsAN.toLocaleString(locale),
          })}
        </p>
        <a
          href="#methodologie"
          className="inline-block mt-2 text-sm font-medium hover:underline"
          style={{ color: COLOR }}
        >
          {t('caveatLink')}
        </a>
      </div>

      {/* Distribution présences + interventions brutes AN */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {boxPresAN && (
          <BoxPlotChart
            data={[
              {
                label: t('boxANLabel'),
                countLabel: t('boxANCountLabel'),
                ...boxPresAN,
                mean: meanPresencesAN,
              },
            ]}
            title={t('boxPresencesTitle')}
            description={t('boxPresencesANDesc', {
              q1: Math.round(boxPresAN.q1).toLocaleString(locale),
              q3: Math.round(boxPresAN.q3).toLocaleString(locale),
            })}
            unit={` ${t('unitReunions')}`}
            locale={locale}
            color={COLOR}
            countLabel={t('boxCountLabel')}
          />
        )}
        {interventionsAN.length > 0 && (
          <BoxPlotChart
            data={[
              {
                label: t('boxANBrutLabel'),
                countLabel: t('boxANCountLabel'),
                ...boxStats(interventionsAN),
                mean: meanInterventionsAN,
              },
            ]}
            title={t('boxInterventionsTitle')}
            description={t('boxInterventionsANDesc')}
            unit={` ${t('unitInterventions')}`}
            locale={locale}
            color={COLOR}
            countLabel={t('boxCountLabel')}
          />
        )}
      </div>

      {/* Concentration de la parole (AN) */}
      <Card>
        <CardHeader>
          <CardTitle>{t('concentrationTitle')}</CardTitle>
          <CardDescription>{t('concentrationANDesc')}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="rounded-lg border bg-muted/30 p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground mb-1">
                {t('concentrationTop10Label')}
              </p>
              <p className="text-4xl font-bold tabular-nums" style={{ color: COLOR }}>
                {concentrationAN.top10Pct.toLocaleString(locale)} %
              </p>
              <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">
                {t('concentrationTop10ANSub', {
                  count: concentrationAN.top10Count.toLocaleString(locale),
                })}
              </p>
            </div>
            <div className="rounded-lg border bg-muted/30 p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground mb-1">
                {t('concentrationSilentLabel')}
              </p>
              <p className="text-4xl font-bold tabular-nums" style={{ color: COLOR }}>
                {concentrationAN.silentPct.toLocaleString(locale)} %
              </p>
              <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">
                {t('concentrationSilentANSub', {
                  silent: concentrationAN.silentCount.toLocaleString(locale),
                  total: concentrationAN.pres100Count.toLocaleString(locale),
                })}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Présences et interventions moyennes par groupe (AN) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {groupePresencesAN.length > 0 && (
          <GroupeBarChart
            data={groupePresencesAN}
            title={t('groupePresANTitle')}
            description={t('groupePresANDesc')}
            color={COLOR}
            valueLabel={t('valueLabelPresences')}
            note={t('groupePresANNote')}
            labelWidth={280}
            labelMaxChars={38}
          />
        )}
        {groupeInterventionsAN.length > 0 && (
          <GroupeBarChart
            data={groupeInterventionsAN}
            title={t('groupeIntervANTitle')}
            description={t('groupeIntervANDesc', {
              pctVideoAN: crAN.pctVideo.toLocaleString(locale),
            })}
            color={COLOR}
            valueLabel={t('valueLabelInterventions')}
            note={t('groupeIntervANNote', {
              pctVideoAN: crAN.pctVideo.toLocaleString(locale),
            })}
            labelWidth={280}
            labelMaxChars={38}
          />
        )}
      </div>

      {/* Couverture écrite par commission permanente (AN) */}
      {couvertureANChartData.length > 0 && (
        <GroupeBarChart
          data={couvertureANChartData}
          title={t('couvertureANTitle')}
          description={t('couvertureANDesc')}
          color={COLOR}
          valueLabel={t('valueLabelCouverture')}
          note={t('couvertureANNote')}
          labelWidth={280}
          labelMaxChars={38}
          xDomain={[0, 100]}
        />
      )}

      {/* Recherche d'un député */}
      <Card>
        <CardHeader>
          <CardTitle>{t('searchANTitle')}</CardTitle>
          <CardDescription>{t('searchANDesc', { minDays: MIN_JOURS_ACTIFS })}</CardDescription>
        </CardHeader>
        <CardContent>
          <CommissionsSearch
            entries={searchEntriesAN}
            color={COLOR}
            labels={{
              ...searchLabels,
              placeholder: t('searchANPlaceholder'),
            }}
          />
        </CardContent>
      </Card>

      {/* Classements AN — présences et interventions côte à côte (symétrique au Sénat) */}
      {(topPresencesAN.length > 0 || topInterventionsAN.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {topPresencesAN.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>{t('leaderPresANTitle')}</CardTitle>
                <CardDescription>{t('leaderPresANDesc')}</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-6">
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-3">
                      {t('leaderTopLabel')}
                    </h4>
                    <ol className="space-y-3 pr-1" style={{ maxHeight: '460px', overflowY: 'auto' }}>
                      {topPresencesAN.map((p, i) =>
                        renderLeaderItem(p, i, 'pan-top', t('unitReunions')),
                      )}
                    </ol>
                  </div>
                  {botPresencesAN.length > 0 && (
                    <div className="pt-6 border-t border-border">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-3">
                        {t('leaderBotLabel')}
                      </h4>
                      <ol className="space-y-3 pr-1" style={{ maxHeight: '460px', overflowY: 'auto' }}>
                        {botPresencesAN.map((p, i) =>
                          renderLeaderItem(p, i, 'pan-bot', t('unitReunions')),
                        )}
                      </ol>
                    </div>
                  )}
                </div>
              </CardContent>
              <div className="border-t px-6 py-4">
                <p className="text-sm text-foreground/70 leading-relaxed">
                  {t('leaderPresNote', { minDays: MIN_JOURS_ACTIFS })}
                </p>
              </div>
            </Card>
          )}

          {topInterventionsAN.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>{t('leaderIntervANTitle')}</CardTitle>
                <CardDescription>
                  {t('leaderIntervANDesc', { pctVideoAN: crAN.pctVideo.toLocaleString(locale) })}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-6">
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-3">
                      {t('leaderTopLabel')}
                    </h4>
                    <ol className="space-y-3 pr-1" style={{ maxHeight: '460px', overflowY: 'auto' }}>
                      {topInterventionsAN.map((p, i) =>
                        renderLeaderItem(p, i, 'ian-top', t('unitInterventions')),
                      )}
                    </ol>
                  </div>
                  {botInterventionsAN.length > 0 && (
                    <div className="pt-6 border-t border-border">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-3">
                        {t('leaderBotLabel')}
                      </h4>
                      <ol className="space-y-3 pr-1" style={{ maxHeight: '460px', overflowY: 'auto' }}>
                        {botInterventionsAN.map((p, i) =>
                          renderLeaderItem(p, i, 'ian-bot', t('unitInterventions')),
                        )}
                      </ol>
                    </div>
                  )}
                </div>
              </CardContent>
              <div className="border-t px-6 py-4">
                <p className="text-sm text-foreground/70 leading-relaxed">
                  {t('leaderIntervANNote', { minDays: MIN_JOURS_ACTIFS })}
                </p>
              </div>
            </Card>
          )}
        </div>
      )}
    </div>
  );

  // ── Panneau Sénat ─────────────────────────────────────────────────────
  const senatPanel = (
    <div className="space-y-6">
      {/* Héros Sénat — 3 repères d'ordre de grandeur (hors trêves) */}
      <Card>
        <CardHeader>
          <CardTitle>{t('heroSNTitle')}</CardTitle>
          <CardDescription>
            {t('heroSNDesc', { semaines: semainesActivesSN.toLocaleString(locale) })}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              {
                label: t('heroPresSemLabel'),
                value: presParSemaineSN.toLocaleString(locale),
                unit: t('unitParSemaine'),
                sub: t('heroPresTotalSub', {
                  mean: meanPresencesSN.toLocaleString(locale),
                  median: medianPresencesSN.toLocaleString(locale),
                }),
              },
              {
                label: t('heroIntervParReunionLabel'),
                value: intervParReunionSN.toLocaleString(locale),
                unit: t('unitParReunion'),
                sub: t('heroIntervParReunionSub', {
                  median: medianIntervParReunionSN.toLocaleString(locale),
                  sem: intervParSemaineSN.toLocaleString(locale),
                }),
              },
              {
                label: t('heroComperRythmeLabel'),
                value: comperParSemaineSN.toLocaleString(locale),
                unit: t('unitParSemaine'),
                sub: t('heroComperVolumeSub', {
                  total: moyReunionsComperSN.toLocaleString(locale),
                }),
              },
            ].map((row) => (
              <div
                key={row.label}
                className="flex flex-col items-start md:items-center text-left md:text-center"
              >
                <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground mb-2">
                  {row.label}
                </span>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-5xl font-bold tabular-nums" style={{ color: COLOR }}>
                    {row.value}
                  </span>
                  {row.unit && <span className="text-sm text-muted-foreground">{row.unit}</span>}
                </div>
                <p className="text-xs text-muted-foreground mt-1">{row.sub}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Mise en garde Sénat */}
      <div style={{ borderLeft: `2px solid ${COLOR}`, paddingLeft: '1rem' }}>
        <p className="leading-relaxed text-foreground/80" style={{ fontSize: '0.9375rem' }}>
          <span className="font-semibold text-foreground">{t('caveatSNTitle')}</span>{' '}
          {t('caveatSNBody', {
            nbPresidentsSN: nbIntervNonApplicableSN.toLocaleString(locale),
          })}
        </p>
        <a
          href="#methodologie"
          className="inline-block mt-2 text-sm font-medium hover:underline"
          style={{ color: COLOR }}
        >
          {t('caveatLink')}
        </a>
      </div>

      {/* Distributions présences + interventions Sénat */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {boxPresSN && (
          <BoxPlotChart
            data={[
              {
                label: t('boxSNLabel'),
                countLabel: t('boxSNCountLabel'),
                ...boxPresSN,
                mean: meanPresencesSN,
              },
            ]}
            title={t('boxPresencesTitle')}
            description={t('boxPresencesSNDesc', {
              q1: Math.round(boxPresSN.q1).toLocaleString(locale),
              q3: Math.round(boxPresSN.q3).toLocaleString(locale),
            })}
            unit={` ${t('unitReunions')}`}
            locale={locale}
            color={COLOR}
            countLabel={t('boxCountLabel')}
          />
        )}
        {boxIntervSN && (
          <BoxPlotChart
            data={[
              {
                label: t('boxSNLabel'),
                countLabel: t('boxSNCountLabel'),
                ...boxIntervSN,
                mean: meanInterventionsSN,
              },
            ]}
            title={t('boxInterventionsTitle')}
            description={t('boxInterventionsSNDesc', {
              q1: Math.round(boxIntervSN.q1).toLocaleString(locale),
              q3: Math.round(boxIntervSN.q3).toLocaleString(locale),
            })}
            unit={` ${t('unitInterventions')}`}
            locale={locale}
            color={COLOR}
            countLabel={t('boxCountLabel')}
          />
        )}
      </div>

      {/* Concentration de la parole (Sénat) */}
      <Card>
        <CardHeader>
          <CardTitle>{t('concentrationTitle')}</CardTitle>
          <CardDescription>{t('concentrationSNDesc')}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="rounded-lg border bg-muted/30 p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground mb-1">
                {t('concentrationTop10Label')}
              </p>
              <p className="text-4xl font-bold tabular-nums" style={{ color: COLOR }}>
                {concentrationSN.top10Pct.toLocaleString(locale)} %
              </p>
              <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">
                {t('concentrationTop10SNSub', {
                  count: concentrationSN.top10Count.toLocaleString(locale),
                })}
              </p>
            </div>
            <div className="rounded-lg border bg-muted/30 p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground mb-1">
                {t('concentrationSilentLabel')}
              </p>
              <p className="text-4xl font-bold tabular-nums" style={{ color: COLOR }}>
                {concentrationSN.silentPct.toLocaleString(locale)} %
              </p>
              <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">
                {t('concentrationSilentSNSub', {
                  silent: concentrationSN.silentCount.toLocaleString(locale),
                  total: concentrationSN.pres100Count.toLocaleString(locale),
                })}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Moyennes par groupe Sénat (présences + interventions côte à côte) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {groupePresencesSN.length > 0 && (
          <GroupeBarChart
            data={groupePresencesSN}
            title={t('groupePresSNTitle')}
            description={t('groupePresSNDesc')}
            color={COLOR}
            valueLabel={t('valueLabelPresences')}
            note={t('groupePresSNNote')}
            labelWidth={280}
            labelMaxChars={38}
          />
        )}
        {groupeInterventionsSN.length > 0 && (
          <GroupeBarChart
            data={groupeInterventionsSN}
            title={t('groupeIntervSNTitle')}
            description={t('groupeIntervSNDesc')}
            color={COLOR}
            valueLabel={t('valueLabelInterventions')}
            note={t('groupeIntervSNNote')}
            labelWidth={280}
            labelMaxChars={38}
          />
        )}
      </div>

      {/* Recherche d'un sénateur */}
      <Card>
        <CardHeader>
          <CardTitle>{t('searchSNTitle')}</CardTitle>
          <CardDescription>{t('searchSNDesc', { minDays: MIN_JOURS_ACTIFS })}</CardDescription>
        </CardHeader>
        <CardContent>
          <CommissionsSearch
            entries={searchEntriesSN}
            color={COLOR}
            labels={{
              ...searchLabels,
              placeholder: t('searchSNPlaceholder'),
            }}
          />
        </CardContent>
      </Card>

      {/* Classements Sénat — présences et interventions côte à côte */}
      {(topPresencesSN.length > 0 || topInterventionsSN.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {topPresencesSN.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>{t('leaderPresSNTitle')}</CardTitle>
                <CardDescription>{t('leaderPresSNDesc')}</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-6">
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-3">
                      {t('leaderTopLabel')}
                    </h4>
                    <ol className="space-y-3 pr-1" style={{ maxHeight: '460px', overflowY: 'auto' }}>
                      {topPresencesSN.map((p, i) =>
                        renderLeaderItem(p, i, 'psn-top', t('unitReunions')),
                      )}
                    </ol>
                  </div>
                  {botPresencesSN.length > 0 && (
                    <div className="pt-6 border-t border-border">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-3">
                        {t('leaderBotLabel')}
                      </h4>
                      <ol className="space-y-3 pr-1" style={{ maxHeight: '460px', overflowY: 'auto' }}>
                        {botPresencesSN.map((p, i) =>
                          renderLeaderItem(p, i, 'psn-bot', t('unitReunions')),
                        )}
                      </ol>
                    </div>
                  )}
                </div>
              </CardContent>
              <div className="border-t px-6 py-4">
                <p className="text-sm text-foreground/70 leading-relaxed">
                  {t('leaderPresNote', { minDays: MIN_JOURS_ACTIFS })}
                </p>
              </div>
            </Card>
          )}

          {topInterventionsSN.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>{t('leaderIntervSNTitle')}</CardTitle>
                <CardDescription>{t('leaderIntervSNDesc')}</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-6">
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-3">
                      {t('leaderTopLabel')}
                    </h4>
                    <ol className="space-y-3 pr-1" style={{ maxHeight: '460px', overflowY: 'auto' }}>
                      {topInterventionsSN.map((p, i) =>
                        renderLeaderItem(p, i, 'isn-top', t('unitInterventions')),
                      )}
                    </ol>
                  </div>
                  {botInterventionsSN.length > 0 && (
                    <div className="pt-6 border-t border-border">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-3">
                        {t('leaderBotLabel')}
                      </h4>
                      <ol className="space-y-3 pr-1" style={{ maxHeight: '460px', overflowY: 'auto' }}>
                        {botInterventionsSN.map((p, i) =>
                          renderLeaderItem(p, i, 'isn-bot', t('unitInterventions')),
                        )}
                      </ol>
                    </div>
                  )}
                </div>
              </CardContent>
              <div className="border-t px-6 py-4">
                <p className="text-sm text-foreground/70 leading-relaxed">
                  {t('leaderIntervSNNote', { minDays: MIN_JOURS_ACTIFS })}
                </p>
              </div>
            </Card>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="py-12">
      {/* ① LA RÉPONSE */}
      <h2
        className="text-xs font-bold uppercase tracking-widest mb-3"
        style={{ color: COLOR }}
      >
        {t('sectionAnswer')}
      </h2>
      <p className="text-lg md:text-xl font-semibold leading-relaxed mb-10">
        {t.rich('shortAnswer', {
          presSemAN: presParSemaineAN.toLocaleString(locale),
          comperSemAN: comperParSemaineAN.toLocaleString(locale),
          presSemSN: presParSemaineSN.toLocaleString(locale),
          comperSemSN: comperParSemaineSN.toLocaleString(locale),
          intervParReunionSN: intervParReunionSN.toLocaleString(locale),
          medianIntervParReunionSN: medianIntervParReunionSN.toLocaleString(locale),
          hl: (chunks) => <Surligne couleur={COLOR}>{chunks}</Surligne>,
        })}
      </p>

      {/* À COMPRENDRE — « Qu'est-ce qu'une commission ? » en premier et ouvert par défaut */}
      <h2
        className="text-xs font-bold uppercase tracking-widest mb-5"
        style={{ color: COLOR }}
      >
        {t('conceptsTitle')}
      </h2>
      <Accordion type="multiple" defaultValue={['role-commission']} className="mb-12">
        {conceptItems.map((item) => (
          <AccordionItem key={item.value} value={item.value}>
            <AccordionTrigger className="hover:no-underline">{item.title}</AccordionTrigger>
            <AccordionContent>
              {item.desc.split('\n\n').map((paragraphe, i) => (
                <p
                  key={i}
                  className="text-foreground/80 leading-relaxed"
                  style={i > 0 ? { marginTop: '0.75rem' } : undefined}
                >
                  {paragraphe}
                </p>
              ))}
              {item.hasActiviteLink && (
                <p className="mt-3 text-sm">
                  <Link
                    href="/Activite#methodologie"
                    className="font-medium underline underline-offset-2 hover:no-underline"
                    style={{ color: COLOR }}
                  >
                    {t('concept5Link')}
                  </Link>
                </p>
              )}
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>

      {/* ② EN CHIFFRES — Toggle Assemblée nationale / Sénat */}
      <h2
        className="text-xs font-bold uppercase tracking-widest mb-5"
        style={{ color: COLOR }}
      >
        {t('sectionInNumbers')}
      </h2>
      <div className="mb-16">
        <CommissionsChambreToggle
          color={COLOR}
          labelAN={t('toggleAN')}
          labelSN={t('toggleSN')}
          ariaLabel={t('toggleAriaLabel')}
          assemblee={assembleePanel}
          senat={senatPanel}
        />
      </div>

      {/* ③ MÉTHODOLOGIE */}
      <Separator className="mb-8" />
      <h2
        id="methodologie"
        className="text-xs font-bold uppercase tracking-widest mb-5 scroll-mt-24"
        style={{ color: COLOR }}
      >
        {t('methodologyTitle')}
      </h2>
      <div className="text-sm leading-relaxed text-foreground/80 space-y-4 mb-16">
        <p className="flex gap-3">
          <Target className="h-4 w-4 text-muted-foreground shrink-0 mt-1" />
          <span>{t('methodologyPerimetre')}</span>
        </p>
        <p className="flex gap-3">
          <Calculator className="h-4 w-4 text-muted-foreground shrink-0 mt-1" />
          <span>{t('methodologyFormule')}</span>
        </p>
        <p className="flex gap-3">
          <Filter className="h-4 w-4 text-muted-foreground shrink-0 mt-1" />
          <span>{t('methodologyExclusions', { minDays: MIN_JOURS_ACTIFS })}</span>
        </p>
        <p className="flex gap-3">
          <Scale className="h-4 w-4 text-muted-foreground shrink-0 mt-1" />
          <span>{t('methodologyVideo')}</span>
        </p>
      </div>

      {/* ④ EXPLORER */}
      <ExploreSection color={COLOR} currentHref="/Facts/commissions" locale={locale} />
    </div>
  );
}

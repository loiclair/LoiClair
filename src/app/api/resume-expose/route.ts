// API : résumé IA de l'exposé des motifs d'un dossier, « ce que l'auteur dit vouloir
// faire ». Appelée par la carte `ExposeSection` de la fiche dossier, à l'ouverture.
// Entrée : `dossier_uid` et `locale` (dans `prompt`, JSON stringifié, forme de
// `useCompletion`, ou à la racine du corps).
//
// L'exposé est déjà en base (`dossiers_legislatifs.expose`, importer_exposes.py) : rien
// n'est téléchargé ici. Un seul appel au modèle, sans découpage (voir
// SYSTEM_PROMPT_RESUME_EXPOSE dans lib/prompts). Les garde-fous de dépense sont ceux de
// /api/resume-loi, dans le même ordre : cache, demande « cache seul », verrou, plafond du
// jour, limite horaire du lecteur.
import { NextRequest, NextResponse } from 'next/server';
import { generateObject, jsonSchema } from 'ai';
import { modeleIA, optionsIA } from '@/lib/ai-provider';
import { decrireAuteurExpose, getSystemPromptResumeExpose, getUserPromptTemplateResumeExpose, MODEL_RESUME_EXPOSE, PARAMS_RESUME_EXPOSE, remplirGabarit, versionResumeExpose } from '@/lib/prompts';
import { SCHEMA_RESUME_EXPOSE, type ResumeExposeIa } from '@/lib/ai-schemas';
import { auPlusUneLigne, sql } from '@/lib/db';
import { baseEnLectureSeule } from '@/lib/base-lecture-seule';
import { attendreOuPrendreVerrouIa, consommerPlafondIa, enforceAiRateLimit, plafondIaAtteint, PREFIXE_IA, rendreVerrouIa, type VerrouIa } from '@/lib/rate-limit';
import { cachedTextResponse } from '@/lib/resume-ai-stream';
import { reponseCacheAbsent } from '@/lib/resume-ia-delai';
import { avecReprises, DELAIS_REPRISE_WEB, delaiLimiteDebit, estQuotaEpuise, REPRISES_SDK_DESACTIVEES } from '@/lib/ai-retry';

const SCHEMA = jsonSchema<ResumeExposeIa>(SCHEMA_RESUME_EXPOSE);

/** Cache d'un dossier dans la langue demandée, sans l'exposé lui-même : jusqu'à 350 Ko,
 *  inutiles tant qu'aucune génération ne part. `empreinte` est null sans exposé. */
type LigneCache = { empreinte: string | null; resume: string | null; version: string | null };

/** Ce que lit le modèle, demandé juste avant l'appel. */
type LigneSource = { titre: string | null; expose: string | null; expose_texte_uid: string | null; empreinte: string | null };

// Les erreurs rendent un code stable, jamais une phrase, et le client n'en lit que le
// statut (`useAiErrorStatus`) : 400 et 404 valent refus définitif, sans bouton
// Réessayer ; un échec passager rend 500 ou 503.
export async function POST(request: NextRequest) {
  // Arrivée de la requête : l'attente d'un verrou se compte depuis elle.
  const recuA = Date.now();
  let verrou: VerrouIa | null = null;
  try {
    let corps: { dossier_uid?: unknown; locale?: unknown } | null;
    try {
      const brut = await request.json();
      corps = typeof brut?.prompt === 'string' ? JSON.parse(brut.prompt) : brut;
    } catch {
      return NextResponse.json({ error: 'invalidBody' }, { status: 400 });
    }
    const dossierUid = corps?.dossier_uid;
    if (!dossierUid || typeof dossierUid !== 'string') {
      return NextResponse.json({ error: 'dossierUidMissing' }, { status: 400 });
    }
    const locale = corps?.locale === 'en' ? 'en' : 'fr';

    // Une colonne de texte et une colonne de version par langue : les noms viennent de
    // cette paire fermée, et `sql()` les écrit en identifiants.
    const colonneResume = locale === 'en' ? 'resume_expose_ia_en' : 'resume_expose_ia';
    const colonneVersion = locale === 'en' ? 'resume_expose_version_en' : 'resume_expose_version';

    const lireCache = () => auPlusUneLigne(sql<LigneCache[]>`
      select md5(expose) as empreinte, ${sql(colonneResume)} as resume, ${sql(colonneVersion)} as version
      from dossiers_legislatifs
      where uid = ${dossierUid}
    `, 'dossiers_legislatifs (résumé de l\'exposé)');

    const ligne = await lireCache();
    if (!ligne) return NextResponse.json({ error: 'dossierNotFound' }, { status: 404 });
    if (!ligne.empreinte) return NextResponse.json({ error: 'exposeUnavailable' }, { status: 400 });

    const version = versionResumeExpose(locale, ligne.empreinte);
    if (ligne.resume && ligne.version === version) return cachedTextResponse(ligne.resume);

    // Base en lecture seule (app d'essai) : aucune génération, elle ne pourrait pas être
    // rangée. Le résumé d'une ancienne version vaut mieux que rien.
    if (await baseEnLectureSeule()) {
      return ligne.resume
        ? cachedTextResponse(ligne.resume)
        : NextResponse.json({ error: 'aiDisabledHere' }, { status: 403 });
    }

    // Première demande de la carte : sans cache, 204 (voir lib/resume-ia-delai).
    const cacheAbsent = reponseCacheAbsent(request);
    if (cacheAbsent) return cacheAbsent;

    // Une génération à la fois par dossier et par langue.
    const attente = await attendreOuPrendreVerrouIa(
      `${PREFIXE_IA}verrou:expose:${dossierUid}:${locale}`,
      async () => {
        const relue = await lireCache();
        return relue?.resume && relue.version === version ? relue.resume : null;
      },
      recuA,
    );
    if ('resume' in attente) return cachedTextResponse(attente.resume);
    if ('delaiDepasse' in attente) return NextResponse.json({ error: 'timeout' }, { status: 503 });
    verrou = attente.verrou;

    // Plafond du site d'abord : un résumé impossible n'entame pas la limite du lecteur.
    if (await plafondIaAtteint()) {
      return NextResponse.json({ error: 'aiQuotaExhausted' }, { status: 403 });
    }
    const limited = await enforceAiRateLimit(request);
    if (limited) return limited;

    const source = await auPlusUneLigne(sql<LigneSource[]>`
      select coalesce(titre_loi, titre) as titre, expose, expose_texte_uid, md5(expose) as empreinte
      from dossiers_legislatifs
      where uid = ${dossierUid}
    `, 'dossiers_legislatifs (exposé)');
    if (!source?.expose || !source.empreinte) {
      return NextResponse.json({ error: 'exposeUnavailable' }, { status: 400 });
    }

    if (!(await consommerPlafondIa())) {
      console.warn(`Plafond quotidien des générations IA atteint, exposé non résumé pour ${dossierUid}`);
      return NextResponse.json({ error: 'aiQuotaExhausted' }, { status: 403 });
    }

    const prompt = remplirGabarit(getUserPromptTemplateResumeExpose(locale), {
      auteur: decrireAuteurExpose(locale, source.expose_texte_uid),
      titre_texte: source.titre ?? '',
      expose: source.expose,
    });
    // Le schéma accepte deux champs vides, que la carte ne sait pas afficher (`lireExpose`
    // d'ExposeSection). Mis en cache, cet objet serait resservi à chaque « Réessayer » :
    // il vaut donc un échec, rejoué comme les autres.
    const object = await avecReprises(async () => {
      const { object: rendu } = await generateObject({
        model: modeleIA(MODEL_RESUME_EXPOSE),
        schema: SCHEMA,
        system: getSystemPromptResumeExpose(locale),
        prompt,
        ...PARAMS_RESUME_EXPOSE,
        ...REPRISES_SDK_DESACTIVEES,
        providerOptions: optionsIA(PARAMS_RESUME_EXPOSE.reasoningEffort),
      });
      if (!rendu.probleme && rendu.intentions.length === 0) throw new Error(`résumé vide pour ${dossierUid}`);
      return rendu;
    }, DELAIS_REPRISE_WEB);
    const resume = JSON.stringify(object);

    // Version prise sur l'exposé réellement envoyé, relu après le verrou : un import passé
    // entre les deux lectures ne doit pas ranger un résumé neuf sous l'ancienne empreinte.
    // Une écriture en échec est journalisée sans faire échouer la requête : le résumé est
    // payé, il part au lecteur juste en dessous.
    try {
      await sql`
        update dossiers_legislatifs set ${sql({
          [colonneResume]: resume,
          [colonneVersion]: versionResumeExpose(locale, source.empreinte),
          resume_expose_created_at: new Date().toISOString(),
        })}
        where uid = ${dossierUid}
      `;
    } catch (e) {
      const erreurCache = e as { code?: string; message?: string };
      console.error(`Cache resume_expose non écrit pour ${dossierUid} : ${erreurCache.code} ${erreurCache.message}`);
    }

    return cachedTextResponse(resume);
  } catch (error) {
    const err = error as { message?: string; name?: string } | null;
    console.error('Erreur résumé de l\'exposé :', err?.message || error || 'Erreur inconnue');
    if (err?.name === 'TimeoutError') {
      return NextResponse.json({ error: 'timeout' }, { status: 503 });
    }
    if (estQuotaEpuise(error)) {
      return NextResponse.json({ error: 'aiQuotaExhausted' }, { status: 403 });
    }
    // Limite de débit du fournisseur : la carte affiche un compte à rebours.
    const delai = delaiLimiteDebit(error);
    if (delai !== null) {
      return NextResponse.json({ error: 'ai_busy' }, { status: 429, headers: { 'Retry-After': String(delai) } });
    }
    return NextResponse.json({ error: 'serverError' }, { status: 500 });
  } finally {
    if (verrou) await rendreVerrouIa(verrou);
  }
}

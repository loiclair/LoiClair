// Comptes et ordres des listes Textes et Élus selon la logique du site, une ligne par filtre.
// Entrées : le dossier des deux index téléchargés (argument). Lancé par `comparer.sh`, qui
// compare cette sortie à celle de `main.swift` (la logique de l'app) : mêmes lignes, même ordre.
// Un filtre ajouté d'un côté se reporte dans les deux fichiers.

import fs from "node:fs";
import path from "node:path";
import { createJiti } from "jiti";

const src = path.join(import.meta.dirname, "../../src");
const jiti = createJiti(import.meta.url, { alias: { "@": src } });
const D = await jiti.import(`${src}/lib/search/dossier-index.ts`);
const A = await jiti.import(`${src}/lib/search/acteur-index.ts`);
const lire = (nom) => JSON.parse(fs.readFileSync(path.join(process.argv[2], `${nom}.json`), "utf8"));
const d = lire("dossiers").dossiers;
const a = lire("acteurs").acteurs;
const slug=s=>s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g,'_').replace(/_+$/,'');
const all=[...d].sort((a,b)=>(!a.date_depot&&!b.date_depot)?0:!a.date_depot?1:!b.date_depot?-1:b.date_depot.localeCompare(a.date_depot));
const n=f=>D.filterDossiers(all,f).length;
const out=[];
out.push('total '+all.length);
for(const s of ['en_cours_d_examen','publie','adopte_par_assemblee','adopte_par_senat','adopte_par_parlement','rejetee','promulguee','appliquee','retire']) out.push('statut '+s+' '+n({statut:[s]}));
for(const s of ['moins_6m','6m_1a','plus_1a']) out.push('age '+s+' '+n({age:[s]}));
const uniq=x=>[...new Set(x.filter(Boolean))].sort();
for(const v of uniq(d.map(x=>x.procedure_libelle))) out.push('type '+v+' '+n({type:[slug(v)]}));
for(const v of uniq(d.map(x=>x.initiateur_groupe))) out.push('groupe '+v+' '+n({groupe:[slug(v)]}));
for(const v of uniq(d.flatMap(x=>x.themes||[]))) out.push('theme '+v+' '+n({theme:[slug(v)]}));
out.push('combo '+n({statut:['promulguee','appliquee'],age:['plus_1a']}));
const act=[...all].sort((a,b)=>{const x=a.derniere_activite??'',y=b.derniere_activite??'';return x<y?1:x>y?-1:0});
out.push('ordre activite '+act.slice(0,30).map(x=>x.uid).join(' '));
out.push('ordre depot '+all.slice(0,30).map(x=>x.uid).join(' '));
const idx={all:a,byUid:new Map(a.map(x=>[x.uid,x]))};
const na=f=>A.filterActeurs(idx,f);
out.push('elus '+na({}).length); out.push('deputes '+na({role:'deputes'}).length); out.push('senateurs '+na({role:'senateurs'}).length);
for(const v of uniq(a.map(x=>x.groupe_libelle))) out.push('egroupe '+v+' '+na({groupeSlug:[slug(v)]}).length);
for(const v of uniq(a.map(x=>x.departement_election))) out.push('dept '+v+' '+na({dept:[v]}).length);
out.push('ordre elus '+na({}).map(x=>x.uid).join(' '));
console.log(out.join('\n'));

// Comptes et ordres des listes Textes et Élus selon les règles de l'app (`LoiClair/Listes/`),
// une ligne par filtre, dans l'ordre et au format de `site.mjs`. Entrées : le dossier des
// deux index téléchargés (argument). Compilé et lancé par `comparer.sh`, hors du projet Xcode.

import Foundation

let dossier = CommandLine.arguments[1]
struct LD: Decodable { let dossiers: [DossierMeta] }
struct LA: Decodable { let acteurs: [ActeurMeta] }
let d = try API.decodeur.decode(LD.self, from: Data(contentsOf: URL(fileURLWithPath: dossier + "/dossiers.json"))).dossiers
let a = try API.decodeur.decode(LA.self, from: Data(contentsOf: URL(fileURLWithPath: dossier + "/acteurs.json"))).acteurs
let r = Reperes()
let all = TriDossiers.parDepot(d)
func n(_ f: FiltresTextes) -> Int { all.count { f.retient($0, r) } }
func uniq(_ v: [String]) -> [String] { Set(v.filter { !$0.isEmpty }).sorted { $0.utf16.lexicographicallyPrecedes($1.utf16) } }
print("total \(all.count)")
for (s, f) in zip(["en_cours_d_examen","publie","adopte_par_assemblee","adopte_par_senat","adopte_par_parlement","rejetee","promulguee","appliquee","retire"], FiltreStatut.allCases) { var x = FiltresTextes(); x.statuts = [f]; print("statut \(s) \(n(x))") }
for (s, f) in zip(["moins_6m","6m_1a","plus_1a"], TrancheAge.allCases) { var x = FiltresTextes(); x.ages = [f]; print("age \(s) \(n(x))") }
for v in uniq(d.compactMap(\.procedureLibelle)) { var x = FiltresTextes(); x.types = [v]; print("type \(v) \(n(x))") }
for v in uniq(d.compactMap(\.initiateurGroupe)) { var x = FiltresTextes(); x.groupes = [v]; print("groupe \(v) \(n(x))") }
for v in uniq(d.flatMap { $0.themes ?? [] }) { var x = FiltresTextes(); x.themes = [v]; print("theme \(v) \(n(x))") }
var c = FiltresTextes(); c.statuts = [.promulguee, .appliquee]; c.ages = [.plus1An]; print("combo \(n(c))")
print("ordre activite " + TriDossiers.parActivite(d).prefix(30).map(\.uid).joined(separator: " "))
print("ordre depot " + all.prefix(30).map(\.uid).joined(separator: " "))
let ann = FiltresElus.annuaire(a)
func na(_ f: FiltresElus) -> Int { ann.count { f.retient($0) } }
print("elus \(ann.count)"); print("deputes \(na(FiltresElus(role: .deputes)))"); print("senateurs \(na(FiltresElus(role: .senateurs)))")
for v in uniq(a.compactMap(\.groupeLibelle)) { print("egroupe \(v) \(na(FiltresElus(groupes: [v])))") }
for v in uniq(a.compactMap(\.departementElection)) { print("dept \(v) \(na(FiltresElus(departements: [v])))") }
print("ordre elus " + ann.map(\.uid).joined(separator: " "))

// Trouve le député et les sénateurs d'un code postal, sur l'appareil : port de
// `src/lib/trouver-elus.ts` du site. Deux fichiers identiques pour tous, la table des codes
// postaux (`/data/circonscriptions.json`) et la liste des élus (`/api/elus-contact`) :
// le code postal tapé ne quitte jamais le téléphone. Appelé par `PremierLancementView`.

import Foundation
import Observation

/// Une ligne de `/data/circonscriptions.json` : une commune d'un code postal et sa circonscription.
nonisolated struct Commune: Decodable, Sendable {
    let cp: String
    let insee: String
    let libelle: String
    let dept: String
    let circo: String
}

nonisolated struct EluContact: Decodable, Sendable, Identifiable, Equatable {
    let uid: String
    let prenom: String?
    let nom: String?
    /// « M. » ou « Mme », pour accorder la fonction.
    let civ: String?
    let numCirco: String?
    let numDepartement: String?
    let groupeLibelle: String?
    var id: String { uid }
    var nomComplet: String { [prenom, nom].compactMap { $0 }.joined(separator: " ") }
    var feminin: Bool { civ == "Mme" }
}

private nonisolated struct Circonscriptions: Decodable, Sendable { let communes: [Commune] }
private nonisolated struct ElusContact: Decodable, Sendable { let deputes: [EluContact]; let senateurs: [EluContact] }

/// Une commune d'un code postal et ses circonscriptions possibles (une commune peut en
/// chevaucher plusieurs).
struct ChoixCommune: Identifiable, Equatable {
    let insee: String
    let libelle: String
    let dept: String
    let circos: [String]
    var id: String { "\(dept)|\(insee)" }
}

/// Ce que donne un code postal : soit les élus, soit des communes à départager.
struct ResultatElus: Equatable {
    var depute: EluContact?
    var senateurs: [EluContact]
    /// Plus d'une commune ou d'une circonscription : à faire choisir au lecteur.
    var choix: [ChoixCommune]
}

/// Élus trouvés par code postal, retenus sur le téléphone pour le filtre « Mes élus » : leurs
/// identifiants seulement, jamais le code. Écrit par `PremierLancementView`, lu par `ElusView`.
nonisolated enum MesElusMemoire {
    static let cle = "mesElus"
    static func uids(_ memoire: String) -> Set<String> { Set(memoire.split(separator: ",").map(String.init)) }
}

/// Listes publiques (codes postaux, élus) et recherche d'élus par code postal, sur l'appareil.
/// Possédé par `PremierLancementView`.
@MainActor
@Observable
final class MesElusModel {
    enum Etat: Equatable { case attente, chargement, pret, erreur }
    private(set) var etat: Etat = .attente
    @ObservationIgnored private var parCp: [String: [Commune]] = [:]
    @ObservationIgnored private var elus: ElusContact?

    /// Télécharge les deux listes ; sans effet si déjà prêtes ou en cours. `etat` passe à
    /// `.erreur` si l'une manque.
    func charger() async {
        guard etat != .pret, etat != .chargement else { return }
        etat = .chargement
        do {
            async let c: Circonscriptions = API.lire("data/circonscriptions.json")
            async let e: ElusContact = API.lire("api/elus-contact")
            let (circ, el) = try await (c, e)
            parCp = Dictionary(grouping: circ.communes, by: \.cp)
            elus = el
            etat = .pret
        } catch {
            etat = .erreur
        }
    }

    /// `chercherParCodePostal` du site.
    func chercher(codePostal cp: String) -> ResultatElus? {
        guard let elus, let lignes = parCp[cp], !lignes.isEmpty else { return nil }
        var parCommune: [String: (insee: String, libelle: String, dept: String, circos: Set<String>)] = [:]
        for l in lignes {
            let cle = "\(l.dept)|\(l.insee)"
            parCommune[cle, default: (l.insee, l.libelle, l.dept, [])].circos.insert(l.circo)
        }
        let communes = parCommune.values
            .map { ChoixCommune(insee: $0.insee, libelle: $0.libelle, dept: $0.dept,
                                circos: $0.circos.sorted { (Int($0) ?? 0) < (Int($1) ?? 0) }) }
            .sorted { ($0.libelle, $0.dept) < ($1.libelle, $1.dept) }
        if communes.count == 1, communes[0].circos.count == 1 {
            return choisir(dept: communes[0].dept, circo: communes[0].circos[0])
        }
        let depts = Set(communes.map(\.dept))
        return ResultatElus(
            depute: nil,
            senateurs: depts.count == 1 ? elus.senateurs.filter { $0.numDepartement == depts.first } : [],
            choix: communes
        )
    }

    /// `chercherParCirco` du site : la circonscription choisie par le lecteur.
    func choisir(dept: String, circo: String) -> ResultatElus? {
        guard let elus else { return nil }
        return ResultatElus(
            depute: elus.deputes.first { $0.numDepartement == dept && $0.numCirco == circo },
            senateurs: elus.senateurs.filter { $0.numDepartement == dept },
            choix: []
        )
    }
}

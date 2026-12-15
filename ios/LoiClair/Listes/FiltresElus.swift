// Filtres et ordre de l'annuaire des élus, en fonctions pures : port de `filterActeurs`
// (`src/lib/search/acteur-index.ts`) et du classement par lettre d'`ElusResultsClient.tsx`.
// Appelé par `ElusView` (filtres, lettres) et `IndexRecherche` (ordre par nom).

import Foundation

/// Chambre du filtre Députés / Sénateurs.
nonisolated enum RoleElu: CaseIterable, Sendable {
    case deputes, senateurs
}

/// Valeurs posées de l'annuaire. Un ensemble vide ne filtre rien. `mesElus` porte les
/// identifiants mémorisés quand le filtre « Mes élus » est posé.
nonisolated struct FiltresElus: Equatable, Sendable {
    var role: RoleElu?
    var groupes: Set<String> = []
    var departements: Set<String> = []
    var mesElus: Set<String>?

    var estVide: Bool { self == FiltresElus() }

    func retient(_ a: ActeurMeta) -> Bool {
        if role == .deputes && !a.estDeputeActuel { return false }
        if role == .senateurs && !a.estSenateurActuel { return false }
        if !groupes.isEmpty {
            guard let g = a.groupeLibelle, groupes.contains(g) else { return false }
        }
        if !departements.isEmpty {
            guard let d = a.departementElection,
                  departements.contains(where: { (Departements.variantes[$0] ?? [$0]).contains(d) }) else { return false }
        }
        if let mesElus, !mesElus.contains(a.uid) { return false }
        return true
    }

    /// Les élus listés : ceux qui ont un mandat ou une fonction en cours, par nom puis prénom.
    static func annuaire(_ acteurs: [ActeurMeta]) -> [ActeurMeta] {
        let fr = Locale(identifier: "fr")
        return acteurs
            .filter { $0.estDeputeActuel || $0.estSenateurActuel || $0.estMinistreActuel }
            .sorted {
                let nom = ($0.nom ?? "").compare($1.nom ?? "", locale: fr)
                if nom != .orderedSame { return nom == .orderedAscending }
                let prenom = ($0.prenom ?? "").compare($1.prenom ?? "", locale: fr)
                return prenom != .orderedSame ? prenom == .orderedAscending : $0.uid < $1.uid
            }
    }
}

/// Élus sous une même initiale (`lettre` vide : liste sans index, pendant une recherche).
nonisolated struct SectionElus: Identifiable, Equatable, Sendable {
    var id: String { lettre }
    let lettre: String
    var elus: [ActeurMeta]

    /// Découpe une liste triée par nom. Les initiales hors A-Z sont rangées sous « # ».
    static func parLettre(_ liste: [ActeurMeta]) -> [SectionElus] {
        var rang: [String: Int] = [:]
        var sections: [SectionElus] = []
        for a in liste {
            let initiale = Normalisation.normaliser(a.nom ?? "").prefix(1).uppercased()
            let lettre = ("A"..."Z").contains(initiale) ? initiale : "#"
            if let i = rang[lettre] {
                sections[i].elus.append(a)
            } else {
                rang[lettre] = sections.count
                sections.append(SectionElus(lettre: lettre, elus: [a]))
            }
        }
        return sections
    }
}

// Filtres, tris et sections de la liste des textes, en fonctions pures : port de
// `filterDossiers` (`src/lib/search/dossier-index.ts`) et des tris et périodes de
// `DossiersResultsClient.tsx`. Un changement de règle côté site se reporte ici. Appelé par
// `TextesView` (filtres, sections) et `IndexRecherche` (ordres par défaut).
//
// Les dates de l'index sont des chaînes AAAA-MM-JJ (minuit UTC, comme les lit le site) :
// chaque seuil du site devient une chaîne à comparer, sans rien convertir ligne par ligne.

import Foundation

/// Choix du menu Statut. Le menu n'offre qu'un « Rejeté », qui couvre le rejet par une chambre.
nonisolated enum FiltreStatut: CaseIterable, Sendable {
    case enCours, publie, adopteAssemblee, adopteSenat, adopteParlement, rejete, promulguee, appliquee, retire

    var valeurs: [String] {
        switch self {
        case .enCours: ["Déposé - pas encore voté"]
        case .publie: ["Publié"]
        case .adopteAssemblee: ["Adopté par l'Assemblée nationale"]
        case .adopteSenat: ["Adopté par le Sénat"]
        case .adopteParlement: ["Adopté par le Parlement"]
        case .rejete: ["Rejeté", "Rejeté par l'Assemblée nationale", "Rejeté par le Sénat"]
        case .promulguee: ["Promulguée"]
        case .appliquee: ["Appliquée"]
        case .retire: ["Retiré"]
        }
    }

    var libelle: String { Libelles.statut(valeurs[0]) }
}

/// Choix du menu Ancienneté, sur la date de dépôt : six mois valent 180 jours, un an 365.
nonisolated enum TrancheAge: CaseIterable, Sendable {
    case moins6Mois, de6MoisA1An, plus1An

    var libelle: String {
        switch self {
        case .moins6Mois: String(localized: "Moins de 6 mois")
        case .de6MoisA1An: String(localized: "Entre 6 mois et 1 an")
        case .plus1An: String(localized: "Plus d'1 an")
        }
    }
}

/// Les seuils du jour, calculés une fois par calcul de la liste.
nonisolated struct Reperes: Equatable, Sendable {
    let aujourdhui: String
    let annee: String
    fileprivate let aVenir, semaine, mois, sixMois, age6Mois, age1An: String

    init(_ maintenant: Date = .now) {
        func jour(_ decalage: Double) -> String {
            maintenant.addingTimeInterval(decalage * 86_400).formatted(.iso8601.year().month().day())
        }
        aujourdhui = jour(0)
        annee = String(aujourdhui.prefix(4))
        // Le site arrondit l'écart en jours : d'où les demi-journées.
        aVenir = jour(0.5)
        semaine = jour(-7.5)
        mois = jour(-31.5)
        sixMois = jour(-180.5)
        age6Mois = jour(-180)
        age1An = jour(-365)
    }
}

/// Valeurs cochées de chaque menu. Un ensemble vide ne filtre rien. Types, groupes et thèmes
/// sont les valeurs brutes de la base (le site les réduit en slugs pour son URL).
nonisolated struct FiltresTextes: Equatable, Sendable {
    var statuts: Set<FiltreStatut> = []
    var ages: Set<TrancheAge> = []
    var types: Set<String> = []
    var groupes: Set<String> = []
    var themes: Set<String> = []

    var estVide: Bool { self == FiltresTextes() }

    func retient(_ d: DossierMeta, _ r: Reperes) -> Bool {
        if !statuts.isEmpty {
            guard let s = d.statutFinal, statuts.contains(where: { $0.valeurs.contains(s) }) else { return false }
        }
        if !ages.isEmpty {
            guard let depot = d.dateDepot, !depot.isEmpty else { return false }
            let tranche: TrancheAge = depot > r.age6Mois ? .moins6Mois : depot > r.age1An ? .de6MoisA1An : .plus1An
            guard ages.contains(tranche) else { return false }
        }
        if !types.isEmpty {
            guard let t = d.procedureLibelle, types.contains(t) else { return false }
        }
        if !groupes.isEmpty {
            guard let g = d.initiateurGroupe, groupes.contains(g) else { return false }
        }
        if !themes.isEmpty {
            guard let th = d.themes, !themes.isDisjoint(with: th) else { return false }
        }
        return true
    }
}

/// Ordre de la liste. `pertinence` n'existe que pendant une recherche.
nonisolated enum TriDossiers: Sendable {
    case pertinence, activite, depot

    /// Dernière activité d'abord ; à égalité, dépôt le plus récent puis identifiant.
    static func parActivite(_ d: [DossierMeta]) -> [DossierMeta] {
        d.sorted {
            let (a, b) = ($0.derniereActivite ?? "", $1.derniereActivite ?? "")
            return a != b ? a > b : avant($0, $1)
        }
    }

    /// Dépôt le plus récent d'abord, dates absentes à la fin.
    static func parDepot(_ d: [DossierMeta]) -> [DossierMeta] { d.sorted(by: avant) }

    private static func avant(_ x: DossierMeta, _ y: DossierMeta) -> Bool {
        let (a, b) = (x.dateDepot ?? "", y.dateDepot ?? "")
        return a != b ? a > b : x.uid < y.uid
    }
}

/// Tranche de la liste sous un même en-tête (`titre` nil : pas d'en-tête).
nonisolated struct SectionDossiers: Identifiable, Equatable, Sendable {
    let id: Int
    let titre: String?
    var dossiers: [DossierMeta]

    /// Découpe une liste déjà triée : un en-tête à chaque changement de période. Une ligne sans
    /// date reste sous l'en-tête précédent, comme sur le site.
    static func decouper(_ liste: [DossierMeta], tri: TriDossiers, _ r: Reperes) -> [SectionDossiers] {
        var sections: [SectionDossiers] = []
        for d in liste {
            let titre = periode(d, tri: tri, r)
            if let derniere = sections.indices.last, titre == nil || titre == sections[derniere].titre {
                sections[derniere].dossiers.append(d)
            } else {
                sections.append(SectionDossiers(id: sections.count, titre: titre, dossiers: [d]))
            }
        }
        return sections
    }

    private static func periode(_ d: DossierMeta, tri: TriDossiers, _ r: Reperes) -> String? {
        guard tri != .pertinence else { return nil }
        guard let date = tri == .activite ? d.derniereActivite : d.dateDepot, !date.isEmpty else { return nil }
        if date > r.aVenir { return String(localized: "À venir") }
        if tri == .depot {
            guard let m = DateServeur.date(date)?.formatted(.dateTime.month(.wide).year()) else { return nil }
            // Le français écrit « août 2026 » en minuscule là où un en-tête veut une capitale.
            return m.prefix(1).uppercased() + m.dropFirst()
        }
        if date > r.semaine { return String(localized: "Cette semaine") }
        if date > r.mois { return String(localized: "Ce mois-ci") }
        if date > r.sixMois { return String(localized: "Ces six derniers mois") }
        return String(localized: "Plus tôt")
    }
}

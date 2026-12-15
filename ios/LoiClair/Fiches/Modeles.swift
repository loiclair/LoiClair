// Formes des fiches rendues par `/api/app/v1/dossiers/[uid]` et `/api/app/v1/elus/[uid]`
// (serveur : `src/lib/app-api/dossier.ts` et `elu.ts`). Décodées avec
// `.convertFromSnakeCase` : `statut_libelle` devient `statutLibelle`.

import Foundation

/// Fiche d'un dossier telle que la rend le serveur : titre, statut, résumé IA, parcours et
/// votes sur l'ensemble. Seuls les champs que `DossierView` affiche sont décodés.
nonisolated struct DossierFiche: Decodable, Equatable, Sendable {
    struct Etape: Decodable, Equatable, Sendable, Identifiable {
        let code: String
        let libelle: String
        let date: String?
        let faite: Bool
        var id: String { code }
    }

    struct Vote: Decodable, Equatable, Sendable, Identifiable {
        let scrutinUid: String
        let etape: String?
        let date: String?
        let resultat: String?
        let pour: Int?
        let contre: Int?
        let abstentions: Int?
        let url: URL
        var id: String { scrutinUid }
    }

    struct Resume: Decodable, Equatable, Sendable {
        let objectif: String
        let mesures: [String]
        let aRetenir: String
    }

    let uid: String
    let titre: String
    let titreTraduit: Bool
    let statutLibelle: String
    let parcours: [Etape]
    let votes: [Vote]
    let resume: Resume?
    let url: URL
}

/// Fiche d'un élu telle que la rend le serveur : identité, groupe, circonscription, derniers
/// votes. Seuls les champs que `EluView` affiche sont décodés.
nonisolated struct EluFiche: Decodable, Equatable, Sendable {
    struct Groupe: Decodable, Equatable, Sendable {
        let libelle: String?
    }

    struct Vote: Decodable, Equatable, Sendable, Identifiable {
        let scrutinUid: String
        let date: String?
        let objet: String?
        let resultat: String?
        /// Code stable de la position (`pour`, `contre`, `abstention`, `non_votant`…),
        /// rendu par `positionDe` du serveur MCP.
        let position: String
        /// `objet` vient de la traduction IA de la nuit (mention IA, D-002).
        let objetTraduit: Bool?
        var id: String { scrutinUid }
    }

    let uid: String
    let prenom: String?
    let nom: String?
    let chambre: String?
    let enExercice: Bool
    let groupe: Groupe?
    let departement: String?
    let numCirco: String?
    let photo: URL?
    let votes: [Vote]
    let url: URL

    var nomComplet: String { [prenom, nom].compactMap { $0 }.joined(separator: " ") }
}

/// Date AAAA-MM-JJ (ou ISO complète) du serveur, affichée en date courte de l'appareil.
enum DateServeur {
    static func affichee(_ s: String?) -> String? {
        guard let s, s.count >= 10 else { return nil }
        guard let d = date(s) else { return String(s.prefix(10)) }
        return d.formatted(date: .abbreviated, time: .omitted)
    }

    /// Midi UTC du jour écrit : le même jour du calendrier en France comme en Amérique.
    nonisolated static func date(_ s: String) -> Date? {
        try? Date(String(s.prefix(10)) + "T12:00:00Z", strategy: .iso8601)
    }
}

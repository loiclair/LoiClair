// Catégories d'alerte choisies au moment de suivre un dossier ou un élu. Copie de
// `src/lib/alertes/categories.ts` côté serveur, qui refuse toute autre valeur : un code
// ajouté là-bas s'ajoute ici dans le même geste, avec ses défauts.

import Foundation

/// Nature d'un sujet suivi ; la valeur brute est celle que le serveur attend.
nonisolated enum TypeSujet: String, Codable, Sendable {
    case dossier, elu
}

nonisolated enum Categorie: String, Codable, Sendable, CaseIterable, Identifiable {
    // Dossier
    case etapes, voteEnsemble = "vote_ensemble", amendementsAdoptes = "amendements_adoptes", decrets
    // Élu
    case votes, votesAmendements = "votes_amendements", amendements, questions, textes, interventions

    var id: String { rawValue }

    static func toutes(pour type: TypeSujet) -> [Categorie] {
        switch type {
        case .dossier: [.etapes, .voteEnsemble, .amendementsAdoptes, .decrets]
        case .elu: [.votes, .votesAmendements, .amendements, .questions, .textes, .interventions]
        }
    }

    /// Cochées par défaut dans la feuille « Suivre » (description de LOI-138).
    static func parDefaut(pour type: TypeSujet) -> Set<Categorie> {
        switch type {
        case .dossier: [.etapes, .voteEnsemble, .decrets]
        case .elu: [.votes, .amendements, .questions, .textes]
        }
    }

    var libelle: LocalizedStringResource {
        switch self {
        case .etapes: "Étapes du parcours (adoption, promulgation…)"
        case .voteEnsemble: "Votes sur l'ensemble du texte"
        case .amendementsAdoptes: "Amendements adoptés"
        case .decrets: "Décrets d'application"
        case .votes: "Ses votes sur l'ensemble d'un texte et les scrutins solennels"
        case .votesAmendements: "Ses votes sur chaque amendement"
        case .amendements: "Ses amendements déposés ou adoptés"
        case .questions: "Ses questions au Gouvernement"
        case .textes: "Ses propositions de loi et ses rapports"
        case .interventions: "Ses interventions en séance"
        }
    }
}

/// Un dossier ou un élu suivi, avec ses catégories. `titre` sert à l'affichage de
/// « Mes suivis » sans recharger la fiche.
nonisolated struct Suivi: Codable, Equatable, Sendable, Identifiable {
    let type: TypeSujet
    let uid: String
    var titre: String
    var categories: Set<Categorie>
    var id: String { "\(type.rawValue):\(uid)" }
}

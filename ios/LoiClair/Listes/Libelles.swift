// Libellés et couleurs des valeurs de la base (statut, dernier acte, type de texte, thème),
// portés de `src/lib/statut.ts`, `acteLabelKey` (`lib/legislative-steps.ts`), `PROCEDURE_KEY`
// (`lib/facts-shared.ts`) et `lib/themes-dossiers.ts` du site. La base reste en français :
// ces valeurs servent aux filtres, la traduction n'intervient qu'au rendu. Une valeur
// inconnue s'affiche telle quelle. Lu par `TextesView`.

import SwiftUI

nonisolated enum Libelles {
    static func statut(_ s: String?) -> String {
        guard let s else { return String(localized: "Statut inconnu") }
        return switch s {
        case "Déposé - pas encore voté": String(localized: "Déposé, pas encore voté")
        case "Publié": String(localized: "Publié")
        case "Adopté par l'Assemblée nationale": String(localized: "Adopté par l'Assemblée nationale")
        case "Adopté par le Sénat": String(localized: "Adopté par le Sénat")
        case "Adopté par le Parlement": String(localized: "Adopté par le Parlement")
        case "Rejeté": String(localized: "Rejeté")
        case "Rejeté par l'Assemblée nationale": String(localized: "Rejeté par l'Assemblée nationale")
        case "Rejeté par le Sénat": String(localized: "Rejeté par le Sénat")
        case "Promulguée": String(localized: "Promulguée")
        case "Appliquée": String(localized: "Appliquée")
        case "Retiré": String(localized: "Retiré")
        default: s
        }
    }

    /// `statutBulletColor` du site.
    static func couleur(statut s: String?) -> Color {
        guard let s else { return rvb(0xF39C12) }
        if s == "Appliquée" { return rvb(0xDAA520) }
        if s == "Promulguée" { return rvb(0x27AE60) }
        if s == "Publié" { return rvb(0x3498DB) }
        if s.hasPrefix("Rejeté") { return rvb(0xE74C3C) }
        if s.contains("Adopt") { return rvb(0x8B5CF6) }
        if s == "Retiré" { return rvb(0x95A5A6) }
        return rvb(0xF39C12)
    }

    private static func rvb(_ v: Int) -> Color {
        Color(red: Double(v >> 16 & 0xFF) / 255, green: Double(v >> 8 & 0xFF) / 255, blue: Double(v & 0xFF) / 255)
    }

    /// Libellé court du dernier acte, `nil` pour un code inconnu (jamais de code brut à
    /// l'écran). Le mapping porte sur la fin du code, le plus spécifique d'abord.
    static func acte(_ code: String?) -> String? {
        guard let code, let paire = actes.first(where: { code.hasSuffix($0.0) }) else { return nil }
        return String(localized: paire.1)
    }

    private static let actes: [(String, LocalizedStringResource)] = [
        ("AN-APPLI-DIRECTE", "Application directe"),
        ("AN-APPLI-COMPLETE", "Application complète"),
        ("PROM-PUB", "Promulguée"),
        ("DECAPP-PUB", "Dernier décret"),
        ("CC-CONCLUSION", "Conseil constitutionnel"),
        ("-MOTION-VOTE", "Motion de censure"),
        ("-MISINF-CREA", "Mission d'information"),
        ("-COMENQ-CREA", "Création"),
        ("-DEBATS-SEANCE", "En séance publique"),
        ("-DEBATS-DEC", "Vote"),
        ("-RAPPORT", "Rapport déposé"),
        ("-REUNION", "En commission"),
        ("-SAISIE", "Renvoi en commission"),
        ("-NOMIN", "Rapporteur nommé"),
        ("-RTRINI", "Texte retiré"),
        ("-PROCACC", "Procédure accélérée"),
        ("-DEPOT", "Texte déposé"),
    ]

    /// Type de texte : le libellé officiel en français, sa forme courte en anglais.
    static func type(_ libelle: String) -> String {
        guard Langue.courante == .en else { return libelle }
        return switch libelle {
        case "Proposition de loi ordinaire": String(localized: "Proposition de loi ordinaire")
        case "Projet de loi ordinaire": String(localized: "Projet de loi ordinaire")
        case "Projet ou proposition de loi constitutionnelle": String(localized: "Projet ou proposition de loi constitutionnelle")
        case "Projet ou proposition de loi organique": String(localized: "Projet ou proposition de loi organique")
        case "Projet de ratification des traités et conventions": String(localized: "Projet de ratification des traités et conventions")
        case "Projet de loi de finances rectificative": String(localized: "Projet de loi de finances rectificative")
        case "Projet de loi de financement de la sécurité sociale": String(localized: "Projet de loi de financement de la sécurité sociale")
        case "Projet de loi de finances de l'année": String(localized: "Projet de loi de finances de l'année")
        case "Proposition de loi présentée en application de l'article 11 de la Constitution": String(localized: "Proposition de loi présentée en application de l'article 11 de la Constitution")
        case "Résolution": String(localized: "Résolution")
        case "Résolution Article 34-1": String(localized: "Résolution Article 34-1")
        case "Rapport d'information sans mission": String(localized: "Rapport d'information sans mission")
        case "Mission d'information": String(localized: "Mission d'information")
        case "Engagement de la responsabilité gouvernementale": String(localized: "Engagement de la responsabilité gouvernementale")
        case "Commission d'enquête": String(localized: "Commission d'enquête")
        case "Responsabilité pénale du président de la république": String(localized: "Responsabilité pénale du président de la république")
        case "Pétitions": String(localized: "Pétitions")
        case "Projet de loi relative aux résultats de la gestion et portant approbation des comptes": String(localized: "Projet de loi relative aux résultats de la gestion et portant approbation des comptes")
        default: libelle
        }
    }

    static func theme(_ theme: String) -> String {
        switch theme {
        case "Sports": String(localized: "Sports")
        case "Énergie": String(localized: "Énergie")
        case "Éducation": String(localized: "Éducation")
        case "Transports": String(localized: "Transports")
        case "Agriculture et pêche": String(localized: "Agriculture et pêche")
        case "Travail": String(localized: "Travail")
        case "Environnement": String(localized: "Environnement")
        case "Justice": String(localized: "Justice")
        case "Logement et urbanisme": String(localized: "Logement et urbanisme")
        case "Questions sociales et santé": String(localized: "Questions sociales et santé")
        case "Police et sécurité": String(localized: "Police et sécurité")
        case "Famille": String(localized: "Famille")
        case "Culture": String(localized: "Culture")
        case "Défense": String(localized: "Défense")
        case "Économie et finances, fiscalité": String(localized: "Économie et finances, fiscalité")
        case "Budget": String(localized: "Budget")
        case "Sécurité sociale": String(localized: "Sécurité sociale")
        case "Collectivités territoriales": String(localized: "Collectivités territoriales")
        case "Pouvoirs publics et Constitution": String(localized: "Pouvoirs publics et Constitution")
        case "Affaires étrangères et coopération": String(localized: "Affaires étrangères et coopération")
        case "Traités et conventions": String(localized: "Traités et conventions")
        case "Union européenne": String(localized: "Union européenne")
        case "Outre-mer": String(localized: "Outre-mer")
        case "Entreprises": String(localized: "Entreprises")
        case "Fonction publique": String(localized: "Fonction publique")
        case "Anciens combattants": String(localized: "Anciens combattants")
        case "Recherche, sciences et techniques": String(localized: "Recherche, sciences et techniques")
        default: theme
        }
    }
}

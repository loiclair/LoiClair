// Normalisation des termes de recherche, portée de `src/lib/search/normalize.ts` du site
// (D-020 : la recherche se fait sur l'appareil, comme dans le navigateur). Minuscules,
// sans diacritiques, apostrophes unifiées, mots vides retirés. Un changement de la règle
// côté site se reporte ici, sinon l'app et le site ne trouvent pas les mêmes textes.

import Foundation

/// Fonctions pures de normalisation, sans état : `nonisolated` pour servir à la construction
/// de l'index hors de l'acteur principal (`IndexRecherche`).
nonisolated enum Normalisation {
    static let motsVidesFr: Set<String> = [
        "le", "la", "les", "de", "du", "des", "un", "une", "a", "à", "et", "ou", "en", "au", "aux",
        "sur", "par", "pour", "dans", "l'", "d'", "s'", "ce", "cette", "ces", "se", "sa", "son", "ses",
        "qui", "que", "quoi", "dont", "est", "sont", "pas", "ne",
    ]
    /// Mots vides anglais, pour les dossiers seuls (titre traduit), comme `processTermDossiers`.
    static let motsVidesEn: Set<String> = ["the", "of", "and", "to", "on", "for", "in"]

    /// `normalizeFr` du site.
    static func normaliser(_ s: String) -> String {
        s.lowercased()
            .folding(options: .diacriticInsensitive, locale: Locale(identifier: "fr"))
            .replacingOccurrences(of: "’", with: "'")
            .replacingOccurrences(of: "‘", with: "'")
            .replacingOccurrences(of: "`", with: "'")
    }

    /// Découpe un texte en termes normalisés (lettres, chiffres, apostrophe), sans mots vides.
    static func termes(_ s: String, dossiers: Bool = false) -> [String] {
        normaliser(s)
            .split { !($0.isLetter || $0.isNumber || $0 == "'") }
            .map(String.init)
            .filter { !motsVidesFr.contains($0) && !(dossiers && motsVidesEn.contains($0)) }
    }
}

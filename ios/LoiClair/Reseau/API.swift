// Accès au serveur loiclair.fr : fiches de l'app (`/api/app/v1/*`), index de recherche
// (`/api/search-index/*`), élus et codes postaux (`/api/elus-contact`,
// `/data/circonscriptions.json`), et inscription aux alertes (`/api/alertes/appareil`).
// Appelé par les modèles (`IndexRecherche`, `MesElusModel`, `SuivisStore`) et les fiches.
// Aucun identifiant ni outil de statistiques : les requêtes ne portent que ce qu'elles lisent.

import Foundation

/// Langue de l'app, envoyée au serveur pour les libellés et le résumé IA.
nonisolated enum Langue: String, Codable, Sendable {
    case fr, en

    /// Langue effectivement affichée par l'app : anglais si la localisation retenue par iOS
    /// parmi celles de l'app est l'anglais, français sinon (langue de développement, aussi
    /// celle de repli pour toute autre langue du téléphone).
    static var courante: Langue {
        Bundle.main.preferredLocalizations.first == "en" ? .en : .fr
    }
}

/// Échec d'une requête (réseau coupé ou réponse hors 2xx). Aucun appelant ne distingue la
/// cause : les écrans proposent tous « Réessayer ».
nonisolated enum ErreurAPI: Error {
    case indisponible
}

/// Hors de l'acteur principal. `lire` est `@concurrent` : le décodage d'un index (quelques Mo)
/// s'y fait hors de l'écran. Les appelants qui construisent ensuite des structures lourdes
/// (`IndexRecherche`) le font aussi hors de l'acteur principal.
nonisolated enum API {
    /// Adresse du site. Un build de débogage la lit dans la variable d'environnement
    /// `LOICLAIR_API_BASE` du schéma, pour viser un serveur de vérification local.
    static let base: URL = {
        #if DEBUG
        if let s = ProcessInfo.processInfo.environment["LOICLAIR_API_BASE"], let u = URL(string: s) {
            return u
        }
        #endif
        return URL(string: "https://loiclair.fr")!
    }()

    /// Vrai pour un build Xcode, dont le jeton APNs ne vaut que pour le bac à sable.
    static let bacASable: Bool = {
        #if DEBUG
        return true
        #else
        return false
        #endif
    }()

    private static let session: URLSession = {
        let c = URLSessionConfiguration.default
        c.timeoutIntervalForRequest = 30
        c.httpCookieStorage = nil
        c.httpShouldSetCookies = false
        return URLSession(configuration: c)
    }()

    static let decodeur: JSONDecoder = {
        let d = JSONDecoder()
        d.keyDecodingStrategy = .convertFromSnakeCase
        return d
    }()

    /// GET d'un JSON, décodé en `T`.
    @concurrent
    static func lire<T: Decodable & Sendable>(_ chemin: String, langue: Langue? = nil, as: T.Type = T.self) async throws -> T {
        var composants = URLComponents(url: base.appending(path: chemin), resolvingAgainstBaseURL: false)!
        if let langue { composants.queryItems = [URLQueryItem(name: "locale", value: langue.rawValue)] }
        let donnees = try await obtenir(URLRequest(url: composants.url!))
        return try decodeur.decode(T.self, from: donnees)
    }

    /// Envoie une requête et rend le corps d'une réponse 2xx.
    @discardableResult
    static func obtenir(_ requete: URLRequest) async throws -> Data {
        let (donnees, reponse): (Data, URLResponse)
        do {
            (donnees, reponse) = try await session.data(for: requete)
        } catch {
            throw ErreurAPI.indisponible
        }
        let statut = (reponse as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(statut) else { throw ErreurAPI.indisponible }
        return donnees
    }

    static func fiche(dossier uid: String, langue: Langue) async throws -> DossierFiche {
        try await lire("api/app/v1/dossiers/\(uid)", langue: langue)
    }

    static func fiche(elu uid: String, langue: Langue) async throws -> EluFiche {
        try await lire("api/app/v1/elus/\(uid)", langue: langue)
    }

    /// Remplace tout l'état de l'appareil côté serveur (D-396 : jeton, langue, suivis).
    static func envoyerSuivis(jeton: String, langue: Langue, suivis: [Suivi]) async throws {
        struct Corps: Encodable {
            let jeton: String
            let langue: Langue
            let bac_a_sable: Bool
            let suivis: [SuiviCorps]
        }
        struct SuiviCorps: Encodable {
            let type: String
            let uid: String
            let categories: [String]
        }
        let corps = Corps(
            jeton: jeton, langue: langue, bac_a_sable: bacASable,
            suivis: suivis.map { SuiviCorps(type: $0.type.rawValue, uid: $0.uid, categories: $0.categories.map(\.rawValue).sorted()) }
        )
        try await envoyer(methode: "PUT", corps: corps)
    }

    /// Efface l'appareil et tous ses suivis côté serveur (« Tout effacer »).
    static func effacer(jeton: String) async throws {
        struct Corps: Encodable { let jeton: String }
        try await envoyer(methode: "DELETE", corps: Corps(jeton: jeton))
    }

    private static func envoyer(methode: String, corps: some Encodable) async throws {
        var r = URLRequest(url: base.appending(path: "api/alertes/appareil"))
        r.httpMethod = methode
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try JSONEncoder().encode(corps)
        try await obtenir(r)
    }
}

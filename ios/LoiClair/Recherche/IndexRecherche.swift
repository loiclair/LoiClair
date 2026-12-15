// Index de recherche des dossiers et des élus, téléchargé depuis les routes publiques du
// site (`/api/search-index/dossiers`, `/api/search-index/acteurs`) et cherché sur
// l'appareil : rien de ce que tape le lecteur ne part au serveur (D-020).
// Chaque index est gardé sur le disque (Caches) avec sa `version` : au lancement, la copie
// locale sert tout de suite, puis l'index frais la remplace si sa version a changé (sinon rien n'est réinstallé).
// Lu par `RechercheView`, `TextesView`, `ElusView` et `SuivisView` ; possédé par `LoiClairApp`.

import Foundation
import Observation

/// Métadonnées d'un dossier dans l'index de recherche : les champs de `DossierMeta` du site.
/// Les dates sont des chaînes AAAA-MM-JJ, comparables telles quelles.
nonisolated struct DossierMeta: Codable, Equatable, Sendable, Identifiable {
    let uid: String
    let titre: String
    let titreEn: String?
    let themes: [String]?
    let procedureLibelle: String?
    let dateDepot: String?
    let statutFinal: String?
    let initiateurNom: String?
    let initiateurGroupe: String?
    let hasTexte: Bool
    /// Numéro de dépôt officiel, préfixé à l'écran selon `chambre`.
    let numero: String?
    let chambre: String?
    /// Date du dernier acte parlementaire, parfois dans le futur (séance programmée).
    let derniereActivite: String?
    let dernierActeCode: String?
    var id: String { uid }

    func titre(en langue: Langue) -> String { langue == .en ? (titreEn ?? titre) : titre }
}

/// Métadonnées d'un élu dans l'index de recherche (identité, groupe, département, mandat).
/// Les trois pastilles de fonction et `groupeAbrege` sont absents du JSON quand ils sont faux.
nonisolated struct ActeurMeta: Codable, Equatable, Sendable, Identifiable {
    let uid: String
    let prenom: String?
    let nom: String?
    /// « M. » ou « Mme », pour accorder « Député » et « Sénateur ».
    let civ: String?
    let groupeLibelle: String?
    let departementElection: String?
    let enExercice: Bool
    let estDeputeActuel: Bool
    let estSenateurActuel: Bool
    let estMinistreActuel: Bool
    let qualiteActuelle: String?
    let ministereLibelle: String?
    let estPresidentGroupe: Bool?
    let ancienPresidentGroupe: Bool?
    let ancienMembreGouvernement: Bool?
    let groupeAbrege: String?
    /// Renseignée pour les seuls sénateurs : l'URL de leur portrait en dérive (`Portrait`).
    let urlProfilOfficiel: String?
    var id: String { uid }

    var nomComplet: String { [prenom, nom].compactMap { $0 }.joined(separator: " ") }
}

private nonisolated struct ListeDossiers: Codable, Sendable { let version: String; let dossiers: [DossierMeta] }
private nonisolated struct ListeActeurs: Codable, Sendable { let version: String; let acteurs: [ActeurMeta] }

/// Un document indexé : ses champs normalisés, chacun avec son poids (celui du site :
/// titre 3, auteur 2 pour les dossiers ; nom et prénom 3, groupe 2 pour les élus).
private nonisolated struct Document: Sendable {
    let uid: String
    let champs: [(mots: [String], poids: Double)]

    /// Score de la requête, ou `nil` si un terme ne trouve aucun mot (ET entre les termes,
    /// recherche par préfixe comme le site).
    func score(_ termes: [String]) -> Double? {
        var total = 0.0
        for t in termes {
            var meilleur = 0.0
            for c in champs where c.poids > meilleur {
                if c.mots.contains(where: { $0.hasPrefix(t) }) { meilleur = c.poids }
            }
            if meilleur == 0 { return nil }
            total += meilleur
        }
        return total
    }
}

/// Résultat prêt à installer : les deux index, leurs documents normalisés et leurs versions.
/// Construit hors de l'acteur principal par `IndexRecherche.copieLocale` et `.telecharger`.
private nonisolated struct Installation: Sendable {
    let versionDossiers: String
    let versionActeurs: String
    let dossiers: [String: DossierMeta]
    let acteurs: [String: ActeurMeta]
    let docsDossiers: [Document]
    let docsActeurs: [Document]
    /// Ordres par défaut des listes, triés ici une fois : filtrer les conserve.
    let dossiersParActivite: [DossierMeta]
    let dossiersParDepot: [DossierMeta]
    let annuaire: [ActeurMeta]

    /// Normalise les titres et les noms (plusieurs milliers) : le travail coûteux du chargement.
    init(_ d: ListeDossiers, _ a: ListeActeurs) {
        versionDossiers = d.version
        versionActeurs = a.version
        dossiers = Dictionary(d.dossiers.map { ($0.uid, $0) }, uniquingKeysWith: { x, _ in x })
        acteurs = Dictionary(a.acteurs.map { ($0.uid, $0) }, uniquingKeysWith: { x, _ in x })
        docsDossiers = d.dossiers.map { m in
            Document(uid: m.uid, champs: [
                (Normalisation.termes(m.titre, dossiers: true), 3),
                (Normalisation.termes(m.titreEn ?? "", dossiers: true), 3),
                (Normalisation.termes(m.initiateurNom ?? "", dossiers: true), 2),
                (Normalisation.termes((m.themes ?? []).joined(separator: " "), dossiers: true), 1),
            ])
        }
        dossiersParActivite = TriDossiers.parActivite(d.dossiers)
        dossiersParDepot = TriDossiers.parDepot(d.dossiers)
        annuaire = FiltresElus.annuaire(a.acteurs)
        docsActeurs = a.acteurs.map { m in
            // Comme le site : « 1 » trouve aussi le département « 01 ».
            var code = m.departementElection.flatMap { Departements.codes[$0] } ?? ""
            if code.count == 2, code.hasPrefix("0") { code += " " + code.dropFirst() }
            return Document(uid: m.uid, champs: [
                (Normalisation.termes(m.nom ?? ""), 3),
                (Normalisation.termes(m.prenom ?? ""), 3),
                (Normalisation.termes(m.groupeLibelle ?? ""), 2),
                (Normalisation.termes(m.departementElection ?? ""), 1),
                (Normalisation.termes(code), 1),
                (Normalisation.termes(m.ministereLibelle ?? ""), 1),
                (Normalisation.termes(m.qualiteActuelle ?? ""), 1),
            ])
        }
    }
}

/// Index de recherche en mémoire : métadonnées des dossiers et des élus, et recherche par
/// préfixe sur leurs documents normalisés. Lecture, décodage et normalisation se font hors
/// de l'acteur principal ; seule l'affectation du résultat s'y fait. Possédé par `LoiClairApp`.
@MainActor
@Observable
final class IndexRecherche {
    enum Etat: Equatable { case chargement, pret, erreur }

    private(set) var etat: Etat = .chargement
    private(set) var dossiers: [String: DossierMeta] = [:]
    private(set) var acteurs: [String: ActeurMeta] = [:]
    private(set) var dossiersParActivite: [DossierMeta] = []
    private(set) var dossiersParDepot: [DossierMeta] = []
    /// Élus listés dans l'onglet Élus (un mandat ou une fonction en cours), par nom.
    private(set) var annuaire: [ActeurMeta] = []
    /// Change à chaque index installé : les listes recalculent alors leurs lignes.
    private(set) var revision = 0
    @ObservationIgnored private var docsDossiers: [Document] = []
    @ObservationIgnored private var docsActeurs: [Document] = []
    /// Versions de l'index installé, pour ne pas réinstaller une version identique.
    @ObservationIgnored private var versions: (dossiers: String, acteurs: String)?
    @ObservationIgnored private var chargementEnCours = false

    /// Charge la copie locale puis l'index frais. Sans effet si un chargement est en cours.
    func charger() async {
        guard !chargementEnCours else { return }
        chargementEnCours = true
        defer { chargementEnCours = false }

        if dossiers.isEmpty, let copie = await Self.copieLocale() {
            installer(copie)
        }
        do {
            if let frais = try await Self.telecharger(installees: versions) { installer(frais) }
        } catch {
            if dossiers.isEmpty { etat = .erreur }
        }
    }

    /// Affecte un index construit : appelée sur l'acteur principal, sans calcul lourd.
    private func installer(_ i: Installation) {
        dossiers = i.dossiers
        acteurs = i.acteurs
        docsDossiers = i.docsDossiers
        docsActeurs = i.docsActeurs
        dossiersParActivite = i.dossiersParActivite
        dossiersParDepot = i.dossiersParDepot
        annuaire = i.annuaire
        revision += 1
        versions = (i.versionDossiers, i.versionActeurs)
        etat = .pret
    }

    /// Dossiers qui répondent à la requête, du meilleur score au plus récent.
    func chercherDossiers(_ requete: String) -> [DossierMeta] {
        let termes = Normalisation.termes(requete, dossiers: true)
        guard !termes.isEmpty else { return [] }
        return docsDossiers
            .compactMap { doc in doc.score(termes).map { (doc.uid, $0) } }
            .compactMap { uid, s in dossiers[uid].map { ($0, s) } }
            .sorted { $0.1 != $1.1 ? $0.1 > $1.1 : ($0.0.derniereActivite ?? "", $0.0.uid) > ($1.0.derniereActivite ?? "", $1.0.uid) }
            .map(\.0)
    }

    /// Élus qui répondent à la requête, en exercice d'abord.
    func chercherActeurs(_ requete: String) -> [ActeurMeta] {
        let termes = Normalisation.termes(requete)
        guard !termes.isEmpty else { return [] }
        return docsActeurs
            .compactMap { doc in doc.score(termes).map { (doc.uid, $0) } }
            .compactMap { uid, s in acteurs[uid].map { ($0, s) } }
            .sorted {
                if $0.0.enExercice != $1.0.enExercice { return $0.0.enExercice }
                if $0.1 != $1.1 { return $0.1 > $1.1 }
                return ($0.0.nom ?? "", $0.0.uid) < ($1.0.nom ?? "", $1.0.uid)
            }
            .map(\.0)
    }

    // MARK: Copie locale et téléchargement

    /// Lit et construit l'index gardé dans Caches ; `nil` s'il manque ou est illisible.
    @concurrent
    private static func copieLocale() async -> Installation? {
        guard let d: ListeDossiers = lireCache("dossiers-v2"), let a: ListeActeurs = lireCache("acteurs-v2") else { return nil }
        return Installation(d, a)
    }

    /// Télécharge les deux index. Rend `nil` si leurs versions sont celles déjà installées ;
    /// sinon garde la copie locale puis rend l'index construit.
    @concurrent
    private static func telecharger(installees: (dossiers: String, acteurs: String)?) async throws -> Installation? {
        async let d: ListeDossiers = API.lire("api/search-index/dossiers")
        async let a: ListeActeurs = API.lire("api/search-index/acteurs")
        let (ld, la) = try await (d, a)
        if let installees, installees.dossiers == ld.version, installees.acteurs == la.version { return nil }
        ecrireCache("dossiers-v2", ld)
        ecrireCache("acteurs-v2", la)
        return Installation(ld, la)
    }

    /// Le suffixe `-v2` des noms change quand un champ s'ajoute aux métadonnées : une copie
    /// plus ancienne serait sinon gardée tant que la version du serveur ne bouge pas.
    private nonisolated static func fichier(_ nom: String) -> URL {
        URL.cachesDirectory.appending(path: "index-\(nom).json")
    }

    private nonisolated static func lireCache<T: Decodable>(_ nom: String) -> T? {
        guard let data = try? Data(contentsOf: fichier(nom)) else { return nil }
        return try? API.decodeur.decode(T.self, from: data)
    }

    private nonisolated static func ecrireCache<T: Encodable>(_ nom: String, _ valeur: T) {
        let e = JSONEncoder()
        e.keyEncodingStrategy = .convertToSnakeCase
        try? e.encode(valeur).write(to: fichier(nom), options: .atomic)
    }
}

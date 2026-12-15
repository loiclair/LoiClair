// « Mes suivis » : la liste vit sur l'appareil (fichier JSON dans Application Support) et
// part en entier au serveur, avec le jeton APNs, à chaque changement (`PUT
// /api/alertes/appareil`, D-396). Un envoi raté (serveur saturé ou injoignable) est retenté
// après 1 puis 5 minutes tant que l'app tourne, puis au retour de l'app au premier plan :
// l'état complet rattrape tout, jamais un delta perdu. L'état part aussi au
// moins une fois par semaine (battement) : le serveur efface l'appareil dont le dernier
// envoi a plus de six mois.
// Possédé par `LoiClairApp`, lu par les fiches (bouton Suivre), `SuivisView` et les réglages.

import Foundation
import Observation
import UIKit
import UserNotifications

/// Liste des suivis et état d'envoi au serveur. Persisté dans `suivis.json` ; lu par les
/// vues via l'environnement.
@MainActor
@Observable
final class SuivisStore {
    private(set) var suivis: [Suivi] = []
    /// Jeton APNs de l'appareil en hexadécimal, connu après l'autorisation des notifications.
    private(set) var jeton: String?
    private(set) var notificationsRefusees = false

    @ObservationIgnored private var aEnvoyer = false
    /// Langue du dernier envoi réussi : les alertes partent dans celle-là, donc un changement
    /// de langue du téléphone renvoie l'état même sans changement de suivis.
    @ObservationIgnored private var langueEnvoyee: Langue?
    /// Jour du dernier envoi réussi, pour le battement hebdomadaire.
    @ObservationIgnored private var dernierEnvoi: Date?
    @ObservationIgnored private var envoiEnCours: Task<Void, Never>?
    /// Nouvel essai programmé après un envoi raté, et délais des essais successifs (secondes).
    @ObservationIgnored private var relance: Task<Void, Never>?
    @ObservationIgnored private var essaisRates = 0
    private static let delaisRelance: [Int] = [60, 300]
    /// Vrai pendant « Tout effacer » : plus aucun envoi ne part tant que l'effacement dure.
    @ObservationIgnored private var effacementEnCours = false

    /// Délai au-delà duquel l'état est renvoyé même sans changement.
    private static let delaiBattement: TimeInterval = 7 * 24 * 3600

    private struct Etat: Codable {
        var suivis: [Suivi]
        var jeton: String?
        var aEnvoyer: Bool
        var langueEnvoyee: Langue?
        /// Absent des fichiers écrits avant le battement : renvoie l'état une fois.
        var dernierEnvoi: Date?
    }

    private static var fichier: URL {
        URL.applicationSupportDirectory.appending(path: "suivis.json")
    }

    init() {
        if let data = try? Data(contentsOf: Self.fichier), let e = try? JSONDecoder().decode(Etat.self, from: data) {
            suivis = e.suivis
            jeton = e.jeton
            aEnvoyer = e.aEnvoyer
            langueEnvoyee = e.langueEnvoyee
            dernierEnvoi = e.dernierEnvoi
        }
    }

    func suivi(type: TypeSujet, uid: String) -> Suivi? {
        suivis.first { $0.type == type && $0.uid == uid }
    }

    /// Ajoute ou met à jour un suivi ; aucune catégorie revient à ne plus suivre.
    func enregistrer(_ s: Suivi) {
        if s.categories.isEmpty {
            retirer(type: s.type, uid: s.uid)
            return
        }
        if let i = suivis.firstIndex(where: { $0.id == s.id }) { suivis[i] = s } else { suivis.append(s) }
        changer()
        Task { await demanderNotifications() }
    }

    func retirer(type: TypeSujet, uid: String) {
        suivis.removeAll { $0.type == type && $0.uid == uid }
        changer()
    }

    private func changer() {
        aEnvoyer = true
        sauver()
        synchroniser()
    }

    /// Reçoit le jeton de l'appareil (`AppDelegate`), et renvoie l'état s'il a changé.
    func recevoirJeton(_ data: Data) {
        let hex = data.map { String(format: "%02x", $0) }.joined()
        guard hex != jeton else { return }
        jeton = hex
        aEnvoyer = true
        sauver()
        synchroniser()
    }

    /// Envoie l'état complet si un changement attend : suivis, jeton, langue changée, ou dernier
    /// envoi vieux de plus de sept jours. Sans jeton, attend le jeton. Si suivis, jeton ou
    /// langue changent pendant l'envoi, `aEnvoyer` reste levé et un nouvel envoi repart à la
    /// fin du premier. Appelée à chaque changement et au retour de l'app au premier plan.
    func synchroniser() {
        guard !effacementEnCours else { return }
        let langue = Langue.courante
        if langueEnvoyee != langue { aEnvoyer = true }
        if jeton != nil, dernierEnvoi.map({ Date.now.timeIntervalSince($0) > Self.delaiBattement }) ?? true {
            aEnvoyer = true
        }
        guard aEnvoyer, let jeton, envoiEnCours == nil else { return }
        let suivis = self.suivis
        envoiEnCours = Task {
            var reussi = false
            do {
                try await API.envoyerSuivis(jeton: jeton, langue: langue, suivis: suivis)
                // Un effacement a annulé l'envoi : il repart de zéro, rien ne s'écrit.
                guard !Task.isCancelled else { envoiEnCours = nil; return }
                reussi = true
                essaisRates = 0
                relance?.cancel()
                langueEnvoyee = langue
                dernierEnvoi = Calendar.current.startOfDay(for: .now)
                if suivis == self.suivis, jeton == self.jeton, langue == Langue.courante { aEnvoyer = false }
                sauver()
            } catch {
                // Retenu : rejoué après 1 puis 5 minutes, puis au prochain changement ou au
                // retour au premier plan. Une tâche suspendue avec l'app reprend à son retour.
                if !Task.isCancelled { programmerRelance() }
            }
            envoiEnCours = nil
            if reussi, aEnvoyer { synchroniser() }
        }
    }

    /// Programme le prochain essai après un envoi raté, tant qu'il reste un délai dans
    /// `delaisRelance` ; au-delà, l'envoi attend un changement ou le retour au premier plan.
    private func programmerRelance() {
        guard essaisRates < Self.delaisRelance.count else { return }
        let delai = Self.delaisRelance[essaisRates]
        essaisRates += 1
        relance?.cancel()
        relance = Task {
            try? await Task.sleep(for: .seconds(delai))
            guard !Task.isCancelled else { return }
            synchroniser()
        }
    }

    /// Demande l'autorisation des notifications si elle n'a jamais été demandée, puis
    /// inscrit l'appareil auprès d'APNs (le jeton arrive dans `AppDelegate`).
    func demanderNotifications() async {
        let centre = UNUserNotificationCenter.current()
        let reglages = await centre.notificationSettings()
        switch reglages.authorizationStatus {
        case .notDetermined:
            let ok = (try? await centre.requestAuthorization(options: [.alert, .sound, .badge])) ?? false
            notificationsRefusees = !ok
            if ok { UIApplication.shared.registerForRemoteNotifications() }
        case .denied:
            notificationsRefusees = true
        default:
            notificationsRefusees = false
            UIApplication.shared.registerForRemoteNotifications()
        }
    }

    /// « Tout effacer » : arrête l'envoi en cours et attend sa fin, bloque tout nouvel envoi,
    /// efface l'appareil côté serveur, puis tout sur l'appareil. Lève si le serveur n'a pas pu
    /// effacer (l'état local reste intact et les envois reprennent), pour que l'écran le dise
    /// au lieu de faire croire à un effacement.
    func toutEffacer() async throws {
        guard !effacementEnCours else { return }
        effacementEnCours = true
        relance?.cancel()
        envoiEnCours?.cancel()
        await envoiEnCours?.value
        do {
            if let jeton { try await API.effacer(jeton: jeton) }
        } catch {
            effacementEnCours = false
            synchroniser()
            throw error
        }
        suivis = []
        jeton = nil
        aEnvoyer = false
        langueEnvoyee = nil
        dernierEnvoi = nil
        try? FileManager.default.removeItem(at: Self.fichier)
        // Les élus retenus par code postal disent où habite le lecteur : ils partent aussi.
        UserDefaults.standard.removeObject(forKey: MesElusMemoire.cle)
        UIApplication.shared.unregisterForRemoteNotifications()
        effacementEnCours = false
    }

    private func sauver() {
        let e = Etat(suivis: suivis, jeton: jeton, aEnvoyer: aEnvoyer, langueEnvoyee: langueEnvoyee,
                dernierEnvoi: dernierEnvoi)
        try? FileManager.default.createDirectory(at: URL.applicationSupportDirectory, withIntermediateDirectories: true)
        try? JSONEncoder().encode(e).write(to: Self.fichier, options: [.atomic, .completeFileProtection])
    }
}

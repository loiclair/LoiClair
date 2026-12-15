// Point d'entrée de l'app LoiClair (LOI-138) : les quatre onglets (Textes, Élus, Mes suivis
// et Recherche), l'accueil du premier lancement, le relais du jeton APNs vers `SuivisStore`, et
// l'ouverture de l'onglet « Mes suivis » (sur la fiche du sujet, s'il est seul) quand on touche
// une alerte.

import OSLog
import UserNotifications
import SwiftUI
import UIKit

/// Reçoit le jeton APNs, que seule une méthode de délégué d'application fournit, et les
/// alertes touchées, qu'il relaie à `LoiClairApp` par `surOuverture`.
final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    var surJeton: ((Data) -> Void)?
    /// Reçoit la fiche à ouvrir (`nil` : seulement l'onglet « Mes suivis »). Posé par la vue
    /// racine ; une alerte touchée avant, au lancement à froid, attend dans `ouvertureEnAttente`.
    var surOuverture: ((RouteFiche?) -> Void)? {
        didSet {
            guard let surOuverture, let attente = ouvertureEnAttente else { return }
            ouvertureEnAttente = nil
            surOuverture(attente)
        }
    }
    /// Double optionnel : `nil` rien n'attend ; `.some(nil)` « Mes suivis » ; `.some(route)` une fiche.
    private var ouvertureEnAttente: RouteFiche??

    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        // Sans délégué, iOS n'affiche rien quand l'app est au premier plan.
        UNUserNotificationCenter.current().delegate = self
        return true
    }

    /// Alerte reçue app ouverte : bannière et son, comme app fermée.
    func userNotificationCenter(_ center: UNUserNotificationCenter,
                                willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .list, .sound]
    }

    /// Alerte touchée : la passe de nuit met `sujet` ({type, uid}) quand l'alerte ne porte que
    /// sur un texte ou un élu (`/api/alertes/envoyer`) ; sans lui, « Mes suivis » suffit.
    func userNotificationCenter(_ center: UNUserNotificationCenter,
                                didReceive response: UNNotificationResponse) async {
        let sujet = response.notification.request.content.userInfo["sujet"] as? [String: String]
        let route: RouteFiche? = switch (sujet?["type"], sujet?["uid"]) {
        case ("dossier", let uid?): .dossier(uid)
        case ("elu", let uid?): .elu(uid)
        default: nil
        }
        if let surOuverture { surOuverture(route) } else { ouvertureEnAttente = .some(route) }
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        surJeton?(deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        // Identifiant d'app sans Push, réseau absent : l'app reste utilisable sans alertes.
        // La cause part au journal système (`log show --predicate 'subsystem == "fr.loiclair.ios"'`).
        Logger(subsystem: "fr.loiclair.ios", category: "apns")
            .error("Enregistrement APNs refusé : \(error.localizedDescription, privacy: .public)")
    }
}

@main
struct LoiClairApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegue
    @State private var index = IndexRecherche()
    @State private var suivis = SuivisStore()
    @AppStorage("premierLancementFait") private var premierLancementFait = false
    @Environment(\.scenePhase) private var phase
    @State private var onglet = Onglet.textes
    /// Pile de « Mes suivis », pilotée ici pour qu'une alerte touchée y ouvre une fiche.
    @State private var cheminSuivis: [RouteFiche] = []

    /// Onglets de la barre, pour la sélection programmée.
    enum Onglet: Hashable { case textes, elus, recherche, suivis }

    var body: some Scene {
        WindowGroup {
            TabView(selection: $onglet) {
                Tab("Textes", systemImage: "doc.text", value: .textes) {
                    TextesView(index: index)
                }
                Tab("Élus", systemImage: "person.2", value: .elus) {
                    ElusView(index: index)
                }
                Tab("Mes suivis", systemImage: "bell", value: .suivis) {
                    SuivisView(index: index, chemin: $cheminSuivis)
                }
                // Rôle « recherche » : la loupe à part des autres onglets.
                Tab("Recherche", systemImage: "magnifyingglass", value: .recherche, role: .search) {
                    RechercheView(index: index)
                }
            }
            .environment(suivis)
            .fullScreenCover(isPresented: Binding(get: { !premierLancementFait }, set: { premierLancementFait = !$0 })) {
                PremierLancementView { premierLancementFait = true }
                    .environment(suivis)
            }
            .task {
                delegue.surJeton = { [suivis] data in suivis.recevoirJeton(data) }
                delegue.surOuverture = { route in
                    onglet = .suivis
                    cheminSuivis = route.map { [$0] } ?? []
                }
                // Le jeton peut changer d'une installation à l'autre : on le redemande à chaque
                // lancement quand le lecteur suit déjà quelque chose.
                if !suivis.suivis.isEmpty { await suivis.demanderNotifications() }
                await index.charger()
            }
            .onChange(of: phase) { _, nouvelle in
                guard nouvelle == .active else { return }
                suivis.synchroniser()
                // Une autorisation accordée dans Réglages lève l'avertissement et inscrit l'appareil à APNs.
                if !suivis.suivis.isEmpty { Task { await suivis.demanderNotifications() } }
            }
        }
    }
}

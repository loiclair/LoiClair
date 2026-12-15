// Ce que partagent les onglets qui listent des textes et des élus : les destinations des
// lignes et l'affichage tant que l'index n'est pas arrivé. Utilisé par `TextesView`,
// `ElusView`, `RechercheView` et `SuivisView`.

import SwiftUI

extension View {
    /// Ouvre la fiche d'un texte ou d'un élu, ou les Réglages, depuis un
    /// `NavigationLink(value: RouteFiche)`.
    func destinationsFiches() -> some View {
        navigationDestination(for: RouteFiche.self) { route in
            switch route {
            case .dossier(let uid): DossierView(uid: uid)
            case .elu(let uid): EluView(uid: uid)
            case .reglages: ReglagesView()
            }
        }
    }
}

/// Lignes d'une `List` tant que l'index manque : attente, ou échec avec « Réessayer ».
struct AttenteIndex: View {
    let index: IndexRecherche

    var body: some View {
        if index.etat == .erreur {
            ContentUnavailableView {
                Label("Index indisponible", systemImage: "wifi.exclamationmark")
            } description: {
                Text("Vérifiez votre connexion, puis réessayez.")
            } actions: {
                Button("Réessayer") { Task { await index.charger() } }
            }
            .listRowSeparator(.hidden)
        } else {
            ProgressView()
                .frame(maxWidth: .infinity)
                .listRowSeparator(.hidden)
        }
    }
}

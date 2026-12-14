// Feuille « Suivre » : le lecteur choisit de quoi il veut être alerté pour ce dossier ou
// cet élu (catégories cochées par défaut selon `Categorie.parDefaut`). Enregistre dans
// `SuivisStore`, qui envoie l'état au serveur et demande l'autorisation des notifications.

import SwiftUI

/// Feuille de choix des catégories d'alerte pour un sujet. Présentée par `DossierView` et
/// `EluView` (`type`, `uid`, `titre` du sujet).
struct SuivreSheet: View {
    let type: TypeSujet
    let uid: String
    let titre: String
    @Environment(SuivisStore.self) private var suivis
    @Environment(\.dismiss) private var fermer
    @State private var choisies: Set<Categorie> = []

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    ForEach(Categorie.toutes(pour: type)) { c in
                        Toggle(isOn: Binding(
                            get: { choisies.contains(c) },
                            set: { if $0 { choisies.insert(c) } else { choisies.remove(c) } }
                        )) {
                            Text(c.libelle)
                        }
                    }
                } header: {
                    Text(titre).textCase(nil).lineLimit(2)
                } footer: {
                    Text("Une seule notification par nuit, qui regroupe tout ce qui a bougé. Le serveur ne relie vos suivis qu'à un identifiant de notification anonyme, sans compte ni email.")
                }
                if suivis.suivi(type: type, uid: uid) != nil {
                    Section {
                        Button("Ne plus suivre", role: .destructive) {
                            suivis.retirer(type: type, uid: uid)
                            fermer()
                        }
                    }
                }
            }
            .navigationTitle("Suivre")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Annuler", role: .cancel) { fermer() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Enregistrer") {
                        suivis.enregistrer(Suivi(type: type, uid: uid, titre: titre, categories: choisies))
                        fermer()
                    }
                    .disabled(choisies.isEmpty)
                }
            }
        }
        .onAppear {
            choisies = suivis.suivi(type: type, uid: uid)?.categories ?? Categorie.parDefaut(pour: type)
        }
    }
}

// Écran Réglages, ouvert par la roue dentée de « Mes suivis » (quatre boutons au plus dans la
// barre du bas) : ce que l'app garde et envoie, « Tout effacer » (D-396 : efface
// l'appareil côté serveur, puis tout sur le téléphone), politique de confidentialité.

import SwiftUI

/// Réglages : texte sur les données gardées, « Tout effacer » avec confirmation et
/// message d'échec, liens vers le site. Poussé dans la pile de `SuivisView`.
struct ReglagesView: View {
    @Environment(SuivisStore.self) private var suivis
    @State private var confirmer = false
    @State private var echec = false
    @State private var efface = false
    /// Élus retenus par code postal : eux seuls suffisent à avoir quelque chose à effacer.
    @AppStorage(MesElusMemoire.cle) private var memoire = ""

    var body: some View {
        Form {
            Section {
                Text("LoiClair ne demande aucun compte : pour les alertes, le serveur garde seulement un identifiant de notification anonyme, la liste de vos suivis et le jour du dernier échange avec l'app (au plus une fois par semaine), sans adresse email, adresse IP ni heure. Il efface l'appareil après six mois sans ouverture de l'app.")
                    .font(.callout)
            } header: {
                Text("Vos données")
            }
            Section {
                Button("Tout effacer", role: .destructive) { confirmer = true }
                    .disabled(suivis.suivis.isEmpty && suivis.jeton == nil && memoire.isEmpty)
            } footer: {
                if efface { Text("Tout a été effacé, ici et sur le serveur.") }
            }
            Section {
                Link("Politique de confidentialité", destination: API.base.appending(path: "\(Langue.courante.rawValue)/confidentialite"))
                Link("loiclair.fr", destination: API.base.appending(path: Langue.courante.rawValue))
            }
        }
        .navigationTitle("Réglages")
        .confirmationDialog("Effacer vos suivis et vos alertes, ici et sur le serveur ?", isPresented: $confirmer, titleVisibility: .visible) {
            Button("Tout effacer", role: .destructive) {
                Task {
                    do {
                        try await suivis.toutEffacer()
                        efface = true
                    } catch {
                        echec = true
                    }
                }
            }
        }
        .alert("Effacement impossible", isPresented: $echec) {
            Button("OK", role: .cancel) {}
        } message: {
            Text("Le serveur n'a pas répondu. Rien n'a été effacé ; réessayez quand vous serez connecté.")
        }
    }
}

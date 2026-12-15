// Onglet « Mes suivis » : la liste gardée sur l'appareil, qui mène aux fiches. Balayer
// une ligne ne suit plus le sujet. La roue dentée ouvre les Réglages. Avertit quand les
// notifications sont refusées.

import SwiftUI

/// Onglet « Mes suivis » : liste des élus et des textes suivis, lue dans `SuivisStore`.
/// Racine d'un onglet de `LoiClairApp` ; `index` donne les titres de dossiers à jour.
struct SuivisView: View {
    /// Sert au titre d'un dossier dans la langue du téléphone : celui rangé dans le suivi est
    /// figé dans la langue du moment où il a été suivi.
    let index: IndexRecherche
    /// Pile de navigation, tenue par `LoiClairApp` pour ouvrir une fiche depuis une alerte.
    @Binding var chemin: [RouteFiche]
    @Environment(SuivisStore.self) private var suivis
    @Environment(\.openURL) private var ouvrir

    var body: some View {
        NavigationStack(path: $chemin) {
            List {
                if suivis.notificationsRefusees {
                    Section {
                        Button("Les notifications sont coupées : les autoriser dans Réglages") {
                            if let u = URL(string: UIApplication.openNotificationSettingsURLString) { ouvrir(u) }
                        }
                    }
                }
                let dossiers = suivis.suivis.filter { $0.type == .dossier }
                let elus = suivis.suivis.filter { $0.type == .elu }
                if !elus.isEmpty {
                    Section("Élus") { lignes(elus) }
                }
                if !dossiers.isEmpty {
                    Section("Textes") { lignes(dossiers) }
                }
            }
            .overlay {
                if suivis.suivis.isEmpty {
                    ContentUnavailableView("Aucun suivi", systemImage: "bell.slash",
                                           description: Text("Ouvrez la fiche d'un texte ou d'un élu, puis touchez la cloche."))
                }
            }
            .navigationTitle("Mes suivis")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    NavigationLink(value: RouteFiche.reglages) {
                        Label("Réglages", systemImage: "gearshape")
                    }
                }
            }
            .destinationsFiches()
        }
    }

    private func titre(de s: Suivi) -> String {
        guard s.type == .dossier, let meta = index.dossiers[s.uid] else { return s.titre }
        return meta.titre(en: .courante)
    }

    private func lignes(_ liste: [Suivi]) -> some View {
        ForEach(liste) { s in
            NavigationLink(value: s.type == .dossier ? RouteFiche.dossier(s.uid) : RouteFiche.elu(s.uid)) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(titre(de: s)).lineLimit(2)
                    Text("^[\(s.categories.count) catégorie d'alerte](inflect: true)").font(.footnote).foregroundStyle(.secondary)
                }
            }
            .swipeActions {
                Button("Ne plus suivre", role: .destructive) { suivis.retirer(type: s.type, uid: s.uid) }
            }
        }
    }
}

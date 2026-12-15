// Rangée de filtres des listes Textes et Élus : pastilles qui défilent, menus à choix
// multiples (jamais une modale, D-210) et « Tout effacer ». Utilisée par `TextesView` et
// `ElusView`.

import SwiftUI

/// Une valeur d'un menu de filtre, avec le nombre de résultats qu'elle donnerait.
nonisolated struct OptionFiltre<Valeur: Hashable & Sendable>: Identifiable, Equatable, Sendable {
    let valeur: Valeur
    let libelle: String
    var nombre: Int?
    var id: Valeur { valeur }
}

extension Set {
    /// Présence d'un élément, pour lier un `Toggle` à un ensemble.
    subscript(contient element: Element) -> Bool {
        get { contains(element) }
        set { if newValue { insert(element) } else { remove(element) } }
    }
}

/// Rangée horizontale des filtres ; `effacer` est nil quand rien n'est posé.
struct BarreFiltres<Contenu: View>: View {
    let effacer: (() -> Void)?
    @ViewBuilder let contenu: Contenu

    var body: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                contenu
                if let effacer {
                    Button(LocalizedStringResource("filtres.toutEffacer", defaultValue: "Tout effacer"), action: effacer).font(.subheadline)
                }
            }
            .buttonStyle(.bordered)
            .buttonBorderShape(.capsule)
            .padding(.horizontal)
        }
        .scrollIndicators(.hidden)
        .listRowInsets(EdgeInsets())
        .listRowSeparator(.hidden)
    }
}

/// Menu à cocher : la pastille porte le nom du filtre et le nombre de valeurs cochées.
struct MenuFiltre<Valeur: Hashable & Sendable>: View {
    let titre: LocalizedStringResource
    let options: [OptionFiltre<Valeur>]
    @Binding var selection: Set<Valeur>

    var body: some View {
        Menu {
            ForEach(options) { o in
                Toggle(isOn: $selection[contient: o.valeur]) {
                    if let n = o.nombre {
                        Text(verbatim: "\(o.libelle) (\(n))")
                    } else {
                        Text(verbatim: o.libelle)
                    }
                }
            }
        } label: {
            HStack(spacing: 4) {
                Text(titre)
                if !selection.isEmpty { Text(selection.count, format: .number).monospacedDigit() }
                Image(systemName: "chevron.down").imageScale(.small)
            }
            .font(.subheadline)
        }
        .menuActionDismissBehavior(.disabled)
        .menuOrder(.fixed)
        .tint(selection.isEmpty ? Color.primary : Color.accentColor)
    }
}

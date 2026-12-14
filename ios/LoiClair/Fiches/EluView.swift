// Fiche d'un élu : portrait officiel (un lien vers le site de sa chambre, jamais une copie ;
// initiales quand il manque), groupe, circonscription, derniers votes, bouton Suivre.
// Données : `GET /api/app/v1/elus/[uid]`.

import SwiftUI

/// Écran d'un élu : charge la fiche par `uid`, affiche `ContenuElu` ou l'erreur avec
/// « Réessayer », et ouvre `SuivreSheet`. Atteint depuis la recherche et « Mes suivis ».
struct EluView: View {
    let uid: String
    @State private var fiche: EluFiche?
    @State private var erreur = false
    @State private var feuilleSuivre = false
    @Environment(SuivisStore.self) private var suivis

    var body: some View {
        Group {
            if let fiche {
                ContenuElu(fiche: fiche)
            } else if erreur {
                ContentUnavailableView {
                    Label("Fiche indisponible", systemImage: "wifi.exclamationmark")
                } actions: {
                    Button("Réessayer") { Task { await charger() } }
                }
            } else {
                ProgressView()
            }
        }
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if fiche != nil {
                ToolbarItem(placement: .topBarTrailing) {
                    BoutonSuivre(suivi: suivis.suivi(type: .elu, uid: uid) != nil) { feuilleSuivre = true }
                }
            }
        }
        .sheet(isPresented: $feuilleSuivre) {
            if let fiche {
                SuivreSheet(type: .elu, uid: uid, titre: fiche.nomComplet)
            }
        }
        .task { await charger() }
    }

    private func charger() async {
        erreur = false
        do { fiche = try await API.fiche(elu: uid, langue: .courante) } catch { erreur = true }
    }
}

/// Corps de la fiche d'un élu : portrait, groupe, circonscription, derniers votes.
private struct ContenuElu: View {
    let fiche: EluFiche

    var body: some View {
        List {
            Section {
                HStack(spacing: 16) {
                    Portrait(url: fiche.photo, initiales: initiales)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(fiche.nomComplet).font(.title3.weight(.semibold))
                        if let g = fiche.groupe?.libelle { Text(g).font(.subheadline) }
                        if let lieu { Text(lieu).font(.footnote).foregroundStyle(.secondary) }
                        if !fiche.enExercice { Text("Ancien parlementaire").font(.footnote).foregroundStyle(.secondary) }
                    }
                }
            }
            Section {
                if fiche.votes.isEmpty {
                    Text("Aucun vote nominatif publié sur son mandat en cours.").foregroundStyle(.secondary)
                }
                ForEach(fiche.votes) { v in
                    VStack(alignment: .leading, spacing: 4) {
                        Text(v.objet ?? v.scrutinUid).lineLimit(3)
                        HStack {
                            Text(Position(code: v.position).libelle).foregroundStyle(Position(code: v.position).couleur)
                            Spacer()
                            if let d = DateServeur.affichee(v.date) { Text(d).foregroundStyle(.secondary) }
                        }
                        .font(.footnote)
                    }
                }
            } header: {
                Text("Derniers votes")
            } footer: {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Scrutins publics, dont le détail nom par nom est publié, du plus récent au plus ancien.")
                    if fiche.votes.contains(where: { $0.objetTraduit == true }) {
                        Label("Intitulés traduits par IA", systemImage: "sparkles")
                    }
                }
            }
            Section {
                Link(destination: fiche.url) { Label("Voir sur loiclair.fr", systemImage: "safari") }
            }
        }
    }

    private var initiales: String {
        [fiche.prenom, fiche.nom].compactMap { $0?.first.map(String.init) }.joined()
    }

    /// Département, suivi de la circonscription pour un député (« 1ʳᵉ » ou « 2ᵉ »).
    private var lieu: String? {
        guard let d = fiche.departement else { return nil }
        if let c = fiche.numCirco, fiche.chambre == "assemblee" {
            // Le français écrit « 1ʳᵉ » mais « 2ᵉ » : deux clés plutôt qu'un suffixe calculé.
            return c == "1" ? String(localized: "\(d), 1ʳᵉ circonscription") : String(localized: "\(d), \(c)ᵉ circonscription")
        }
        return d
    }
}

/// Position d'un élu sur un scrutin (codes de `CodePosition` côté serveur).
private struct Position {
    let code: String

    var libelle: LocalizedStringResource {
        switch code {
        case "pour": "Pour"
        case "contre": "Contre"
        case "abstention": "Abstention"
        case "non_votant": "Non-votant"
        case "fonction_institutionnelle": "Institutionnel"
        // Motion de censure : seules les voix pour sont recensées (article 49).
        case "non_recense": "Non recensé"
        // Jamais « absent » (D-117) : la chambre n'a enregistré aucune position à son nom.
        default: "Aucun vote"
        }
    }

    var couleur: Color {
        switch code {
        case "pour": Color(red: 0x27 / 255, green: 0xAE / 255, blue: 0x60 / 255)
        case "contre": Color(red: 0xE7 / 255, green: 0x4C / 255, blue: 0x3C / 255)
        default: .secondary
        }
    }
}

/// Portrait officiel chargé chez la chambre, ou les initiales en repli.
private struct Portrait: View {
    let url: URL?
    let initiales: String

    var body: some View {
        AsyncImage(url: url) { phase in
            if let image = phase.image {
                image.resizable().scaledToFill()
            } else {
                Text(initiales).font(.title2.weight(.semibold)).foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(.fill.tertiary)
            }
        }
        .frame(width: 72, height: 72)
        .clipShape(.circle)
        .accessibilityHidden(true)
    }
}

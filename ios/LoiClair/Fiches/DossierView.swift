// Fiche d'un dossier : titre, statut, résumé IA déjà rangé (mention IA, D-002), parcours,
// votes sur l'ensemble, bouton Suivre, lien vers la fiche complète sur loiclair.fr.
// Données : `GET /api/app/v1/dossiers/[uid]`.

import SwiftUI

/// Écran d'un dossier : charge la fiche par `uid`, affiche `Contenu` ou l'erreur avec
/// « Réessayer », et ouvre `SuivreSheet`. Atteint depuis la recherche, l'onglet Textes et « Mes suivis ».
struct DossierView: View {
    let uid: String
    @State private var fiche: DossierFiche?
    @State private var erreur = false
    @State private var feuilleSuivre = false
    @Environment(SuivisStore.self) private var suivis

    var body: some View {
        Group {
            if let fiche {
                Contenu(fiche: fiche)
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
                    BoutonSuivre(suivi: suivis.suivi(type: .dossier, uid: uid) != nil) { feuilleSuivre = true }
                }
            }
        }
        .sheet(isPresented: $feuilleSuivre) {
            if let fiche {
                SuivreSheet(type: .dossier, uid: uid, titre: fiche.titre)
            }
        }
        .task { await charger() }
    }

    private func charger() async {
        erreur = false
        do { fiche = try await API.fiche(dossier: uid, langue: .courante) } catch { erreur = true }
    }
}

/// Corps de la fiche d'un dossier : titre, résumé IA, parcours, votes, lien vers le site.
private struct Contenu: View {
    let fiche: DossierFiche

    var body: some View {
        List {
            Section {
                VStack(alignment: .leading, spacing: 8) {
                    Text(fiche.titre).font(.title3.weight(.semibold))
                    if fiche.titreTraduit {
                        Label("Titre traduit par IA", systemImage: "sparkles").font(.caption).foregroundStyle(.secondary)
                    }
                    Text(fiche.statutLibelle).font(.subheadline).foregroundStyle(.tint)
                }
            }
            if let r = fiche.resume {
                Section {
                    Text(r.objectif)
                    ForEach(r.mesures, id: \.self) { m in
                        Label(m, systemImage: "checkmark.circle").labelStyle(.titleAndIcon)
                    }
                    if !r.aRetenir.isEmpty { Text(r.aRetenir).italic() }
                } header: {
                    Text("Résumé")
                } footer: {
                    Text("Résumé généré par IA à partir du texte officiel. Il peut contenir des erreurs : le texte officiel fait foi.")
                }
            } else {
                Section("Résumé") {
                    Link(destination: fiche.url) {
                        Label("Lire le résumé sur loiclair.fr", systemImage: "safari")
                    }
                }
            }
            Section("Parcours") {
                ForEach(fiche.parcours) { e in
                    HStack(alignment: .firstTextBaseline) {
                        Image(systemName: e.faite ? "checkmark.circle.fill" : "circle")
                            .foregroundStyle(e.faite ? AnyShapeStyle(.tint) : AnyShapeStyle(.tertiary))
                        Text(e.libelle)
                        Spacer()
                        if let d = DateServeur.affichee(e.date) { Text(d).font(.footnote).foregroundStyle(.secondary) }
                    }
                }
            }
            if !fiche.votes.isEmpty {
                Section("Votes sur l'ensemble") {
                    ForEach(fiche.votes) { v in
                        Link(destination: v.url) { LigneVote(vote: v) }
                            .foregroundStyle(.primary)
                    }
                }
            }
            Section {
                Link(destination: fiche.url) {
                    Label("Voir sur loiclair.fr", systemImage: "safari")
                }
            }
        }
    }
}

/// Ligne d'un vote sur l'ensemble : étape, résultat, date et décompte des voix.
private struct LigneVote: View {
    let vote: DossierFiche.Vote

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if let e = vote.etape { Text(e).font(.subheadline.weight(.medium)) }
            HStack {
                if let r = vote.resultat { Text(r) }
                Spacer()
                if let d = DateServeur.affichee(vote.date) { Text(d).foregroundStyle(.secondary) }
            }
            .font(.footnote)
            HStack(spacing: 12) {
                Text("Pour \(vote.pour ?? 0)").foregroundStyle(Color(red: 0x27 / 255, green: 0xAE / 255, blue: 0x60 / 255))
                Text("Contre \(vote.contre ?? 0)").foregroundStyle(Color(red: 0xE7 / 255, green: 0x4C / 255, blue: 0x3C / 255))
                Text("Abstention \(vote.abstentions ?? 0)").foregroundStyle(.secondary)
            }
            .font(.footnote.monospacedDigit())
        }
    }
}

/// Bouton de la barre d'outils : cloche pleine quand le sujet est suivi.
struct BoutonSuivre: View {
    let suivi: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Label(suivi ? "Suivi" : "Suivre", systemImage: suivi ? "bell.fill" : "bell")
        }
    }
}

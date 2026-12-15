// Onglet Recherche : textes et élus, cherchés sur l'appareil dans `IndexRecherche`.
// Mène aux fiches `DossierView` et `EluView`.

import SwiftUI

/// Onglet Recherche : champ, portée (textes ou élus) et résultats cherchés dans `index`.
/// Racine d'un onglet de `LoiClairApp`.
struct RechercheView: View {
    let index: IndexRecherche
    @State private var requete = ""
    @State private var portee: Portee = .textes

    enum Portee: Hashable { case textes, elus }

    var body: some View {
        NavigationStack {
            List {
                switch index.etat {
                case .chargement where index.dossiers.isEmpty:
                    ProgressView()
                        .frame(maxWidth: .infinity)
                        .listRowBackground(Color.clear)
                case .erreur:
                    ContentUnavailableView {
                        Label("Index indisponible", systemImage: "wifi.exclamationmark")
                    } description: {
                        Text("Vérifiez votre connexion, puis réessayez.")
                    } actions: {
                        Button("Réessayer") { Task { await index.charger() } }
                    }
                default:
                    Resultats(index: index, requete: requete, portee: portee)
                }
            }
            .listStyle(.plain)
            .navigationTitle("LoiClair")
            // Champ toujours affiché : par défaut, il restait replié sous le titre tant que la liste
            // vide ne défile pas, et l'onglet n'avait plus rien pour chercher (constaté au simulateur).
            .searchable(text: $requete, placement: .navigationBarDrawer(displayMode: .always), prompt: portee == .textes ? Text("Un texte, un mot-clé") : Text("Un nom, un groupe, un département"))
            .searchScopes($portee, activation: .onSearchPresentation) {
                Text("Textes").tag(Portee.textes)
                Text("Élus").tag(Portee.elus)
            }
            .destinationsFiches()
        }
    }
}

/// Destination d'une ligne de résultat ou de « Mes suivis ». `reglages` y figure pour que
/// l'écran soit dans la pile de « Mes suivis » : une alerte touchée le referme.
enum RouteFiche: Hashable {
    case dossier(String)
    case elu(String)
    case reglages
}

/// Liste des résultats (ou message vide) pour la requête et la portée courantes.
private struct Resultats: View {
    let index: IndexRecherche
    let requete: String
    let portee: RechercheView.Portee

    var body: some View {
        let langue = Langue.courante
        if requete.trimmingCharacters(in: .whitespaces).isEmpty {
            ContentUnavailableView("Cherchez un texte ou un élu", systemImage: "text.magnifyingglass",
                                   description: Text("La recherche se fait sur votre téléphone : rien de ce que vous tapez n'est envoyé."))
                .listRowSeparator(.hidden)
        } else if portee == .textes {
            let resultats = index.chercherDossiers(requete)
            if resultats.isEmpty {
                ContentUnavailableView.search(text: requete)
            } else if langue == .en {
                // Une mention pour toute la liste (D-002) : les titres anglais sont traduits par IA.
                Label("Titres traduits par IA", systemImage: "sparkles")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .listRowSeparator(.hidden)
            }
            ForEach(resultats) { d in
                NavigationLink(value: RouteFiche.dossier(d.uid)) {
                    LigneDossier(titre: d.titre(en: langue), auteur: d.initiateurNom)
                }
            }
        } else {
            let resultats = index.chercherActeurs(requete)
            if resultats.isEmpty { ContentUnavailableView.search(text: requete) }
            ForEach(resultats) { a in
                NavigationLink(value: RouteFiche.elu(a.uid)) {
                    LigneElu(nom: a.nomComplet, feminin: a.civ == "Mme", groupe: a.groupeLibelle, departement: a.departementElection,
                             chambre: a.estDeputeActuel ? .assemblee : a.estSenateurActuel ? .senat : nil)
                }
            }
        }
    }
}

/// Ligne d'un dossier dans les résultats : titre et initiateur.
private struct LigneDossier: View {
    let titre: String
    let auteur: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(titre).lineLimit(3)
            if let auteur { Text(auteur).font(.footnote).foregroundStyle(.secondary) }
        }
    }
}

/// Chambre d'un élu en exercice, pour afficher sa fonction.
enum Chambre { case assemblee, senat }

/// Ligne d'un élu : nom, fonction, groupe et département. Utilisée par la recherche.
struct LigneElu: View {
    let nom: String
    let feminin: Bool
    let groupe: String?
    let departement: String?
    let chambre: Chambre?

    private var fonction: LocalizedStringResource? {
        switch chambre {
        case .assemblee: feminin ? "Députée" : "Député"
        case .senat: feminin ? "Sénatrice" : "Sénateur"
        case nil: nil
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(nom)
            HStack(spacing: 6) {
                if let fonction { Text(fonction) }
                if let groupe { Text(groupe).lineLimit(1) }
                if let departement { Text(departement).lineLimit(1) }
            }
            .font(.footnote)
            .foregroundStyle(.secondary)
        }
    }
}

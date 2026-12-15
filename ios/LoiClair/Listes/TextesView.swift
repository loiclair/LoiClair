// Onglet Textes : tous les dossiers, par dernière activité ou date de dépôt, avec les
// filtres de `/dossiers-legislatifs` et un champ de recherche. Tout se calcule sur le
// téléphone à partir d'`IndexRecherche` (règles dans `FiltresTextes`). Racine d'un onglet de
// `LoiClairApp` ; mène à `DossierView`.

import SwiftUI

/// Ce qui détermine les lignes : la liste n'est recalculée que quand l'un change.
private struct Demande: Equatable {
    var requete = ""
    var filtres = FiltresTextes()
    /// `nil` : l'ordre par défaut (pertinence pendant une recherche, activité sinon).
    var tri: TriDossiers?
    var revision = 0

    var recherche: Bool { !requete.trimmingCharacters(in: .whitespaces).isEmpty }
    var triEffectif: TriDossiers {
        if let tri, tri != .pertinence { return tri }
        return recherche ? .pertinence : .activite
    }
}

/// Valeurs proposées par les menus, lues dans l'index.
private struct ChoixTextes: Equatable {
    var statuts: [OptionFiltre<FiltreStatut>] = []
    var ages: [OptionFiltre<TrancheAge>] = []
    var types: [OptionFiltre<String>] = []
    var groupes: [OptionFiltre<String>] = []
    var themes: [OptionFiltre<String>] = []

    init() {}

    init(_ dossiers: [DossierMeta]) {
        statuts = FiltreStatut.allCases.map { OptionFiltre(valeur: $0, libelle: $0.libelle) }
        ages = TrancheAge.allCases.map { OptionFiltre(valeur: $0, libelle: $0.libelle) }
        types = Self.options(dossiers.compactMap(\.procedureLibelle), libelle: Libelles.type)
        groupes = Self.options(dossiers.compactMap(\.initiateurGroupe)) { $0 }
        themes = Self.options(dossiers.flatMap { $0.themes ?? [] }, libelle: Libelles.theme)
    }

    /// Valeurs distinctes, rangées sur le texte affiché.
    private static func options(_ valeurs: [String], libelle: (String) -> String) -> [OptionFiltre<String>] {
        Set(valeurs)
            .map { OptionFiltre(valeur: $0, libelle: libelle($0)) }
            .sorted { $0.libelle.localizedStandardCompare($1.libelle) == .orderedAscending }
    }
}

/// Lignes à afficher et nombres des menus Statut et Ancienneté.
private struct Resultat: Equatable {
    var sections: [SectionDossiers] = []
    var total = 0
    var statuts: [OptionFiltre<FiltreStatut>] = []
    var ages: [OptionFiltre<TrancheAge>] = []
    var reperes = Reperes()
}

/// Onglet Textes : liste, filtres, tri et recherche calculés à partir d'`index`.
/// Racine d'un onglet de `LoiClairApp`.
struct TextesView: View {
    let index: IndexRecherche
    @State private var demande = Demande()
    @State private var choix = ChoixTextes()
    @State private var resultat = Resultat()

    var body: some View {
        NavigationStack {
            List {
                if index.dossiers.isEmpty {
                    AttenteIndex(index: index)
                } else {
                    Section {
                        filtres
                        entete
                    }
                    if resultat.total == 0 {
                        vide
                    }
                    ForEach(resultat.sections) { section in
                        Section {
                            ForEach(section.dossiers) { d in
                                NavigationLink(value: RouteFiche.dossier(d.uid)) {
                                    LigneTexte(dossier: d, parDepot: demande.triEffectif == .depot, reperes: resultat.reperes)
                                }
                            }
                        } header: {
                            if let titre = section.titre { Text(titre) }
                        }
                    }
                }
            }
            .listStyle(.plain)
            .navigationTitle("Textes")
            .searchable(text: $demande.requete, placement: .navigationBarDrawer(displayMode: .always), prompt: Text("Un texte, un mot-clé"))
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) { menuTri }
            }
            .destinationsFiches()
            .onChange(of: index.revision, initial: true) {
                choix = ChoixTextes(index.dossiersParDepot)
                demande.revision = index.revision
                calculer()
            }
            .onChange(of: demande) { calculer() }
        }
    }

    private var filtres: some View {
        BarreFiltres(effacer: demande.filtres.estVide ? nil : { demande.filtres = FiltresTextes() }) {
            MenuFiltre(titre: "Statut", options: resultat.statuts, selection: $demande.filtres.statuts)
            MenuFiltre(titre: "Ancienneté", options: resultat.ages, selection: $demande.filtres.ages)
            MenuFiltre(titre: "Type", options: choix.types, selection: $demande.filtres.types)
            MenuFiltre(titre: "Groupe", options: choix.groupes, selection: $demande.filtres.groupes)
            MenuFiltre(titre: "Thème", options: choix.themes, selection: $demande.filtres.themes)
        }
    }

    private var entete: some View {
        VStack(alignment: .leading, spacing: 4) {
            if demande.filtres.estVide && !demande.recherche {
                Text("Tous les dossiers · \(resultat.total) résultats")
            } else {
                Text("\(resultat.total) résultats")
            }
            // Une seule mention pour toute la liste (D-002) : les titres anglais sont des
            // traductions, que chaque fiche redit.
            if Langue.courante == .en {
                Label("Titres traduits par IA", systemImage: "sparkles")
            }
        }
        .font(.footnote)
        .foregroundStyle(.secondary)
        .listRowSeparator(.hidden)
    }

    private var vide: some View {
        ContentUnavailableView {
            Label(demande.filtres.estVide ? "Aucun résultat" : "Aucun dossier législatif trouvé avec ces filtres.", systemImage: "magnifyingglass")
        } actions: {
            if !demande.filtres.estVide {
                Button(LocalizedStringResource("filtres.toutEffacer", defaultValue: "Tout effacer")) { demande.filtres = FiltresTextes() }
            }
        }
        .listRowSeparator(.hidden)
    }

    private var menuTri: some View {
        Menu {
            // Choisir l'ordre déjà par défaut ne retient rien, comme sur le site : sinon une
            // recherche lancée ensuite resterait triée par activité au lieu de la pertinence.
            Picker("Trier par", selection: Binding(get: { demande.triEffectif }, set: {
                demande.tri = $0 == .activite && !demande.recherche ? nil : $0
            })) {
                if demande.recherche { Text("Pertinence").tag(TriDossiers.pertinence) }
                Text("Dernière activité").tag(TriDossiers.activite)
                Text("Date de dépôt").tag(TriDossiers.depot)
            }
        } label: {
            Label("Trier par", systemImage: "arrow.up.arrow.down")
        }
    }

    /// Filtre, trie et découpe les lignes, et compte chaque statut et chaque tranche d'âge
    /// prise seule, les autres menus restant posés (le nombre qu'un clic donnerait).
    private func calculer() {
        let reperes = Reperes()
        let tri = demande.triEffectif
        var base = tri == .depot ? index.dossiersParDepot : index.dossiersParActivite
        if demande.recherche {
            let trouves = index.chercherDossiers(demande.requete)
            if tri == .pertinence {
                base = trouves
            } else {
                let uids = Set(trouves.map(\.uid))
                base = base.filter { uids.contains($0.uid) }
            }
        }
        let filtres = demande.filtres
        let liste = base.filter { filtres.retient($0, reperes) }
        func nombre(_ f: FiltresTextes) -> Int { base.count { f.retient($0, reperes) } }

        resultat = Resultat(
            sections: SectionDossiers.decouper(liste, tri: tri, reperes),
            total: liste.count,
            statuts: choix.statuts.map { o in
                var f = filtres
                f.statuts = [o.valeur]
                return OptionFiltre(valeur: o.valeur, libelle: o.libelle, nombre: nombre(f))
            },
            ages: choix.ages.map { o in
                var f = filtres
                f.ages = [o.valeur]
                return OptionFiltre(valeur: o.valeur, libelle: o.libelle, nombre: nombre(f))
            },
            reperes: reperes
        )
    }
}

/// Ligne d'un dossier : référence et statut, dernier acte et date (ou date de dépôt), titre,
/// type, initiateur et groupe, et « texte non publié ».
private struct LigneTexte: View {
    let dossier: DossierMeta
    let parDepot: Bool
    let reperes: Reperes

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            VStack(alignment: .leading, spacing: 2) {
                entete
                if let quand { Text(quand) }
            }
            .font(.caption)
            .foregroundStyle(.secondary)
            Text(dossier.titre(en: .courante)).font(.headline)
            if !details.isEmpty {
                Text(details).font(.caption).foregroundStyle(.secondary)
            }
            if !dossier.hasTexte {
                Text("Texte non publié · résumé indisponible").font(.caption).foregroundStyle(.red)
            }
        }
        // Sans cela, la liste coupe les lignes secondaires en gros caractères (constaté au
        // simulateur) au lieu d'agrandir la ligne.
        .fixedSize(horizontal: false, vertical: true)
        .padding(.vertical, 4)
    }

    /// Référence, puce de couleur et statut en un seul texte : il passe à la ligne en gros
    /// caractères au lieu d'être coupé.
    private var entete: Text {
        let puce = Text(verbatim: "●").foregroundStyle(Libelles.couleur(statut: dossier.statutFinal))
        let statut = Libelles.statut(dossier.statutFinal)
        guard let reference else { return Text("\(puce) \(statut)") }
        return Text("\(Text(reference).monospaced()) \(puce) \(statut)")
    }

    private var reference: LocalizedStringResource? {
        guard let n = dossier.numero else { return nil }
        return dossier.chambre == "Sénat" ? "Sénat n° \(n)" : "AN n° \(n)"
    }

    private var quand: String? {
        if parDepot { return date(dossier.dateDepot) }
        guard let brut = dossier.derniereActivite, let jour = date(brut) else { return nil }
        let quand = brut > reperes.aujourdhui ? String(localized: "prévu le \(jour)") : jour
        return [Libelles.acte(dossier.dernierActeCode), quand].compactMap { $0 }.joined(separator: " · ")
    }

    /// « 28 sept. », avec l'année quand elle n'est pas l'année en cours.
    private func date(_ brut: String?) -> String? {
        guard let brut, let d = DateServeur.date(brut) else { return nil }
        let style = Date.FormatStyle.dateTime.day().month(.abbreviated)
        return d.formatted(brut.hasPrefix(reperes.annee) ? style : style.year())
    }

    private var details: String {
        [dossier.procedureLibelle.map { Libelles.type($0).localizedUppercase }, dossier.initiateurNom, dossier.initiateurGroupe]
            .compactMap { $0 }
            .joined(separator: " · ")
    }
}

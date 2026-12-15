// Onglet Élus : députés, sénateurs et ministres par nom, avec les filtres de `/les-elus`
// (Mes élus, chambre, groupe, département), l'index A-Z et un champ de recherche. Tout se
// calcule sur le téléphone à partir d'`IndexRecherche` (règles dans `FiltresElus`). Racine
// d'un onglet de `LoiClairApp` ; mène à `EluView`.

import SwiftUI

/// Ce qui détermine les lignes : la liste n'est recalculée que quand l'un change.
private struct Demande: Equatable {
    var requete = ""
    var filtres = FiltresElus()
    var revision = 0

    var recherche: Bool { !requete.trimmingCharacters(in: .whitespaces).isEmpty }
}

/// Onglet Élus : annuaire, filtres, lettres et recherche calculés à partir d'`index`.
/// Racine d'un onglet de `LoiClairApp`.
struct ElusView: View {
    let index: IndexRecherche
    @State private var demande = Demande()
    @State private var sections: [SectionElus] = []
    @State private var total = 0
    @State private var groupes: [OptionFiltre<String>] = []
    @State private var departements: [OptionFiltre<String>] = []
    @State private var saisieCodePostal = false
    /// Identifiants des élus trouvés par code postal, séparés par des virgules.
    @AppStorage(MesElusMemoire.cle) private var memoire = ""

    var body: some View {
        NavigationStack {
            List {
                if index.acteurs.isEmpty {
                    AttenteIndex(index: index)
                } else {
                    Section {
                        filtres
                        entete
                    }
                    if total == 0 {
                        vide
                    }
                    ForEach(sections) { section in
                        Section {
                            ForEach(section.elus) { a in
                                NavigationLink(value: RouteFiche.elu(a.uid)) { LigneAnnuaire(elu: a) }
                            }
                        } header: {
                            if !section.lettre.isEmpty { Text(verbatim: section.lettre) }
                        }
                        .sectionIndexLabel(section.lettre.isEmpty ? nil : Text(verbatim: section.lettre))
                    }
                }
            }
            .listStyle(.plain)
            .listSectionIndexVisibility(.visible)
            .navigationTitle("Élus")
            .searchable(text: $demande.requete, placement: .navigationBarDrawer(displayMode: .always), prompt: Text("Un nom, un groupe, un département"))
            .destinationsFiches()
            .sheet(isPresented: $saisieCodePostal) {
                // Le filtre se repose à chaque recherche, même si elle redonne les élus déjà
                // retenus (la mémoire ne change alors pas).
                PremierLancementView(accueil: false, terminer: { saisieCodePostal = false },
                                     surElus: { demande.filtres.mesElus = $0 })
            }
            .onChange(of: index.revision, initial: true) {
                demande.revision = index.revision
                calculer()
            }
            .onChange(of: demande) { calculer() }
            // Des élus trouvés ou changés posent le filtre : on vient de demander qui ils
            // sont. Oubliés, ils le retirent.
            .onChange(of: memoire) {
                demande.filtres.mesElus = memoire.isEmpty ? nil : MesElusMemoire.uids(memoire)
            }
        }
    }

    private var filtres: some View {
        BarreFiltres(effacer: demande.filtres.estVide ? nil : { demande.filtres = FiltresElus() }) {
            pastilleMesElus
            pastille("Députés", role: .deputes)
            pastille("Sénateurs", role: .senateurs)
            MenuFiltre(titre: "Groupe", options: groupes, selection: $demande.filtres.groupes)
            MenuFiltre(titre: "Département", options: departements, selection: $demande.filtres.departements)
        }
    }

    /// Sans élus mémorisés, un bouton vers la saisie du code postal ; avec, un filtre et les
    /// gestes « Changer » et « Oublier ».
    @ViewBuilder private var pastilleMesElus: some View {
        if memoire.isEmpty {
            Button { saisieCodePostal = true } label: {
                Label("Trouver mes élus", systemImage: "mappin.and.ellipse").font(.subheadline)
            }
            .tint(.primary)
        } else {
            Menu {
                Toggle("Mes élus", isOn: Binding(
                    get: { demande.filtres.mesElus != nil },
                    set: { demande.filtres.mesElus = $0 ? MesElusMemoire.uids(memoire) : nil }
                ))
                Button("Changer", systemImage: "pencil") { saisieCodePostal = true }
                Button("Oublier", systemImage: "trash", role: .destructive) { memoire = "" }
            } label: {
                Label("Mes élus", systemImage: "mappin.and.ellipse").font(.subheadline)
            }
            .tint(demande.filtres.mesElus == nil ? Color.primary : Color.accentColor)
        }
    }

    /// Une seule chambre à la fois ; retoucher la pastille allumée l'éteint.
    private func pastille(_ titre: LocalizedStringKey, role: RoleElu) -> some View {
        Button { choisir(demande.filtres.role == role ? nil : role) } label: {
            Text(titre).font(.subheadline)
        }
        .tint(demande.filtres.role == role ? Color.accentColor : Color.primary)
        .accessibilityAddTraits(demande.filtres.role == role ? .isSelected : [])
    }

    /// Les groupes cochés sans élu de la nouvelle chambre partent avec l'ancienne.
    private func choisir(_ role: RoleElu?) {
        var f = demande.filtres
        f.role = role
        if role != nil {
            let presents = Set(index.annuaire.filter { FiltresElus(role: role).retient($0) }.compactMap(\.groupeLibelle))
            f.groupes.formIntersection(presents)
        }
        demande.filtres = f
    }

    private var entete: some View {
        Group {
            if demande.filtres.estVide && !demande.recherche {
                Text("Tous les élus en exercice · \(total) résultats")
            } else {
                Text("\(total) résultats")
            }
        }
        .font(.footnote)
        .foregroundStyle(.secondary)
        .listRowSeparator(.hidden)
    }

    private var vide: some View {
        ContentUnavailableView {
            Label("Aucun élu ne correspond à ces critères.", systemImage: "person.slash")
        } actions: {
            if !demande.filtres.estVide {
                Button(LocalizedStringResource("filtres.toutEffacer", defaultValue: "Tout effacer")) { demande.filtres = FiltresElus() }
            }
        }
        .listRowSeparator(.hidden)
    }

    /// Recalcule les lignes et les valeurs des menus. Les groupes proposés sont ceux de la
    /// chambre choisie : un groupe du Sénat n'a aucun député.
    private func calculer() {
        let filtres = demande.filtres
        if demande.recherche {
            // Ordre de la recherche (pertinence), sans lettres.
            let listes = Set(index.annuaire.map(\.uid))
            let trouves = index.chercherActeurs(demande.requete).filter { listes.contains($0.uid) && filtres.retient($0) }
            total = trouves.count
            sections = trouves.isEmpty ? [] : [SectionElus(lettre: "", elus: trouves)]
        } else {
            let liste = index.annuaire.filter(filtres.retient)
            total = liste.count
            sections = SectionElus.parLettre(liste)
        }

        let duRole = FiltresElus(role: filtres.role)
        groupes = Set(index.annuaire.filter(duRole.retient).compactMap(\.groupeLibelle))
            .sorted { $0.localizedStandardCompare($1) == .orderedAscending }
            .map { OptionFiltre(valeur: $0, libelle: $0) }
        departements = Set(index.acteurs.values.compactMap(\.departementElection))
            .sorted { (Departements.rang($0), $0) < (Departements.rang($1), $1) }
            .map { OptionFiltre(valeur: $0, libelle: Departements.libelle($0)) }
    }
}

/// Ligne de l'annuaire : portrait, nom, fonction, pastilles de présidence ou d'ancien membre
/// du Gouvernement, groupe (ou ministère) et département.
private struct LigneAnnuaire: View {
    let elu: ActeurMeta

    var body: some View {
        HStack(spacing: 12) {
            Portrait(url: Portrait.url(uid: elu.uid, profil: elu.urlProfilOfficiel), initiales: initiales, taille: 44)
            VStack(alignment: .leading, spacing: 4) {
                Text(verbatim: "\(civilite)\(elu.nomComplet)").font(.headline)
                if let fonction { Text(fonction).font(.caption) }
                ForEach(pastilles, id: \.key) { p in
                    Text(p)
                        .font(.caption2)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(.fill.tertiary, in: .capsule)
                }
                if !details.isEmpty { Text(details).font(.caption).foregroundStyle(.secondary) }
            }
            .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var feminin: Bool { elu.civ == "Mme" }
    private var civilite: String { elu.civ == "Mme" ? "Mme " : elu.civ == "M." ? "M. " : "" }
    private var initiales: String { [elu.prenom, elu.nom].compactMap { $0?.first.map(String.init) }.joined() }

    /// La qualité d'un membre du Gouvernement est une donnée, affichée telle quelle.
    private var fonction: String? {
        if elu.estMinistreActuel { return elu.qualiteActuelle ?? String(localized: "Gouvernement") }
        if elu.estDeputeActuel { return feminin ? String(localized: "Députée") : String(localized: "Député") }
        if elu.estSenateurActuel { return feminin ? String(localized: "Sénatrice") : String(localized: "Sénateur") }
        return nil
    }

    private var pastilles: [LocalizedStringResource] {
        guard !elu.estMinistreActuel else { return [] }
        var p: [LocalizedStringResource] = []
        if elu.estPresidentGroupe == true { p.append(feminin ? "Présidente du groupe" : "Président du groupe") }
        if elu.ancienPresidentGroupe == true { p.append(feminin ? "Ex-présidente de groupe" : "Ex-président de groupe") }
        if elu.ancienMembreGouvernement == true { p.append("Ex-membre du Gouvernement") }
        return p
    }

    private var details: String {
        let groupe = elu.estMinistreActuel ? elu.ministereLibelle
            : (pastilles.isEmpty ? nil : elu.groupeAbrege) ?? elu.groupeLibelle
        return [groupe, elu.departementElection].compactMap { $0 }.joined(separator: " · ")
    }
}

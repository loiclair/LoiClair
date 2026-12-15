// Accueil du premier lancement : code postal, puis le député et les sénateurs proposés
// au suivi (recherche faite sur l'appareil, `MesElusModel`), puis la demande d'autorisation
// des notifications (par `SuivisStore.enregistrer`). Peut être passé. Rouvert depuis
// l'onglet Élus (« Trouver mes élus »), sans rien cocher d'avance. Les élus trouvés sont
// retenus (`MesElusMemoire`).

import SwiftUI

/// Saisie du code postal : en plein écran au premier lancement (`LoiClairApp`, `accueil`), en
/// feuille depuis `ElusView`. `terminer` la ferme (bouton de sortie, ou après le suivi des
/// élus cochés).
struct PremierLancementView: View {
    var accueil = true
    let terminer: () -> Void
    /// Appelé à chaque recherche qui trouve des élus.
    var surElus: (Set<String>) -> Void = { _ in }
    @Environment(SuivisStore.self) private var suivis
    @State private var modele = MesElusModel()
    @State private var codePostal = ""
    @State private var resultat: ResultatElus?
    @State private var introuvable = false
    @State private var choisis: Set<String> = []
    @AppStorage(MesElusMemoire.cle) private var memoire = ""

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Code postal", text: $codePostal)
                        .keyboardType(.numberPad)
                        .textContentType(.postalCode)
                        .onChange(of: codePostal) { _, v in
                            codePostal = String(v.filter(\.isNumber).prefix(5))
                            chercher()
                        }
                } header: {
                    Text("Suivre mes élus")
                } footer: {
                    Text("Votre code postal reste sur votre téléphone : la recherche se fait ici, à partir d'une liste publique.")
                }

                if modele.etat == .erreur {
                    Section {
                        Text("Liste des élus indisponible. Vérifiez votre connexion, ou cherchez-les plus tard dans l'onglet Recherche.").foregroundStyle(.secondary)
                        Button("Réessayer") { Task { await modele.charger(); chercher() } }
                    }
                }
                if introuvable {
                    Section { Text("Aucune commune pour ce code postal.").foregroundStyle(.secondary) }
                }
                if let r = resultat, !r.choix.isEmpty {
                    Section("Votre commune") {
                        ForEach(r.choix) { c in
                            ForEach(c.circos, id: \.self) { circo in
                                Button {
                                    resultat = modele.choisir(dept: c.dept, circo: circo)
                                    toutCocher()
                                } label: {
                                    if c.circos.count == 1 {
                                        Text("\(c.libelle) (\(c.dept))")
                                    } else if circo == "1" {
                                        Text("\(c.libelle) (\(c.dept)), 1ʳᵉ circonscription")
                                    } else {
                                        Text("\(c.libelle) (\(c.dept)), \(circo)ᵉ circonscription")
                                    }
                                }
                            }
                        }
                    }
                }
                if let r = resultat, r.choix.isEmpty {
                    Section("Vos élus") {
                        if let d = r.depute { ligne(d, fonction: d.feminin ? "Députée" : "Député") }
                        ForEach(r.senateurs) { s in ligne(s, fonction: s.feminin ? "Sénatrice" : "Sénateur") }
                    }
                }
            }
            .navigationTitle(accueil ? "Bienvenue" : "Mes élus")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(accueil ? "Passer" : "Fermer") { terminer() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    if accueil || !choisis.isEmpty {
                        Button(choisis.isEmpty ? "Continuer" : "Suivre") { suivre() }
                    }
                }
            }
            .task { await modele.charger(); chercher() }
        }
        .interactiveDismissDisabled(accueil)
    }

    private func ligne(_ e: EluContact, fonction: LocalizedStringResource) -> some View {
        Toggle(isOn: Binding(
            get: { choisis.contains(e.uid) },
            set: { if $0 { choisis.insert(e.uid) } else { choisis.remove(e.uid) } }
        )) {
            VStack(alignment: .leading, spacing: 2) {
                Text(e.nomComplet)
                Text(fonction).font(.footnote).foregroundStyle(.secondary)
            }
        }
    }

    /// Cherche les élus du code postal saisi une fois à cinq chiffres ; relance le chargement
    /// des listes s'il avait échoué. Appelée à chaque frappe, au chargement et par « Réessayer ».
    private func chercher() {
        // Le chargement a échoué (hors connexion, ou, avec le serveur local d'un build Debug
        // `LOICLAIR_API_BASE`, avant l'autorisation du réseau local, constaté sur iPhone) :
        // un code postal complet relance le chargement.
        if codePostal.count == 5, modele.etat == .erreur {
            Task { await modele.charger(); if modele.etat == .pret { chercher() } }
            return
        }
        guard codePostal.count == 5, modele.etat == .pret else {
            resultat = nil
            introuvable = false
            return
        }
        resultat = modele.chercher(codePostal: codePostal)
        introuvable = resultat == nil
        toutCocher()
    }

    /// Retient les élus trouvés et, au premier lancement, les coche ; rien tant qu'une
    /// commune reste à choisir.
    private func toutCocher() {
        guard let r = resultat, r.choix.isEmpty else { choisis = []; return }
        let uids = ([r.depute].compactMap { $0 } + r.senateurs).map(\.uid)
        if !uids.isEmpty {
            memoire = uids.joined(separator: ",")
            surElus(Set(uids))
        }
        choisis = accueil ? Set(uids) : []
    }

    /// Enregistre un suivi par élu coché (catégories par défaut), puis ferme l'accueil.
    private func suivre() {
        if let r = resultat {
            for e in [r.depute].compactMap({ $0 }) + r.senateurs where choisis.contains(e.uid) {
                suivis.enregistrer(Suivi(type: .elu, uid: e.uid, titre: e.nomComplet, categories: Categorie.parDefaut(pour: .elu)))
            }
        }
        terminer()
    }
}

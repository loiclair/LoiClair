// Portrait officiel d'un élu : un lien vers le site de sa chambre, jamais une copie sur nos
// serveurs ; initiales quand il manque. L'URL se dérive comme `photoElu`
// (`src/lib/photo-elu.ts`). Utilisé par `EluView` et `ElusView`.

import SwiftUI

struct Portrait: View {
    let url: URL?
    let initiales: String
    var taille: CGFloat = 72

    var body: some View {
        AsyncImage(url: url) { phase in
            if let image = phase.image {
                image.resizable().scaledToFill()
            } else {
                Text(initiales).font(taille > 60 ? .title2.weight(.semibold) : .subheadline.weight(.semibold))
                    .foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(.fill.tertiary)
            }
        }
        .frame(width: taille, height: taille)
        .clipShape(.circle)
        .accessibilityHidden(true)
    }

    /// Sénat : d'après l'adresse de la fiche officielle. Assemblée : d'après l'uid, pour la
    /// 17ᵉ législature, la seule dont elle garde les portraits en ligne.
    static func url(uid: String, profil: String?) -> URL? {
        if let profil, profil.contains("senat.fr/senateur/") {
            return URL(string: profil.replacingOccurrences(of: "/senateur/", with: "/senimg/")
                .replacingOccurrences(of: ".html", with: "_carre.jpg"))
        }
        guard uid.hasPrefix("PA") else { return nil }
        return URL(string: "https://www.assemblee-nationale.fr/dyn/static/tribun/17/photos/carre/\(uid.dropFirst(2)).jpg")
    }
}

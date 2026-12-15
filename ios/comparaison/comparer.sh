#!/bin/sh
# Vérifie que les listes de l'app iOS donnent les mêmes comptes et le même ordre que le site,
# sur les index de production. À relancer après tout changement de filtre, de tri ou de
# champ d'index, d'un côté ou de l'autre : `sh ios/comparaison/comparer.sh`.
# Demande node_modules (jiti) et Xcode. Sort en erreur au premier écart, en l'affichant.
set -eu
ici=$(cd "$(dirname "$0")" && pwd)
app="$ici/../LoiClair"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

for index in dossiers acteurs; do
  curl -fsS -A verif "https://loiclair.fr/api/search-index/$index" -o "$tmp/$index.json"
done

node "$ici/site.mjs" "$tmp" > "$tmp/site.txt"
# Les mêmes réglages de concurrence que `project.yml`.
xcrun swiftc -swift-version 6 -default-isolation MainActor \
  -enable-upcoming-feature NonisolatedNonsendingByDefault \
  "$ici/main.swift" \
  "$app/Recherche/IndexRecherche.swift" "$app/Recherche/Normalisation.swift" \
  "$app/Reseau/API.swift" "$app/Suivis/Categorie.swift" "$app/Fiches/Modeles.swift" \
  "$app/Listes/FiltresTextes.swift" "$app/Listes/FiltresElus.swift" \
  "$app/Listes/Departements.swift" "$app/Listes/Libelles.swift" \
  -o "$tmp/app"
"$tmp/app" "$tmp" > "$tmp/app.txt"

if diff "$tmp/site.txt" "$tmp/app.txt" | cut -c1-300 | grep . ; then
  echo "Écart entre le site (<) et l'app (>)." >&2
  exit 1
fi
echo "Identique : $(wc -l < "$tmp/site.txt" | tr -d ' ') lignes de comptes et d'ordres."

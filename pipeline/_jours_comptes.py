"""Jours retirés du score d'activité d'un parlementaire en exercice (LOI-108).

La règle vit dans la vue `activite_jours_comptes` (migration
`2026-12-02_jours_gouvernement.sql`) ; ce module la lit et teste une date contre elle.
Appelé par `import_scrutins_cloud.py`, `sync_senat.py` et `import_amendements.py`, qui
en tirent les colonnes `*_jours_comptes` de `acteurs`.
"""

from __future__ import annotations

from _db import lire

# Plages [début, fin exclue) en dates ISO ; une borne None est ouverte.
Plages = list[tuple[str | None, str | None]]


def lire_jours_retires(conn) -> dict[str, Plages]:
    """uid → jours retirés, pour les seuls élus de la vue (en exercice, à qui une
    présidence passée ou un passage au Gouvernement retire des jours). Un uid absent n'a rien à recalculer."""
    lignes = lire(
        conn,
        "select uid, (select jsonb_agg(jsonb_build_array(lower(r), upper(r)) order by r)"
        " from unnest(jours_retires) r) as retires from activite_jours_comptes order by uid",
    )
    return {ligne["uid"]: [tuple(p) for p in ligne["retires"] or []] for ligne in lignes}


def jour_compte(retires: Plages, jour: str) -> bool:
    """Vrai si `jour` (ISO, un horodatage est tronqué au jour) ne tombe dans aucune des
    plages retirées."""
    j = jour[:10]
    return not any(
        (debut is None or j >= debut) and (fin is None or j < fin) for debut, fin in retires
    )

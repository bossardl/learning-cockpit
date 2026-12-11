# Learning Cockpit

Application web installable (PWA) pour suivre un plan d'apprentissage : modules mensuels,
dérivations sur papier, exercices avec tests, cartes de révision espacée, notes en Markdown + LaTeX
et heures par semaine.

- **Gratuite et sans serveur** : fichiers statiques hébergés sur GitHub Pages.
- **Aucun compte en plus** : les données vont dans *votre* dépôt GitHub privé, par l'API GitHub.
- **Aucune dépendance à un service d'IA.** Le principe est même inverse : faire soi-même les
  dérivations et le code, avec des indices dosés et un contrôle à livre fermé.
- **Pas d'enfermement** : tout est en fichiers lisibles (JSON, Markdown, JPEG). Si l'application
  disparaît, le dépôt s'ouvre dans VS Code ou Obsidian et les cartes s'exportent vers Anki.

Ce dépôt ne contient que le moteur. Le contenu (programme, progression, notes) vit dans un dépôt privé séparé.

## Utilisation

| Sur le téléphone | Sur l'ordinateur |
| --- | --- |
| Cartes du jour, lecture du plan, photo d'une dérivation, explication à voix haute, minuteur | Notes Markdown + LaTeX avec aperçu, exercices, contrôle à livre fermé, suivi |

Un module = 4 semaines, avec un contrat de profondeur fixe :

1. **Derive** : dérivations à la main, livre fermé, puis photo.
2. **Code** : exercices qui passent des tests `pytest` (les indices ouverts sont comptés).
3. **Know** : cartes écrites par vous, révisées en répétition espacée (SM-2 simplifié).
4. **Check** : semaine 4, 30 min de dérivation + 45 min de code, sans notes.
5. **Go deeper** : ce qui dépasse le module est rangé là, pas dans le plan.

## Installation (une fois)

1. **Dépôt de données privé** (par exemple `learning-data`) contenant au moins `curriculum.json`.
   Voir `sample/curriculum.sample.json` pour le format.
2. **Jeton d'accès** : github.com → Settings → Developer settings → Personal access tokens →
   *Fine-grained tokens* → *Generate new token* ; *Only select repositories* → le dépôt de données ;
   *Repository permissions* → *Contents : Read and write*, rien d'autre.
3. **Ouvrir l'application** → *Settings* → *My private GitHub repository* → utilisateur, dépôt,
   jeton → *Test and save*. Répéter sur chaque appareil (même jeton ou un jeton par appareil).
4. **Installer** : sur Android/Chrome, menu → *Installer l'application* ; sur iPhone/Safari,
   *Partager* → *Sur l'écran d'accueil* ; sur ordinateur, icône d'installation dans la barre d'adresse.

Le jeton reste dans le stockage local du navigateur et n'est envoyé qu'à `api.github.com`.
Il ne donne accès qu'au dépôt de données. Pour le révoquer : même page GitHub → *Revoke*.

## Synchronisation

- Tout fonctionne hors ligne (IndexedDB) ; l'envoi se fait toutes les ~15 s, au retour du réseau
  et quand l'onglet passe en arrière-plan.
- `progress.json` et `cards.json` sont fusionnés clé par clé (la modification la plus récente gagne,
  les suppressions voyagent comme des marqueurs), donc deux appareils peuvent travailler en parallèle.
- Une note modifiée sur deux appareils à la fois n'est jamais écrasée : la version de l'autre
  appareil est ajoutée sous un bloc « Conflict » à fusionner à la main.

## Développement

Pas d'étape de compilation : JavaScript natif (modules ES), KaTeX depuis jsDelivr.

```powershell
python dev/serve.py                              # application sur http://localhost:8765
python dev/mock_github.py <dossier> 8766         # fausse API GitHub (tests de synchro sans jeton)
```

Pour la fausse API : *Settings* → *Advanced* → *API address* = `http://localhost:8766`,
n'importe quel utilisateur, dépôt et jeton non vide.

Tests unitaires (répétition espacée, fusion, Markdown, base64) : ouvrir
`http://localhost:8765/tests/index.html`.

## Structure

```
index.html, sw.js, manifest.webmanifest   coquille PWA (hors ligne, installable)
css/app.css                               thèmes clair et sombre
js/store.js     cache local + synchronisation GitHub      js/backend.js  IndexedDB + API GitHub
js/model.js     clés de progression, statut des modules   js/srs.js      répétition espacée
js/md.js        Markdown + LaTeX (KaTeX)                  js/views/      un fichier par écran
dev/            serveur local et fausse API GitHub        tests/         tests dans le navigateur
sample/         programme d'exemple (2 modules)
```

## Format du programme (`curriculum.json`)

```jsonc
{
  "version": 1, "title": "…", "start": "2027-01-04", "weeklyHours": 4, "newCardsPerDay": 10,
  "rhythm": ["…"], "rules": ["…"],
  "modules": [{
    "id": "m01", "n": 1, "month": "2027-01", "track": ["…"], "title": "…", "why": "…",
    "resources": [{ "id": "r1", "title": "…", "url": "https://…", "what": "chapitres à lire" }],
    "weeks": [{ "focus": "…", "read": ["r1"], "do": ["d1", "k1"] }],          // 4 semaines
    "derive": [{ "id": "d1", "title": "…", "prompt": "… $LaTeX$ …", "hints": ["…", "…"] }],
    "code": [{ "id": "k1", "title": "…", "spec": "…", "tests": "ready", "test": "python -m pytest …", "hints": [] }],
    "cardPrompts": ["…"],
    "check": { "derive": ["d1"], "deriveMinutes": 30, "code": ["k1"], "codeMinutes": 45 },
    "deeper": [{ "title": "…", "url": "https://…", "note": "…" }]
  }]
}
```

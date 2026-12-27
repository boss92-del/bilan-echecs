# Bilan de partie

Bilan de vos parties chess.com : précision, classement des coups, meilleur coup, graphe d'évaluation.
Le bouton « Chercher le meilleur coup » masque le bilan et rend l'échiquier jouable, pour essayer d'autres coups.
« Problèmes personnalisés » propose de retrouver les meilleurs coups ratés dans vos propres parties.
Fonctionne dans le navigateur, sur ordinateur et mobile. L'analyse (Stockfish) tourne sur votre appareil.

## Mise en ligne (nécessaire pour le mobile)

C'est un site statique, sans compilation. Publiez le dossier tel quel sur un hébergeur en HTTPS
(GitHub Pages, Netlify, Cloudflare Pages), puis ouvrez l'adresse sur chaque appareil.
Sur mobile : menu du navigateur, « Ajouter à l'écran d'accueil ».

## En local

Un double-clic sur `index.html` ne suffit pas, il faut un petit serveur :

    python3 -m http.server 8000

puis ouvrir http://localhost:8000.

## Tests

    node review.test.mjs

## Licences

Stockfish 19 (stockfish.js) et chessground : GPL-3.0. chess.js : BSD-2-Clause.
Ouvertures : lichess-org/chess-openings (CC0).
Si vous diffusez l'application, elle doit l'être sous GPL-3.0, code source compris.
Projet indépendant, non affilié à chess.com.

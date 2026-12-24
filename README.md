# 🎄 Jingle Games

Un quiz de Noël familial sous forme de PWA. Un **maître du jeu** pilote la partie depuis son téléphone, chaque **joueur** répond sur le sien et un **écran TV** affiche les questions et les scores.

## Mise en route (Firebase)

1. **Projet Firebase** : réutilise un projet existant ou crée-en un.
2. **Authentication** : dans *Sign-in method*, active le fournisseur **Anonyme**.
3. **Realtime Database** : crée la base (de préférence en `europe-west1`).
4. **Configuration Web** : dans *Paramètres du projet › Vos applications*, ajoute une application Web, puis copie sa config dans `public/js/firebase-config.js`. N'oublie pas le champ `databaseURL`.
5. **Déploiement** :
   ```bash
   npm i -g firebase-tools   # si besoin
   firebase login
   firebase use --add        # choisis ton projet
   firebase deploy --only hosting,database
   ```
   Cette commande déploie le site **et** les règles de sécurité (`database.rules.json`).

> Si ce projet Firebase héberge déjà une autre appli, déploie plutôt sur un site d'hébergement dédié (`firebase hosting:sites:create quiz-noel`, puis ajoute `"site": "quiz-noel"` dans `firebase.json`). Fusionne aussi les règles de `database.rules.json` avec tes règles existantes, car `deploy --only database` les **remplace**.

## Déploiement sur Vercel

Le fichier `vercel.json` indique déjà à Vercel de publier le dossier `public`, sans étape de build. Sur vercel.com, choisis *Add New › Project*, importe ce dépôt et clique sur *Deploy*. Chaque modification poussée sur GitHub redéploie automatiquement l'appli.

Même avec Vercel, les **règles** de la base se publient dans la console Firebase (*Realtime Database › Règles*) en collant le contenu de `database.rules.json`, et l'authentification **anonyme** doit être activée.

## Test en local

```bash
cd public && python3 -m http.server 8080
```
Ouvre `http://localhost:8080`. Pour tester avec de vrais téléphones, il faut une adresse HTTPS : déploie, ou lance `firebase serve` derrière un tunnel.

## Déroulé d'une partie

1. **Le maître du jeu** ouvre l'appli et touche *Créer une partie*. Il choisit les thèmes, le nombre de questions et le temps de réponse.
2. Il ouvre le **lien écran TV** sur la télé (navigateur de la TV, Chromecast, PC branché en HDMI…). Ce lien n'affiche jamais la réponse avant la révélation.
3. **Les joueurs** scannent le QR code affiché sur la TV, ou saisissent le code à 4 lettres sur la page d'accueil, puis entrent leur prénom.
4. Le maître du jeu lance la partie. Pendant chaque question, il dispose de ces commandes :
   - **⏸️ Pause** : le chrono s'arrête, mais les joueurs peuvent encore réfléchir et répondre.
   - **🍽️ Pause repas** : un écran de pause s'affiche sur la TV et sur tous les téléphones.
   - **+15 s**, **👀 Révéler**, **📊 Classement**, **➡️ Question suivante**.
   - **⏭️ Passer la question** : passe directement à la suivante, sans révéler la réponse ni attribuer de points (pratique pour une question trop dure ou déjà connue).
5. La réponse est révélée automatiquement à la fin du chrono, ou dès que tous les joueurs connectés ont répondu (option réglable).

### Passage à la question suivante

Le maître du jeu choisit le mode d'enchaînement à la création de la partie. Il peut le modifier dans la salle d'attente, avant de lancer, ou en cours de jeu avec le bouton « Mode » :

- **⚡ Automatique** : dès que tous les joueurs connectés ont répondu, ou à la fin du chrono, la réponse s'affiche. La suite arrive seule après 8 s, ou 15 s pour les jeux à définitions et les fins de manche d'Undercover. Un badge « Suite dans N s » s'affiche sur la TV et les téléphones, et la pause le met en attente.
- **🎩 Maître du jeu** : le maître du jeu révèle la réponse (« Révéler », « Passer au vote », « Dépouiller ») et passe lui-même à la suite. À la fin du chrono, la réponse s'affiche quand même.

### Supprimer une partie

Le maître du jeu dispose d'un bouton **🗑️ Supprimer la partie**, en bas de son écran, à tout moment de la partie. Après confirmation, la partie est effacée de la base (joueurs, réponses, scores), et les téléphones des joueurs comme la TV affichent « Partie supprimée ».

### Reconnexion

Un joueur qui a perdu la page (batterie vide, onglet fermé, téléphone changé) rouvre le lien ou saisit le code. L'écran **« Qui es-tu ? »** liste les joueurs déjà déclarés : il touche son prénom et retrouve la partie en cours, avec son score. Si le prénom est encore marqué comme connecté ailleurs, l'appli demande confirmation, puis l'ancien appareil est déconnecté.

Pour le maître du jeu, l'accueil propose la section **« Mes parties récentes »**. Seul l'appareil qui a créé la partie peut la piloter.

## Jeu du dictionnaire

À la création de la partie, le maître du jeu choisit **Quiz de Noël** ou **Jeu du dictionnaire**. Dans le jeu du dictionnaire :

1. Un mot rare s'affiche sur la TV. Chaque joueur invente une fausse définition sur son téléphone.
2. Les fausses définitions sont mélangées avec la vraie, qui est volontairement très courte et simple. Chacun vote pour celle qu'il croit vraie. On ne peut pas voter pour la sienne.
3. La TV révèle la vraie définition, qui a inventé quoi et qui a voté pour quoi.

Points : **+100** si tu trouves la vraie définition, **+50** par joueur piégé par la tienne, **+100** si tu as écrit la vraie définition. Les 54 mots sont dans `public/js/dico.js`.

## Le mot qui n'existe pas

Un mot inventé, qui sonne comme du vrai français, s'affiche sur la TV. Chaque joueur lui écrit une définition de 20 mots maximum, puis tout le monde vote pour la meilleure. On ne peut pas voter pour la sienne. Chaque vote reçu rapporte **+100**. On joue plusieurs manches et le plus gros total gagne. Les mots sont dans `public/js/invent.js`.

## Géo-défi

Un drapeau, un nom de pays ou une capitale s'affiche, et chacun place son repère sur la carte de son téléphone. On peut zoomer en pinçant l'écran. Les points dépendent de la distance : **100** dans le bon pays, ou pile sur la capitale, puis environ 85 à 100 km, 50 à 400 km et 19 à 1 000 km. Le maître du jeu choisit les types de questions, la zone (monde, Europe, Afrique, Amériques, Asie et Océanie), la difficulté, ainsi que le nombre et la durée des questions. La carte s'ouvre directement sur la zone choisie. Il y a 116 pays dans `public/js/geo.js`. Les drapeaux viennent de flagcdn.com.

## Undercover de Noël

Chaque joueur reçoit un mot secret sur son téléphone : il faut toucher la carte pour l'afficher.

- 🧝 Les **Lutins** (civils) ont tous le même mot.
- 🎅 Le **Père Noël** (undercover) a un mot proche, sans savoir qu'il est différent.
- 🧹 Le **Père Fouettard** (Mr White) n'a pas de mot.

À tour de rôle, dans l'ordre affiché, chacun dit un indice à voix haute, puis le maître du jeu lance le vote. Le plus voté est éliminé et son rôle est révélé. En cas d'égalité, un second vote a lieu entre les ex æquo. Si le Père Fouettard est éliminé, il tente de deviner le mot des Lutins, et c'est le maître du jeu qui valide sa proposition.

Les Lutins gagnent (**+100** chacun) quand tous les imposteurs sont éliminés. Les imposteurs gagnent (**+150**) s'il ne reste plus qu'un Lutin. Le Père Fouettard qui devine le mot gagne **+200**. Il faut au moins 3 joueurs. Les paires de mots sont dans `public/js/undercover.js`.

## Points

| Type | Calcul |
|---|---|
| QCM / Vrai-faux | 100 pts si c'est juste, + jusqu'à 50 pts de bonus de rapidité |
| Estimation | Le plus proche : 100 pts, puis 70, 50, 30, 20, et 10 pour les autres. +50 pts pour la valeur exacte |
| Carte | 100 pts dans le bon pays, sinon des points dégressifs selon la distance (0 pt au-delà de 4 000 km) |

Ces réglages se modifient en haut de `public/js/scoring.js`.

## Ajouter des questions

Tout se trouve dans `public/js/questions.js`. Il y a 117 questions réparties sur 5 thèmes. Le téléphone du maître du jeu retient les questions déjà jouées, pour ne pas les reproposer avant d'avoir fait le tour. Pour une question QCM, la bonne réponse peut être à n'importe quelle position : les choix sont mélangés à chaque partie. Pour une question « carte », `country` doit reprendre le nom anglais du pays dans *world-atlas* (par ex. `"United States of America"`).

## Structure

```
public/
  index.html, manifest.webmanifest, sw.js, icons/
  css/style.css
  js/app.js          routeur : accueil / ?g=CODE (joueur) / &m=mj (maître du jeu) / &m=tv (écran TV)
  js/home.js         accueil + création de partie
  js/master.js       pilotage, chrono, calcul des points
  js/player.js       écran joueur, présence et reconnexion
  js/tv.js           écran TV
  js/map.js          carte du monde (d3-geo)
  js/scoring.js      règles de points
  js/questions.js    banque de questions
database.rules.json  règles de sécurité Realtime Database
```

Les solutions sont stockées à part (`solutions/`), et seul le maître du jeu peut les lire : les joueurs ne peuvent pas tricher en inspectant la page.

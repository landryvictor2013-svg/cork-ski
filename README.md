# Cork Ski — ski freestyle 3D multijoueur

Jeu de ski freestyle 3D dans le navigateur (Three.js) avec un serveur Node.js qui fait autorité sur les comptes, les scores, l'économie et le multijoueur.

## Mise en ligne

**Netlify + Supabase : suivez [DEPLOIEMENT.md](DEPLOIEMENT.md).** Un seul réglage est nécessaire : la variable `DATABASE_URL`.

## Lancer en local

Prérequis : Node.js 22 ou plus récent.

```bash
npm install
npm start
```

Ouvrez http://localhost:8080. En local, la base Postgres est embarquée (PGlite, dossier `data/pg`) et un relais imite Supabase Realtime. Pour utiliser la vraie base Supabase en local : `DATABASE_URL=... npm start`.

Tests (physique, validation, API, classements, magasin, persistance, multijoueur), environ 4 minutes :

```bash
npm test
```

## Contenu

- **6 montagnes** aux caractéristiques différentes : Mont Aiguille (freeride), Snowpark Altitude, Big Air Valley, Urban Park, Halfpipe Park, Racing Mountain.
- **16 pistes** (vertes, bleues, rouges, noires), chacune avec nom, difficulté, longueur, dénivelé, description, aperçu en relief, modules propres, record mondial et classement indépendant. Déblocage par niveau.
- **Modules jouables avec collisions** : straight / down / up / kinked / curved / rainbow rails, handrails (kinks naturels sur les escaliers), flat / down / up / wide / kinked / rainbow boxes, tubes, ledges, bancs, conteneur, kickers, tables, big air à gap, step-downs, rollers, corniches naturelles, halfpipes (superpipe 22 ft et minipipe), quarterpipes, wallrides, spines, escaliers urbains.
- **Télésièges fonctionnels** (touche E à la station du bas), forêts, rochers, chalets, restaurant, tribunes avec public, ville enneigée.
- **Météo dynamique** : soleil, nuages, neige qui tombe, brouillard, fin de journée.

## Gameplay

- Physique à pas fixe 120 Hz : gravité selon la pente, carving avec accroche des carres, dérapage, freinage, position de recherche de vitesse, traînée aérienne, décollage naturel sur les lèvres et les bosses (y compris par la courbure), réception sur la pente.
- Tricks : 180 à 1440, backflip, frontflip, cork / double / triple cork, misty, rodeo, switch, 5 grabs (Mute, Safety, Tail, Japan, Truckdriver), plusieurs rotations et grabs dans un même saut.
- Rails : entrée en 50-50 ou boardslide, jauge d'équilibre, spin d'entrée, pop de sortie et enchaînement direct avec un saut.
- Réception évaluée selon l'angle du corps, l'alignement des skis avec la vitesse, la force d'impact, le grab encore tenu et la rotation en cours → parfaite / bonne / imparfaite / chute.
- Score : difficulté, rotations, grabs, hauteur, temps d'air, style, réception, variété (répéter un trick rapporte moins) et multiplicateur de combo (jusqu'à ×6) tant qu'on ne reste pas plus de 1,1 s au sol.

### Commandes

| Action | Touches |
|---|---|
| Tourner | Q/A, D ou ← → |
| Accélérer / freiner | Z/W, S |
| Déraper | Maj |
| Sauter | Espace (maintenir puis relâcher) |
| Spin / flips en l'air | Q/D, Z (front), S (back), Maj + flip = Cork |
| Grabs | J Mute · K Safety · L Tail · U Japan · I Truckdriver |
| Télésiège, recommencer, caméra, chat, pause | E, R, C, Entrée, Échap |

Les touches sont lues par position physique : ZQSD sur AZERTY, WASD sur QWERTY. Manette supportée.

## Modes

Ski libre · Course · Freestyle · Contre-la-montre (fantôme de votre record et écarts aux portes) · Défis quotidiens · Multijoueur : sessions publiques de ski libre par montagne, salons privés par code (course à départ groupé, session tricks chronométrée, compétition en plusieurs manches), chat, pseudos au-dessus des joueurs, classement en direct.

## Serveur et classements

- Comptes avec mot de passe (scrypt), sessions par jeton.
- Chaque descente commence par un **jeton de descente** délivré par le serveur. À l'arrivée, le client envoie le journal de la descente (tricks, grinds, portes, temps). Le serveur :
  - refuse un jeton réutilisé et une descente plus longue que le temps réellement écoulé depuis la délivrance du jeton ;
  - vérifie les limites physiques (vitesse de rotation, temps d'air contre hauteur, durées de grab, longueur de grind contre les rails de la carte, enchaînement des combos, distance contre la vitesse maximale, temps minimal entre deux portes) ;
  - **recalcule lui-même le score** avec le même code que le client ; le score envoyé par le client n'est jamais utilisé.
- Les tables `best` (meilleur résultat par joueur, piste et tableau) et `runs` (historique pour les classements hebdomadaires et mensuels) alimentent les classements. En cas d'égalité, le record le plus ancien passe devant. Les courses ont un classement séparé au meilleur temps (homologué seulement si toutes les portes ont été franchies).
- Classements : mondial, pays, amis, hebdomadaire, mensuel, tous les temps ; podium, pagination, recherche par pseudo, votre rang toujours affiché avec vos voisins directs, rafraîchissement automatique (diffusion WebSocket après chaque nouveau record, plus un rafraîchissement toutes les 10 s).
- En multijoueur, les classements de manche sont calculés par l'API à partir des descentes validées.
- **Aucun faux joueur** : les tableaux sont vides tant que personne n'a joué.

**Limite connue de l'anti-triche :** la physique tourne côté client. Le serveur valide la plausibilité du journal, mais un tricheur déterminé pourrait fabriquer un journal plausible. L'étape suivante serait de rejouer côté serveur les entrées clavier dans le moteur physique partagé (`shared/physics.js` est déjà exécutable dans Node).

## Économie et progression

Ski Coins et XP gagnés pour les tricks, le score, les arrivées, les records personnels et mondiaux, les défis, les succès et les résultats multijoueur. Tout est calculé et stocké par le serveur. Magasin de 54 objets répartis en 12 emplacements (skis freestyle, freeride, all-mountain et compétition avec des statistiques réelles qui modifient la physique ; vestes, manteaux, anoraks, doudounes, pantalons, salopettes, combinaisons, gants, casques, bonnets, masques, cagoules, protections, sacs, bâtons, accessoires). Chaque objet a son modèle 3D sur le personnage et peut être essayé avant l'achat. 18 succès, 3 défis quotidiens, statistiques détaillées.

## Architecture

```
shared/            code commun client + serveur : terrain, modules, physique, tricks/score, catalogue, progression
server/core.js     API (utilisée par la fonction Netlify et le serveur local) · validate.js anti-triche · db.js Postgres
netlify/functions/ fonction Netlify qui expose l'API
public/js/rt.js    multijoueur via Supabase Realtime
public/   client Three.js : worldview (rendu du monde, LOD), character (personnage articulé), game, UI
test/     suite de tests et pilote automatique
```

Les modèles 3D (personnage, skis, chaussures, vêtements, rails, modules, chalets, télésièges, sapins) sont générés par le code : géométries tournées, extrudées et déformées, sans fichier d'asset externe. Le personnage est articulé par cinématique inverse : les skis restent fixés aux chaussures et suivent les jambes, les mains vont réellement saisir les skis pendant les grabs.

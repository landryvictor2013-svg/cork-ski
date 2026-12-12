# Mettre Cork Ski en ligne sur Netlify (avec Supabase)

Tout tourne sur **Netlify** :
- le jeu (pages, 3D) est un site Netlify ;
- l'API (comptes, scores, classements, magasin, validation anti-triche) est une **fonction Netlify** (`netlify/functions/api.mjs`).

**Supabase** fournit :
- la **base de données** Postgres. Les tables se créent toutes seules au premier lancement, rien à faire dans l'éditeur SQL ;
- le **temps réel** pour le multijoueur. L'adresse et la clé publique de votre projet sont déjà dans le code.

Il n'y a qu'**un seul réglage** à faire : donner à Netlify l'adresse de connexion à la base.

## 1. Récupérer l'adresse de la base dans Supabase (2 min)

1. Ouvrez votre projet sur https://supabase.com/dashboard.
2. Cliquez sur le bouton **Connect** (en haut de la page).
3. Choisissez **Transaction pooler** et copiez l'adresse. Elle ressemble à :
   `postgresql://postgres.rzkrpwatjsupstgyhvxd:[YOUR-PASSWORD]@aws-0-eu-west-3.pooler.supabase.com:6543/postgres`
4. Remplacez `[YOUR-PASSWORD]` par le mot de passe de la base, choisi à la création du projet. Si vous l'avez oublié : **Project Settings → Database → Reset database password**.

⚠️ Cette adresse contient un mot de passe : ne la publiez nulle part et ne l'envoyez à personne, mettez-la seulement dans Netlify.

## 2. Vérifier le temps réel (1 min)

Dans Supabase : **Realtime → Settings**. L'option qui limite aux canaux privés (« Allow public access » / « private channels only ») doit permettre l'**accès public**. Le multijoueur utilise des canaux publics ; les positions des joueurs n'y sont pas confidentielles et les scores ne passent pas par là.

## 3. Mettre le site sur Netlify

Le glisser-déposer simple (Netlify Drop) ne gère pas les fonctions : utilisez une des deux méthodes suivantes.

### Méthode A : avec GitHub (la plus simple)
1. Mettez le dossier du projet sur un dépôt GitHub (sans `node_modules`).
2. Sur https://app.netlify.com : **Add new site → Import an existing project → GitHub**, puis choisissez le dépôt.
   Ne touchez à rien : les réglages sont lus dans `netlify.toml`.
3. Avant de déployer (ou ensuite, dans **Site configuration → Environment variables**), ajoutez la variable :
   - Nom : `DATABASE_URL`
   - Valeur : l'adresse copiée à l'étape 1
   - Cochez « Contains secret values » si proposé.
4. **Deploy**. Après avoir ajouté la variable sur un site déjà déployé : **Deploys → Trigger deploy**.

### Méthode B : depuis votre ordinateur (Node.js 22 installé)
```bash
npm install
npx netlify-cli login
npx netlify-cli env:set DATABASE_URL "postgresql://…"
npx netlify-cli deploy --build --prod
```

## 4. Vérifier

- `https://VOTRE-SITE.netlify.app/api/health` doit afficher `{"ok":true,"players":0,…}`.
- Créez un compte dans le jeu, faites une descente : votre score apparaît dans **Classements**.
- Ouvrez le site dans deux navigateurs : créez un salon multijoueur dans l'un, rejoignez-le avec le code dans l'autre.

## Dépannage

| Symptôme | Cause probable |
|---|---|
| « Serveur non configuré : ajoutez DATABASE_URL » | variable absente : ajoutez-la puis redéployez |
| « Erreur serveur » à l'inscription | mot de passe faux dans `DATABASE_URL`, ou adresse « Direct connection » au lieu de « Transaction pooler » (port 6543) |
| Le multijoueur ne trouve pas le salon | accès public du Realtime désactivé (étape 2), ou l'hôte a quitté le salon |
| Le jeu ne répond plus après quelques jours sans joueur | les projets Supabase gratuits se mettent en pause après 7 jours d'inactivité : relancez-le depuis le tableau de bord |

## Limites de l'offre gratuite (à titre indicatif)

- **Supabase gratuit** : 500 Mo de base (des centaines de milliers de descentes) et un quota mensuel de messages temps réel. Chaque joueur envoie 6 positions par seconde à chaque autre joueur du salon : une soirée à 4 joueurs consomme quelques centaines de milliers de messages. En cas de gros succès, il faudra l'offre payante.
- **Netlify gratuit** : 125 000 appels de fonction par mois. Une descente coûte environ 2 appels, un écran de classement 1 appel toutes les 10 s.

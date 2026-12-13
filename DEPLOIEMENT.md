# Déploiement de l'album

Tout part de ce dépôt :

| Dossier | Rôle | Mis en ligne par |
|---|---|---|
| racine (`index.html`, `config.js`, `icones/`…) | l'appli, **seule interface** | GitHub Pages, à chaque fusion sur `main` |
| `apps-script/` (`Code.gs`, `Redirection.html`, `appsscript.json`) | le serveur (lien `/exec`) | l'action « Déployer Apps Script », à chaque fusion sur `main` qui touche ce dossier |

Le lien `/exec` ouvert dans un navigateur renvoie vers l'appli. Il garde la même adresse : l'action met à jour le déploiement existant au lieu d'en créer un nouveau.

**Aucun secret dans le dépôt** (il est public). Le code familial, la clé Vision et l'ID du dossier Drive restent dans les *Propriétés du script* d'Apps Script. Les identifiants de déploiement sont dans les *secrets GitHub*, invisibles pour les visiteurs.

Ne modifiez plus le code dans l'éditeur Apps Script : la fusion suivante l'écraserait. Modifiez le dépôt.

## Configuration unique (environ 10 minutes)

### 1. Autoriser l'outil de déploiement sur votre compte Google
Ouvrez <https://script.google.com/home/usersettings> et activez **API Google Apps Script**.

### 2. Créer le jeton (sur votre ordinateur)
1. Installez Node.js si besoin : <https://nodejs.org> (version LTS).
2. Dans un terminal : `npx @google/clasp login`
3. Le navigateur s'ouvre : choisissez le compte Google qui possède l'album et acceptez.
4. Un fichier `.clasprc.json` est créé dans votre dossier personnel (`~/.clasprc.json` sur Mac/Linux, `C:\Users\<vous>\.clasprc.json` sur Windows). Ouvrez-le avec un éditeur de texte et copiez **tout** son contenu.

Ce jeton permet de modifier vos projets Apps Script : ne le collez nulle part ailleurs que dans le secret GitHub ci-dessous.

### 3. Trouver les deux identifiants
- **SCRIPT_ID** : éditeur Apps Script > ⚙️ *Paramètres du projet* > *ID du script*.
- **DEPLOYMENT_ID** : *Déployer* > *Gérer les déploiements* > *ID de déploiement*. C'est la partie entre `/s/` et `/exec` de votre lien (`window.ALBUM_API` dans `config.js`).

### 4. Ajouter les 3 secrets dans GitHub
Dépôt > *Settings* > *Secrets and variables* > *Actions* > **New repository secret**, trois fois :

| Nom | Valeur |
|---|---|
| `CLASPRC_JSON` | le contenu complet de `.clasprc.json` |
| `SCRIPT_ID` | l'ID du script |
| `DEPLOYMENT_ID` | l'ID de déploiement |

### 5. Lancer le premier déploiement
Fusionnez la PR, ou allez dans l'onglet *Actions* > *Déployer Apps Script* > *Run workflow*. Une coche verte = c'est en ligne. Le lien `/exec` affiche maintenant « Ouvrir l'album ».

## Ensuite
Chaque changement = une PR, puis « Merge ». Pages et Apps Script se mettent à jour seuls.

En cas d'échec rouge « invalid_grant » : le jeton a expiré ou a été révoqué. Refaites l'étape 2 et remplacez le secret `CLASPRC_JSON`.

Pour révoquer l'accès : <https://myaccount.google.com/permissions> > *clasp*.

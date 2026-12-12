# 🥫 Collection Monster

Une PWA pour gérer ta collection de canettes Monster : galerie de cartes, scan du code-barres avec photos Open Food Facts, détection des doublons, stats, thème clair/sombre et exports à partager.

- **Site statique**, sans étape de build, hébergé sur **GitHub Pages**
- **Base de données Supabase** (table + stockage des photos)
- **Installable** sur téléphone et ordinateur, consultable hors ligne

## Fonctionnalités

| | |
|---|---|
| 🗂️ **Galerie** | Cartes en 2 colonnes (collection, nom, note sur 5 étoiles), recherche sans accents, pastilles par collection, filtres par note et tri |
| 🥫 **Fiche** | Photo en arche, note modifiable d'un geste, collection, code-barres, date d'ajout, commentaire |
| 📷 **Ajout** | Scan du code-barres avec la caméra ou recherche par nom → nom, photo et collection préremplis depuis [Open Food Facts](https://world.openfoodfacts.org). Possibilité de prendre ta propre photo |
| ⚠️ **Doublons** | Au scan ou à l'enregistrement : alerte si le code-barres ou un nom très proche existe déjà. Tu peux ajouter quand même, la canette est marquée « Version alternative » |
| 📊 **Stats** | Nombre de canettes et de collections, note moyenne, répartition par collection et par note, top 3 |
| ⚙️ **Réglages** | Thème clair / sombre / auto, exports, import, compte |
| 📤 **Export** | Image PNG des cartes (WhatsApp…), CSV (Excel), lien vers la galerie, sauvegarde JSON réimportable |
| 📱 **PWA** | Installable sur l'écran d'accueil, fonctionne hors ligne avec la dernière version chargée |

Le scan utilise le lecteur intégré du navigateur quand il existe (Chrome Android), sinon la bibliothèque ZXing (iPhone…). Il faut que le site soit en **https** (c'est le cas sur GitHub Pages).

## Mise en route

### 1. Créer la base Supabase

1. Crée un projet gratuit sur [supabase.com](https://supabase.com).
2. **SQL Editor → New query** : colle le contenu de [`supabase/schema.sql`](supabase/schema.sql), puis **Run**. Le script crée la table `cans`, le bucket de photos `cans` et les règles de sécurité.
3. **Authentication → Users → Add user** : crée ton compte (e-mail + mot de passe, coche *Auto Confirm User*).
4. **Authentication → Sign In / Providers** : désactive **Allow new users to sign up**. Sans ça, n'importe qui pourrait créer un compte et ajouter des canettes, qui apparaîtraient dans ta galerie.

### 2. Brancher l'appli

Dans **Project Settings → API**, copie l'URL du projet et la clé publique (*anon* ou *publishable*) dans [`js/config.js`](js/config.js) :

```js
export const SUPABASE_URL = 'https://xxxxxxxx.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOi...';
```

Tu peux publier cette clé sans risque : elle est faite pour être utilisée dans le navigateur. Les règles RLS du script SQL protègent les données.

Tant que ces valeurs sont vides, l'appli tourne en **mode démo** : les données restent dans le navigateur. Tu peux ensuite les transférer avec *Réglages → Sauvegarde complète* puis *Réglages → Importer une sauvegarde* une fois connectée. Les photos perso sont alors envoyées dans Supabase.

> Tu avais déjà lancé une ancienne version du script ? Relance-le : il ajoute les nouvelles colonnes (`barcode`, `alt_version`, `image_source`) sans toucher à tes données.

### 3. Publier sur GitHub Pages

1. Fusionne le code sur la branche `main`.
2. Sur GitHub : **Settings → Pages → Build and deployment → Source : GitHub Actions**.
3. Chaque push sur `main` déploie le site (workflow [`.github/workflows/pages.yml`](.github/workflows/pages.yml)). Le site est à l'adresse `https://<utilisateur>.github.io/<dépôt>/`.

### 4. Utiliser

- Ouvre le site, va dans **Réglages → Se connecter**. Le bouton **+** (ajout) et le crayon (modifier) apparaissent.
- Les visiteurs (non connectés) voient la galerie en lecture seule : tu peux leur envoyer le lien directement.
- Sur téléphone, utilise **Partager → Sur l'écran d'accueil** (iPhone) ou **Installer l'application** (Android/Chrome).

## Confidentialité

Par défaut, la collection est **visible par toute personne qui a le lien**, ce qui permet de la partager. Pour la rendre privée, remplace dans `schema.sql` la règle `cans: lecture publique` par :

```sql
create policy "cans: lecture publique" on public.cans
  for select to authenticated using (owner = auth.uid());
```

Les photos restent accessibles à qui connaît leur URL exacte. Pour les rendre privées, il faut un bucket privé et des URL signées.

## Développement local

```bash
python3 -m http.server 8000
```

Puis ouvre http://localhost:8000. La caméra ne fonctionne qu'en https ou sur `localhost`.

## Structure

```
index.html              page unique (5 écrans + panneaux)
css/style.css           styles, thème bohème clair et sombre
js/config.js            ⚙️ configuration Supabase + collections proposées
js/app.js               navigation, galerie, fiche, ajout, doublons, stats, réglages
js/store.js             accès aux données (Supabase ou mode démo)
js/off.js               Open Food Facts (code-barres, catalogue Monster)
js/scanner.js           lecture du code-barres avec la caméra
js/export.js            exports PNG / CSV / JSON
js/ui.js                utilitaires (étoiles, décor, images)
sw.js                   service worker (hors ligne, cache des photos)
manifest.webmanifest    manifeste PWA
fonts/                  Dancing Script et Poppins (licence SIL OFL)
vendor/supabase.js      supabase-js v2 (copie locale)
vendor/zxing.min.js     @zxing/library 0.23 (Apache 2.0), lecteur de code-barres
supabase/schema.sql     schéma de la base
```

Photos des canettes : Open Food Facts, sous licence [CC BY-SA](https://creativecommons.org/licenses/by-sa/3.0/deed.fr).

---

*Projet de fan, sans lien avec Monster Beverage Corporation.*

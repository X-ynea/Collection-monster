# 🥫 Collection Monster

Une PWA pour gérer ta collection de canettes Monster : galerie avec photos, recherche, filtres par série et par note, et exports à partager.

- **Site statique**, sans étape de build, hébergé sur **GitHub Pages**
- **Base de données Supabase** (table + stockage des photos)
- **Installable** sur téléphone et ordinateur, consultable hors ligne

## Fonctionnalités

| | |
|---|---|
| 🖼️ **Galerie** | Cartes avec photo, nom, série (badge coloré) et note sur 5 étoiles |
| 🔍 **Recherche** | Par nom ou série, sans tenir compte des accents (« peche » trouve « Pêche ») |
| 🏷️ **Filtres** | Par série (Rehab, Juice, Ultra… plusieurs à la fois possibles), par note, avec tri |
| ✏️ **Gestion** | Ajout, modification, suppression ; photo prise depuis le téléphone (redimensionnée automatiquement) ou par URL |
| 📤 **Export** | Image PNG de la galerie, page HTML autonome, CSV (Excel), lien vers la galerie filtrée, sauvegarde JSON ré-importable |
| 📱 **PWA** | Installable (« Ajouter à l'écran d'accueil »), fonctionne hors ligne avec la dernière version chargée |

Les exports portent sur **les canettes affichées** (filtres compris), ou sur toute la collection si tu coches la case. Sur mobile, les fichiers s'ouvrent directement dans le menu de partage (WhatsApp, Messages…).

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

Tant que ces valeurs sont vides, l'appli tourne en **mode démo** : les données restent dans le navigateur. Tu peux ensuite les transférer avec *Exporter → Sauvegarde (JSON)* puis *Importer une sauvegarde* une fois connecté. Les photos sont alors envoyées dans Supabase.

### 3. Publier sur GitHub Pages

1. Fusionne le code sur la branche `main`.
2. Sur GitHub : **Settings → Pages → Build and deployment → Source : GitHub Actions**.
3. Chaque push sur `main` déploie le site (workflow [`.github/workflows/pages.yml`](.github/workflows/pages.yml)). Le site est à l'adresse `https://<utilisateur>.github.io/<dépôt>/`.

### 4. Utiliser

- Ouvre le site et clique sur l'icône 👤 en haut à droite pour te connecter. Les boutons **Ajouter**, **Modifier** et **Supprimer** apparaissent.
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

Puis ouvre http://localhost:8000.

## Structure

```
index.html              page unique
css/style.css           styles (thème sombre)
js/config.js            ⚙️ configuration Supabase + séries proposées
js/app.js               galerie, filtres, formulaires
js/store.js             accès aux données (Supabase ou mode démo)
js/export.js            exports PNG / HTML / CSV / JSON
js/ui.js                utilitaires (étoiles, couleurs, images)
sw.js                   service worker (hors ligne)
manifest.webmanifest    manifeste PWA
vendor/supabase.js      supabase-js v2 (copie locale, pour le hors ligne)
supabase/schema.sql     schéma de la base
```

---

*Projet de fan, sans lien avec Monster Beverage Corporation.*

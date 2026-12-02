# Benbow · Pointage

Site tout simple pour que l'équipe du Benbow pointe depuis son téléphone,
et que le patron télécharge l'Excel du mois pour le comptable.

- Mot de passe commun → « Qui suis-je ? » → **J'arrive / Je pars**
- On corrige soi-même un oubli ou une erreur (toucher un service, ou « + J'ai oublié de pointer »)
- **Récap** : total par employé, bouton **Télécharger Excel** (tout le monde), bouton **Fiche** par employé (fiche d'heure du mois), gestion des employés, historique

Coût : 0 € (Supabase + Cloudflare Pages gratuits), hors nom de domaine.

---

## Essayer tout de suite (mode démo)

Tant que `js/config.js` n'est pas rempli, le site marche en **mode démo** :
les données restent dans le navigateur (bandeau jaune en haut).

```bash
npx serve .
```
Puis ouvre l'adresse affichée (ex. http://localhost:3000). Mot de passe : `ilovebenbow`.

---

## Mise en ligne (≈ 20 minutes)

### 1. Créer la base de données (Supabase)
1. Va sur https://supabase.com → **Start your project** → connecte-toi avec GitHub.
2. **New project** : nom `benbow`, choisis un mot de passe de base (garde-le), région **West EU (Paris)** si proposée.
3. Une fois le projet prêt : menu de gauche **SQL Editor** → **New query**.
4. Copie tout le contenu de [`supabase/schema.sql`](supabase/schema.sql), colle-le, clique **Run**.
   Tu dois voir « Success ». Les 5 employés sont créés.
5. Menu **Project Settings → API** (ou **Data API**) : note
   - **Project URL** (ex. `https://abcd.supabase.co`)
   - la clé **anon / public** (longue chaîne qui commence par `eyJ…`)

### 2. Brancher le site sur la base
Ouvre [`js/config.js`](js/config.js) et remplace :
```js
export const SUPABASE_URL = 'https://abcd.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJ...';
export const APP_PASSWORD = 'ilovebenbow'; // change-le si tu veux
```
Le bandeau « Mode démo » disparaît : les données vont maintenant dans Supabase.

### 3. Mettre le code sur GitHub
1. Crée un dépôt sur https://github.com/new (par ex. `benbow-pointage`, **privé** conseillé).
2. Dans ce dossier :
   ```bash
   git remote add origin https://github.com/<ton-pseudo>/benbow-pointage.git
   git push -u origin main
   ```

### 4. Héberger gratuitement (Cloudflare Pages)
1. https://dash.cloudflare.com → crée un compte → **Workers & Pages** → **Create** → onglet **Pages** → **Connect to Git**.
2. Choisis le dépôt `benbow-pointage`.
3. Réglages de build : **Framework preset : None**, **Build command : (vide)**, **Build output directory : `/`**.
4. **Save and Deploy**. Le site est en ligne sur `benbow-pointage.pages.dev`.
5. À chaque `git push`, le site se met à jour tout seul.

### 5. Ton nom de domaine
Dans le projet Pages → **Custom domains** → **Set up a custom domain** → tape ton domaine
(ex. `pointage.benbow.fr`) et suis les instructions (ajouter un enregistrement CNAME chez
ton registrar, ou transférer la gestion DNS à Cloudflare — le plus simple).

### 6. Sur les téléphones
Ouvre le site → Partager → **Sur l'écran d'accueil** (iPhone) ou ⋮ → **Ajouter à l'écran d'accueil** (Android).
Ça fait une icône comme une appli. Le mot de passe et le prénom sont retenus.

---

## Bon à savoir
- **Pause Supabase** : un projet gratuit se met en pause après 7 jours sans aucune visite.
  En pratique avec des pointages tous les jours, ça n'arrive pas ; sinon, un clic sur
  « Restore » dans Supabase le relance.
- **Sécurité** : volontairement légère. Le mot de passe protège des curieux, pas d'un
  informaticien motivé. Pour le changer : `js/config.js` puis `git push`.
- **Modifier un employé** : Récap → Gérer les employés (renommer, couleur, retirer/réactiver).
  Un employé retiré reste dans les Excel des mois où il a travaillé.
- **Un service compte pour le jour où il commence** (18h → 2h = la soirée du début).
- **L'Excel du mois** : onglets *Totaux* (heures, dont nuit 22h-7h, dimanche, jours fériés), *Par semaine* (avec les heures au-delà de 35 h, à titre indicatif), un onglet par employé, et *Infos* (règles de calcul). Aucune paie n'est calculée : le comptable applique la convention collective.
- **La fiche d'heure** (bouton *Fiche* dans le Récap) : une ligne par jour du mois avec heure de début, heure de fin (en décimal : 18,5 = 18h30), pause, total journalier et « REPOS » les jours sans service. Les formules Excel restent actives : si tu tapes une pause (ex. 0,5), le total se recalcule.
- **Pause** : pendant le service, deux boutons « Pause » (devient « Reprendre ») et « Je pars ». La durée est calculée toute seule (arrondie à 5 min), déduite des heures partout, et se corrige en touchant le service.
- **Notifications** : bouton « Activer les notifications » sur la page de chaque employé. Pendant le service, une notification « En service depuis 19:00 » reste affichée (« En pause depuis… » pendant une pause) et disparaît au départ. Sur iPhone, il faut d'abord ajouter le site à l'écran d'accueil (iOS 16.4 ou plus).
- **Heures arrondies** : « J'arrive » et « Je pars » notent l'heure à la demi-heure la plus proche (18h14 → 18h00, 18h15 → 18h30).
- **Accès au Récap** : bouton « Récap du mois » sur l'écran « Qui suis-je ? », ou directement `ton-site/#recap` (à mettre en favori).

## Développement
```bash
npm test   # tests des calculs d'heures et de l'export (Node 18+)
```
Structure : `index.html`, `css/style.css`, `js/app.js` (écrans), `js/logic.js` (calculs, testés),
`js/export.js` (Excel), `js/db.js` (Supabase), `js/db-demo.js` (mode démo), `supabase/schema.sql`.

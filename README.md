# Benbow · Pointage

Site tout simple pour que l'équipe du Benbow pointe depuis son téléphone,
et que le patron télécharge l'Excel du mois pour le comptable.

- Mot de passe commun → « Qui suis-je ? » → **J'arrive / Je pars**
- On corrige soi-même un oubli ou une erreur (toucher un service, ou « + J'ai oublié de pointer »)
- **Récap du mois** : les heures de chacun, rien d'autre
- **Page Didier** (protégée par un code) : frise de la journée, mois (heures, signatures, Excel, fiches), employés, historique
- **Signature des heures** : Didier demande, chaque employé vérifie et signe ses heures du mois sur son téléphone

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
- **Modifier un employé** : Didier → Employés (renommer, couleur, supprimer).
  « Supprimer » efface pour de vrai quelqu'un qui n'a jamais pointé. S'il a des heures, il disparaît
  partout mais ses heures restent dans les Excel des mois où il a travaillé (« Anciens employés » pour le réactiver).
- **Un service compte pour le jour où il commence** (18h → 2h = la soirée du début).
- **L'Excel du mois** : onglets *Totaux* (heures, dont nuit 22h-7h, dimanche, jours fériés), *Par semaine* (avec les heures au-delà de 35 h, à titre indicatif), un onglet par employé, et *Infos* (règles de calcul). Aucune paie n'est calculée : le comptable applique la convention collective.
- **La fiche d'heure** (Didier → Mois → *Fiche*) : une ligne par jour du mois avec heure de début, heure de fin (en décimal : 18,5 = 18h30), pause, total journalier et « REPOS » les jours sans service. Les formules Excel restent actives : si tu tapes une pause (ex. 0,5), le total se recalcule.
- **Heures à la minute** : « J'arrive », « Je pars » et les pauses sont notés à la minute près, sans arrondi.
- **Pause** : pendant le service, deux boutons « Pause » (devient « Reprendre ») et « Je pars ». La durée est calculée toute seule, déduite des heures partout, et se corrige en touchant le service.
- **Notifications** : bouton « Activer les notifications » sur la page de chaque employé. Pendant le service, une notification « En service depuis 19:00 » reste affichée (« En pause depuis… » pendant une pause) et disparaît au départ. Sur iPhone, il faut d'abord ajouter le site à l'écran d'accueil (iOS 16.4 ou plus).
- **Accès au Récap** : bouton « Récap du mois » sur l'écran « Qui suis-je ? », ou directement `ton-site/#recap` (à mettre en favori).

## Page Didier
Lien « Didier → » sur l'écran « Qui suis-je ? ». Le code Didier est demandé, puis la page reste ouverte
sur cet onglet du navigateur jusqu'à « Verrouiller ». 5 codes faux de suite = 15 minutes d'attente.
- **Journée** : une barre par employé, de l'arrivée au départ (de 0h à 4h du matin le lendemain ; un service compte pour le jour où il commence). Toucher une barre pour corriger le service.
- **Mois** : heures, état de la signature (✔ signé / en attente / ⚠ modifié après signature), *Fiche* Excel (avec la mention « Signé électroniquement… » si c'est signé), *Voir signée* (page à imprimer ou enregistrer en PDF), Excel de tout le monde, et **Demander les signatures**.
- **Employés** : prénoms, couleurs, supprimer (voir plus haut), réinitialiser le code de signature d'un employé, changer le code Didier.
- **Historique** : qui a fait quoi (pointages, corrections, signatures, demandes).

Le code Didier n'est écrit nulle part dans le site : il est enregistré (chiffré) dans Supabase.
Pour le remettre à zéro en cas d'oubli : Supabase → SQL Editor →
`update secret_pins set pin_hash = extensions.crypt('NOUVEAU-CODE', extensions.gen_salt('bf')) where owner = 'boss';`

## Signature des heures
1. Didier → Mois → **Demander les signatures** : il choisit le mois, écrit son message, puis peut le partager sur WhatsApp.
2. Chaque employé voit le message en haut de sa page → **Voir et signer** : le détail de ses heures, la case « Je certifie… », sa signature au doigt et son **code à 4 chiffres** (choisi à sa première signature).
3. Didier voit qui a signé. Une demande envoyée par erreur s'annule dans l'onglet Mois → « Annuler la demande » (les signatures déjà faites restent). Si une heure est modifiée après la signature, elle passe en « ⚠ modifié » et l'employé doit signer à nouveau.

Ce qui rend la signature solide : le code est vérifié par Supabase (le site ne peut pas le lire),
les heures signées et la signature sont figées avec la date, et une signature ne peut être ni modifiée ni
effacée depuis le site. C'est une signature électronique simple (règlement européen eIDAS).
Si un employé a oublié son code : Didier → Employés → « Réinitialiser le code ».

Installation : coller une fois `supabase/migration-signatures.sql` puis `supabase/migration-annulation.sql` dans Supabase → SQL Editor → Run.

## Développement
```bash
npm test   # tests des calculs d'heures et de l'export (Node 18+)
```
Structure : `index.html`, `css/style.css`, `js/app.js` (écrans), `js/boss.js`, `js/boss-day.js`, `js/boss-month.js` (page Didier),
`js/sign.js` (signature), `js/logic.js` (calculs, testés), `js/export.js` (Excel, fiche signée), `js/db.js` (Supabase),
`js/db-demo.js` (mode démo ; code Didier de démo : `didier123`), `supabase/schema.sql`.

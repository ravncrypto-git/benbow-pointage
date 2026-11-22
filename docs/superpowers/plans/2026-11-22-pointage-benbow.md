# Pointage Benbow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Site mobile minimaliste où les employés du Benbow pointent arrivée/départ, corrigent librement, et où le patron télécharge un Excel mensuel.

**Architecture:** Site statique (un `index.html`, CSS, modules JS ES sans build) hébergé sur Cloudflare Pages ; données dans Supabase (tables `employees`, `shifts`, `history`) via `supabase-js` ; Excel généré dans le navigateur avec SheetJS. Toute la logique de calcul est dans un module pur testé avec `node --test`.

**Tech Stack:** HTML/CSS/JS vanilla (ES modules), supabase-js v2 (CDN jsdelivr, version épinglée `@supabase/supabase-js@2.45.4`), SheetJS (`xlsx@0.18.5` via cdnjs), Node ≥ 18 pour les tests (`node --test`).

**Spec:** `docs/superpowers/specs/2026-11-22-pointage-benbow-design.md`

## Global Constraints

- Textes de l'interface en français, ton simple et sympa.
- Mobile d'abord ; gros boutons ; aucun écran ne bloque un employé.
- Employés initiaux : Victor, Josh, Eliot, Noé, Geraldine (chacun une couleur distincte).
- Mot de passe commun par défaut : `ilovebenbow` (dans `js/config.js`), mémorisé en localStorage.
- Un service appartient au jour (Europe/Paris) de son arrivée.
- Bandeau « Tu as oublié de partir ? » si service ouvert depuis plus de 16 h.
- Bouton « Pas toi ? Changer » visible en haut de la page employé.
- Fichier export : `Benbow-heures-AAAA-MM.xlsx` ; feuille `Totaux` (Employé | Nb de services | Heures (hh:mm) | Heures (décimal)) + une feuille par employé (Date | Arrivée | Départ | Durée, total en bas).
- Fuseau d'affichage/export : `Europe/Paris`.
- Aucune dépendance installée côté site ; tout via CDN.
- Tous les accès localStorage dans try/catch.

## Review Focus

1. Service à cheval sur deux mois (31/10 22h → 01/11 02h) → compte entièrement en octobre. *(test Task 1)*
2. Service en cours (départ vide) → exclu des totaux, affiché « en cours » dans l'export. *(tests Task 1 et 2)*
3. Saisie manuelle avec départ avant arrivée → refusée avec message, rien d'enregistré. *(test Task 1 `validateShift`)*
4. Nuit du changement d'heure (25/10/2026, 22h → 2h) → durée réelle calculée sur les timestamps (5 h), date = 24/10. *(test Task 1)*
5. Double appui sur « J'arrive » → un seul service ouvert (bouton désactivé pendant la requête, et `clockIn` refuse s'il existe déjà un service ouvert). *(vérif manuelle Task 4)*
6. Employé archivé ayant travaillé dans le mois → présent dans l'export de ce mois. *(test Task 2)*

---

### Task 1: Logique pure (durées, mois, totaux, validation)

**Files:**
- Create: `package.json` (`{"type":"module","scripts":{"test":"node --test tests/"}}`), `.gitignore`
- Create: `js/logic.js`
- Test: `tests/logic.test.js`

**Interfaces:**
- Produces (dans `js/logic.js`, `Shift = {id, employee_id, start_at: ISOString, end_at: ISOString|null}`):
  - `durationMinutes(shift) -> number|null` (null si ouvert ; arrondi à la minute)
  - `formatHM(minutes) -> string` ("7h05", "0h00")
  - `toDecimalHours(minutes) -> number` (2 décimales)
  - `parisDateKey(iso) -> "AAAA-MM-JJ"` ; `parisMonthKey(iso) -> "AAAA-MM"` ; `parisTime(iso) -> "HH:MM"`
  - `shiftsInMonth(shifts, monthKey) -> Shift[]` (par mois Paris de `start_at`, triés par début)
  - `monthTotals(shifts, monthKey) -> Map<employee_id, {count, minutes}>` (services fermés uniquement)
  - `isForgottenOpen(shift, now: Date) -> boolean` (ouvert et > 16 h)
  - `validateShift({start_at, end_at}) -> string|null` (message d'erreur ou null)

- [ ] **Step 1: Write failing tests** dans `tests/logic.test.js` (node:test + node:assert) :
  - `durationMinutes({start_at:'2026-11-12T17:00:00Z', end_at:'2026-11-13T01:05:00Z'}) === 485`, et `null` si `end_at` null.
  - `formatHM(485) === '8h05'`, `formatHM(0) === '0h00'`, `toDecimalHours(485) === 8.08`.
  - `parisMonthKey('2026-10-31T21:00:00Z') === '2026-10'` ; un service 31/10 22h Paris → 01/11 02h est dans `shiftsInMonth(..., '2026-10')` et pas dans `'2026-11'`.
  - Changement d'heure : start `'2026-10-24T20:00:00Z'` (22h Paris), end `'2026-10-25T01:00:00Z'` (2h Paris) → `durationMinutes === 300`, `parisDateKey(start) === '2026-10-24'`.
  - `monthTotals` sur 2 services fermés + 1 ouvert du même employé → `{count:2, minutes:<somme>}`.
  - `isForgottenOpen` : ouvert depuis 17 h → true ; 15 h → false ; fermé → false.
  - `validateShift` : end avant start → `'Le départ doit être après l\'arrivée.'` ; start manquant → `'Il faut une heure d\'arrivée.'` ; durée > 24 h → `'Un service ne peut pas dépasser 24 h.'` ; valide ou end null → null.
- [ ] **Step 2:** `npm test` → FAIL (module introuvable).
- [ ] **Step 3: Implement** `js/logic.js` ; dates Paris via `Intl.DateTimeFormat('fr-CA', {timeZone:'Europe/Paris', ...})` (fr-CA donne AAAA-MM-JJ).
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** `git init` (si pas déjà fait), commit `feat: logique de calcul des heures`.

### Task 2: Construction de l'export Excel

**Files:**
- Modify: `js/logic.js` (ajout)
- Create: `js/export.js`
- Test: `tests/logic.test.js` (ajout)

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `buildExportSheets(employees, shifts, monthKey) -> Array<{name: string, rows: any[][]}>` dans `logic.js`. Première feuille `Totaux` : en-tête `['Employé','Nb de services','Heures (hh:mm)','Heures (décimal)']` puis une ligne par employé ayant ≥1 service dans le mois OU non archivé (ordre alphabétique). Puis une feuille par employé ayant ≥1 service : en-tête `['Date','Arrivée','Départ','Durée']`, lignes (`JJ/MM/AAAA`, `HH:MM`, `HH:MM` ou `'en cours'`, `formatHM` ou `''`), ligne finale `['Total','','',formatHM(total)]`. Noms de feuilles tronqués à 31 caractères.
  - `exportFileName(monthKey) -> 'Benbow-heures-AAAA-MM.xlsx'`
  - `downloadMonthExcel(employees, shifts, monthKey) -> void` dans `export.js` (utilise `window.XLSX` : `aoa_to_sheet`, `book_append_sheet`, `writeFile`).

- [ ] **Step 1: Write failing tests** : employé archivé avec un service en novembre → présent dans `Totaux` et a sa feuille ; employé actif sans service → ligne `Totaux` à `0`/`'0h00'`/`0`, pas de feuille ; service ouvert → `'en cours'` et exclu du total ; `exportFileName('2026-11') === 'Benbow-heures-2026-11.xlsx'`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: Implement** `buildExportSheets`, `exportFileName`, puis `downloadMonthExcel` (non testé en Node, mince wrapper).
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** commit `feat: export Excel mensuel`.

### Task 3: Base Supabase et accès données

**Files:**
- Create: `supabase/schema.sql`
- Create: `js/config.js`, `js/db.js`

**Interfaces:**
- Produces (`js/config.js`) : `export const SUPABASE_URL`, `SUPABASE_ANON_KEY` (placeholders `'A_REMPLIR'`), `APP_PASSWORD = 'ilovebenbow'`.
- Produces (`js/db.js`, toutes async, lèvent une `Error` lisible en français en cas d'échec) :
  - `listEmployees({includeArchived}) -> Employee[]` (`{id,name,color,archived}`)
  - `addEmployee(name, color)`, `updateEmployee(id, {name?, color?, archived?})`
  - `listShifts({from: ISO, to: ISO}) -> Shift[]` (filtre sur `start_at`)
  - `getOpenShift(employeeId) -> Shift|null`
  - `clockIn(employeeId, actorName)` (refuse si `getOpenShift` non nul) ; `clockOut(shiftId, actorName)`
  - `createShift(employeeId, start_at, end_at, actorName)`, `updateShift(id, {start_at, end_at}, actorName)`, `deleteShift(id, actorName)` — chacune écrit une ligne `history` (`action` ∈ `'arrivée'|'départ'|'ajout'|'modification'|'suppression'`, `details` = avant/après)
  - `listHistory(limit=100) -> History[]`

- [ ] **Step 1:** Écrire `schema.sql` : 3 tables (colonnes du spec, `uuid` par défaut `gen_random_uuid()`, `timestamptz`, `shifts.employee_id` FK `on delete restrict`, `history.shift_id` sans FK), index `shifts(start_at)`, RLS activée avec policies `select/insert/update/delete` ouvertes au rôle `anon` sur les 3 tables, et insertion des 5 employés avec couleurs (#3B82F6, #F97316, #22C55E, #8B5CF6, #EC4899).
- [ ] **Step 2:** Implémenter `config.js` et `db.js` (import ESM `https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm`).
- [ ] **Step 3: Vérifier** : `node --check js/db.js` et `node --check js/config.js` → aucune sortie ; relire `schema.sql` contre le spec (tables, colonnes, 5 employés).
- [ ] **Step 4:** commit `feat: schéma Supabase et accès données`.

### Task 4: Écrans employé (mot de passe, qui suis-je, pointage, corrections)

**Files:**
- Create: `index.html`, `css/style.css`, `js/app.js`

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces: `js/app.js` exporte rien ; gère des `<section data-screen="password|who|me|recap|employees|history">` affichées une à la fois via `show(screenName)`. Clés localStorage : `benbow.pw`, `benbow.me` (id employé).

- [ ] **Step 1: Implémenter** :
  - Écran mot de passe : champ + « Entrer » ; mauvais mdp → « Mauvais mot de passe 🙂 ». Si `benbow.pw === APP_PASSWORD`, sauter l'écran.
  - Écran « Qui suis-je ? » : un bouton par employé actif, fond = couleur. Si `benbow.me` valide, aller direct sur la page employé.
  - Page employé : en-tête « Salut <Nom> » + bouton « Pas toi ? Changer » (efface `benbow.me`, retour à « Qui suis-je ? ») ; gros bouton « J'arrive » / « Je pars (arrivé à HH:MM) », désactivé pendant la requête ; bandeau `isForgottenOpen` avec bouton « Corriger » ouvrant l'édition ; total du mois (`formatHM`) ; liste des services du mois (date, arrivée–départ, durée), tap → formulaire d'édition (`<input type="datetime-local">` arrivée/départ, « Enregistrer », « Supprimer » avec confirm) ; lien « + J'ai oublié de pointer » → même formulaire vide. Erreurs de `validateShift` affichées sous le formulaire. Lien vers le Récap en bas.
  - Conversion `datetime-local` ↔ ISO : l'heure saisie est interprétée en heure locale du téléphone (France).
- [ ] **Step 2: Vérifier** : remplir `config.js` avec un projet Supabase de test, servir avec `npx serve .` (ou `python -m http.server`), ouvrir en vue mobile ; scénario : mdp → Josh → J'arrive → Je pars → modifier l'heure → ajouter un oubli 18:00–02:00 → départ avant arrivée refusé → « Pas toi ? Changer » → Noé. Double-tap rapide sur « J'arrive » → un seul service en base. `npm test` toujours PASS.
- [ ] **Step 3:** commit `feat: écrans de pointage employé`.

### Task 5: Récap patron, gestion des employés, historique

**Files:**
- Modify: `index.html`, `css/style.css`, `js/app.js`

**Interfaces:**
- Consumes: `monthTotals`, `buildExportSheets`, `downloadMonthExcel`, fonctions de `db.js`.

- [ ] **Step 1: Implémenter** :
  - Récap : sélecteur de mois (`<input type="month">`, défaut mois courant), tableau Employé | Services | Heures, bouton « Télécharger Excel » (`downloadMonthExcel`), liens « Gérer les employés » et « Historique ».
  - Gérer les employés : liste avec renommer, couleur (`<input type="color">`), archiver/réactiver ; formulaire « Ajouter ».
  - Historique : 100 dernières lignes, « Noé a modifié le service de Josh du 12/11 — 15/11 à 14:32 ».
  - `actorName` = nom de l'employé courant (`benbow.me`), sinon `'Quelqu'un'`.
- [ ] **Step 2: Vérifier** : télécharger l'Excel du mois de test, l'ouvrir, contrôler feuille Totaux + feuilles employés et le service de nuit ; archiver un employé → disparaît de « Qui suis-je ? », reste dans l'Excel ; historique reflète les actions de Task 4.
- [ ] **Step 3:** commit `feat: récap, gestion employés et historique`.

### Task 6: Guide de mise en ligne

**Files:**
- Create: `README.md`

- [ ] **Step 1:** Écrire en français, pas-à-pas pour un débutant : créer le projet Supabase, exécuter `supabase/schema.sql` dans le SQL Editor, copier URL + clé anon dans `js/config.js`, changer le mot de passe, pousser sur GitHub, créer un projet Cloudflare Pages (sans build, dossier racine), brancher le nom de domaine, tester sur téléphone, « Ajouter à l'écran d'accueil ». Mentionner que le projet Supabase gratuit se met en pause après 7 jours sans activité (une simple visite le réveille).
- [ ] **Step 2: Vérifier** : chaque fichier cité existe ; `npm test` PASS.
- [ ] **Step 3:** commit `docs: guide de mise en ligne`.

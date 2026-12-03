# Page Didier et signature des heures — plan d'implémentation

> **Pour les agents :** sous-skill requis : superpowers:subagent-driven-development (recommandé) ou superpowers:executing-plans pour exécuter ce plan tâche par tâche. Les étapes utilisent des cases à cocher (`- [ ]`).

**Objectif :** ajouter une page Didier protégée par un code (Journée, Mois, Employés, Historique), réduire le Récap aux heures, et permettre à Didier de demander la signature électronique des heures du mois. Chaque employé signe avec son propre code.

**Architecture :**
- Site statique en modules ES : `app.js` pour l'interface, `logic.js` pour les fonctions pures et testées, `db.js` et `db-demo.js` pour les données.
- Les codes et les signatures passent par des fonctions SQL `security definer` dans Supabase. Le rôle anon ne peut ni lire les codes ni écrire directement une signature.
- Le nouveau code d'interface de la page Didier va dans `js/boss.js`, et l'écran de signature dans `js/sign.js`. Ainsi, `app.js` (578 lignes) ne grossit pas.

**Tech :** vanilla JS, supabase-js 2.45.4, SheetJS 0.18.5, Postgres et pgcrypto, `node --test`, puppeteer-core avec Edge pour l'e2e (scripts dans le scratchpad).

**Spec :** `docs/superpowers/specs/2026-12-03-page-didier-signature-design.md`

## Contraintes globales

- Seule la clé publique `sb_publishable_…` est utilisée. Jamais de service_role. Ne jamais lire `mdp database.txt`.
- Le SQL est livré dans `supabase/migration-signatures.sql` et reporté dans `supabase/schema.sql`. L'utilisateur le colle dans Supabase **avant** le push du code.
- Les codes employés font exactement 4 chiffres (`^[0-9]{4}$`). Le code Didier est un mot de passe choisi par l'utilisateur (6 à 64 caractères). Il est enregistré par une ligne SQL donnée **uniquement dans la conversation**, jamais dans le dépôt, car le dépôt est servi publiquement par Cloudflare Pages. Il n'y a pas d'écran de création du code Didier.
- Blocage : 5 erreurs en 15 minutes pour un même `owner`, avec le message « Trop d'essais, réessaie dans 15 minutes. ».
- Les heures sont à la minute, en heure de Paris. Une journée de la frise va de 06:00 à 06:00 le lendemain.
- Tout le texte de l'interface est en français. Le mode démo doit couvrir toutes les fonctions.
- Les commits se terminent par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Points à surveiller en revue

1. **Code faux** : une RPC qui lève une exception annule l'insertion dans `pin_failures`, et le blocage ne marcherait jamais. Les fonctions renvoient donc `jsonb {ok:false,error}` au lieu de lever. C'est testé en démo, et vérifié en production par un appel REST avec un mauvais code.
2. **Service en cours dans le mois au moment de signer** : `buildTimesheet` ne le compte pas. L'écran de signature affiche « Tu as un service en cours : termine-le avant de signer » et désactive Signer.
3. **Mois sans aucune heure** : on peut signer « 0h00 ». C'est permis, avec un snapshot qui ne contient que des jours REPOS.
4. **Heures modifiées après signature** : le hash recalculé diffère, et l'état passe à `stale` côté Didier et côté employé (le bandeau revient).
5. **Employé archivé ou changement de prénom** : le snapshot stocke le prénom au moment de signer. Le Mois liste aussi les employés archivés qui ont des heures, comme le Récap actuel.

---

### Tâche 1 : script SQL (codes, demandes, signatures)

**Fichiers :**
- Créer : `supabase/migration-signatures.sql`
- Modifier : `supabase/schema.sql` (ajouter le même contenu à la fin)

**Interfaces produites** (appelées par la tâche 3) :
- Tables :
  - `secret_pins(owner text pk, pin_hash text, created_at)` ;
  - `pin_failures(owner text, at timestamptz default now())`, avec index sur `(owner, at)` ;
  - `signature_requests(id uuid pk, month text check ~ '^\d{4}-\d{2}$', message text not null, created_at)` ;
  - `signatures(id uuid pk, employee_id uuid fk employees, month text, snapshot jsonb, total_hours numeric, snapshot_hash text, signature_png text, user_agent text, signed_at timestamptz default now())`.
- Droits :
  - RLS activé partout ;
  - anon : `select, insert` sur `signature_requests`, `select` sur `signatures`, rien sur `secret_pins` et `pin_failures`.
- Fonctions (`security definer`, `set search_path = public, extensions`, `grant execute … to anon`). Toutes renvoient `jsonb` :
  - `pin_status(p_owner text)` → `{ok:true, exists:bool}`
  - `check_boss_pin(p_pin text)` → `{ok}` ou `{ok:false,error:'Code incorrect.' | 'Trop d''essais, réessaie dans 15 minutes.'}`
  - `set_boss_pin(p_old text, p_new text)` → comme `check_boss_pin`, puis remplace le hash.
  - `reset_employee_pin(p_boss_pin text, p_employee uuid)` → vérifie le code Didier, supprime `secret_pins` de l'employé et écrit dans `history` (action `'code'`, `actor_name 'Didier'`, `details {employee_id}`).
  - `sign_month(p_employee uuid, p_pin text, p_month text, p_snapshot jsonb, p_total numeric, p_hash text, p_png text, p_ua text)`. Elle crée le code si l'employé n'en a pas, sinon elle le vérifie. Elle insère ensuite la signature, écrit dans `history` (action `'signature'`, `actor_name` = prénom de l'employé, `details {employee_id, month}`) et renvoie `{ok:true, signature:{id, signed_at}}`.
- Fonction interne `_verify_pin(owner, pin)`, sans grant :
  - format invalide (employé : 4 chiffres ; `'boss'` : 6 à 64 caractères) → `'Le code doit faire 4 chiffres.'` ou `'Code incorrect.'` ;
  - au moins 5 échecs en 15 minutes → blocage ;
  - hash différent → insère dans `pin_failures` et renvoie `'Code incorrect.'` ;
  - succès → efface les échecs de cet `owner`.
- Hachage : `crypt(p_pin, gen_salt('bf'))`. Vérification : `pin_hash = crypt(p_pin, pin_hash)`.

- [ ] **Étape 1 : écrire `migration-signatures.sql`** selon les interfaces ci-dessus. Il commence par `create extension if not exists pgcrypto;` et il est idempotent (`if not exists`, `create or replace`, `drop policy if exists`).
- [ ] **Étape 2 : relire le script** (pas de Postgres local). Vérifier :
  - aucune fonction ne fait `raise exception` sur un mauvais code ;
  - `grant execute` ne porte que sur les 6 fonctions publiques ;
  - `revoke all on secret_pins, pin_failures from anon`.
- [ ] **Étape 3 : commit** `feat(sql): codes, demandes et signatures des heures`.

### Tâche 2 : fonctions pures dans `logic.js`

**Fichiers :** modifier `js/logic.js`. Tests : `tests/logic.test.js`.

**Interfaces produites :**
- `timesheetSnapshot(employee, shifts, monthKey) → { month, name, days:[{date:'YYYY-MM-DD', start:'HH:MM'|null, end:'HH:MM'|null, pause_min:int|null, total_min:int, note:string}], total_min:int, open:boolean }`
  - Mêmes règles que `buildTimesheet` : jours REPOS, plusieurs services dans la journée, pause = durée totale − temps travaillé.
  - `open: true` s'il y a un service en cours dans le mois.
- `async snapshotHash(snapshot) → string`
  - Hex SHA-256 via `globalThis.crypto.subtle` de `JSON.stringify({month,days,total_min})`. Le `name` est exclu, pour qu'un changement de prénom ne rende pas la signature `stale`.
- `signatureState(signature|null, currentHash) → 'none'|'signed'|'stale'`
- `dayTimeline(shifts, employees, dayKey, now=new Date()) → { from:int, to:int, rows:[{employee, bars:[{shift, startMin, endMin, open:bool, pauseFromMin:int|null, label:string}]}] }`
  - Les minutes comptent depuis `dayKey` 06:00, heure de Paris.
  - Un service appartient au jour si son début est dans [06:00, 06:00 du lendemain).
  - Un service ouvert s'arrête à `now`.
  - `from`/`to` = min/max des barres arrondis à l'heure, avec par défaut 240 (10h) → 1200 (02h) et toujours au moins cette plage.
  - Les lignes couvrent les employés non archivés, plus les archivés qui ont une barre ce jour-là.
  - `label` vaut `'18h14 → 01h32 · pause 13 min · 7h05'` ; un service ouvert donne `'18h14 → en cours'`.
- `defaultSignMessage(monthKey) → string`
  - Exemple : `'Salut à tous, merci de vérifier et signer vos heures de novembre 2026 sur le site. Didier'`.
- `whatsappLink(message, url) → 'https://wa.me/?text=' + encodeURIComponent(message + '\n' + url)`

- [ ] **Étape 1 : tests qui échouent.**
  - `timesheetSnapshot` sur un mois avec un service 18:14→01:32 Paris le 3 novembre et une pause de 13 : jour `{date:'2026-11-03', start:'18:14', end:'01:32', pause_min:13, total_min:425}`, 30 jours, les autres jours `note:'REPOS'`, `total_min` 425.
  - Avec un service ouvert : `open === true`.
  - `snapshotHash` : identique pour deux snapshots égaux, différent si un `total_min` change, identique si seul `name` change ; 64 caractères hex.
  - `signatureState` : `(null,h)→'none'`, `({snapshot_hash:h},h)→'signed'`, `({snapshot_hash:'x'},h)→'stale'`.
  - `dayTimeline` :
    - service 18:14→01:32 le 2026-12-02 → `startMin 734`, `endMin 1172` ;
    - service commencé à 05:00 le 03/12 → appartient au 02/12 ;
    - service ouvert avec `now` = 20:00 → `endMin 840`, `open true` ;
    - `pause_started_at` 19:00 → `pauseFromMin 780` ;
    - jour vide → `from 240`, `to 1200` ;
    - employé archivé sans service → absent.
  - `whatsappLink('a b','https://x')` = `'https://wa.me/?text=a%20b%0Ahttps%3A%2F%2Fx'`.
- [ ] **Étape 2 :** `npm test` → les nouveaux tests échouent (fonctions non exportées).
- [ ] **Étape 3 : implémenter** dans `js/logic.js`. Réutiliser les fonctions internes de `buildTimesheet` (`addDaysKey`, `lastDayOfMonth`, `parisTime`, `durationMinutes`). Pour situer 06:00 Paris, réutiliser l'helper de conversion Paris déjà présent (voir `nightMinutes`).
- [ ] **Étape 4 :** `npm test` → tout passe (22 anciens tests et les nouveaux).
- [ ] **Étape 5 : commit** `feat(logic): snapshot, hash, frise du jour, message de signature`.

### Tâche 3 : accès aux données (`db.js`, `db-demo.js`)

**Fichiers :** modifier `js/db.js` et `js/db-demo.js`.

**Interfaces consommées :** les RPC de la tâche 1.

**Interfaces produites** (même signature dans les deux fichiers ; une erreur métier lève `Error(message)` avec le texte de la RPC) :
- `pinStatus(owner) → boolean`
- `checkBossPin(pin)`
- `setBossPin(oldPin, newPin)`
- `resetEmployeePin(bossPin, employeeId)`
- `signMonth({employeeId, pin, month, snapshot, totalHours, hash, png}) → {id, signed_at}` (le user-agent est ajouté ici)
- `listSignatures({ month } | { employeeId }) → [{id, employee_id, month, snapshot, total_hours, snapshot_hash, signature_png, signed_at}]`, triées par `signed_at` décroissant
- `latestSignatureRequest() → {id, month, message, created_at} | null`
- `createSignatureRequest(month, message, actorName)` → ligne créée, et entrée `history` (action `'demande'`, `details {month}`)

Démo : `mem.pins` (`{owner: pin}` en clair), `mem.pinFailures`, `mem.requests`, `mem.signatures`, avec les mêmes messages et le même blocage. `load()` complète ces clés si elles manquent.

- [ ] **Étape 1 : implémenter `db.js`.** Utiliser `sb.rpc(name, args)`. Si `data.ok === false`, lever `Error(data.error)`. Les erreurs réseau passent par `check`.
- [ ] **Étape 2 : implémenter `db-demo.js`** avec le même comportement.
- [ ] **Étape 3 :** `node --check js/db.js js/db-demo.js` et `npm test` → OK.
- [ ] **Étape 4 : commit** `feat(db): codes, demandes et signatures (Supabase + démo)`.

### Tâche 4 : page Didier (verrou, onglets Employés et Historique) et Récap réduit

**Fichiers :**
- Créer : `js/boss.js`
- Modifier : `index.html`, `js/app.js`, `css/style.css`

**Interfaces :**
- `app.js` exporte vers `boss.js` un petit contexte :
  - `initBoss({ db, $, toast, safely, escapeHtml, show, renderers, openShiftDialog })` ;
  - `boss.js` enregistre `renderers['boss-lock']` et `renderers.boss`.
- Le déverrouillage est stocké dans `sessionStorage['benbow.boss']`, qui contient le code validé (nécessaire pour `resetEmployeePin` et `setBossPin`).

- [ ] **Étape 1 : HTML.**
  - Écran `boss-lock` : titre « Didier », champ mot de passe (`type=password`), bouton Entrer, erreur.
  - Écran `boss` : « ← Retour », bouton « Verrouiller », barre d'onglets `Journée · Mois · Employés · Historique` (`data-tab`), un panneau par onglet.
  - Les contenus actuels de `employees` et `history` sont déplacés dans leurs panneaux. Les écrans `employees` et `history` sont supprimés, ainsi que leurs liens « ← Récap ».
  - « Qui suis-je ? » gagne le lien « Didier → » (`data-go="boss-lock"`).
- [ ] **Étape 2 : Récap réduit.**
  - Colonnes Employé, Services, Heures.
  - Retirer la colonne Fiche, `#recap-download` et les liens Gérer et Historique, ainsi que leurs handlers dans `app.js`. `downloadTimesheet` et `downloadMonthExcel` vont dans l'onglet Mois (tâche 6).
- [ ] **Étape 3 : `boss.js`.**
  - Verrou :
    - Entrer appelle `checkBossPin`, puis mémorise le code et fait `show('boss')` ;
    - Verrouiller efface le sessionStorage et revient à « Qui suis-je ? » ;
    - `renderers['boss-lock']` va directement à `boss` si le code est déjà mémorisé.
  - Onglets : l'onglet actif est mémorisé. Journée est l'onglet par défaut.
  - Le code existant Employés et Historique est déplacé de `app.js` vers `boss.js`, avec le même comportement. `ACTION_LABEL` gagne `'signature': 'a signé ses heures'`, `'demande': 'a demandé les signatures'` et `'code': 'a réinitialisé le code de'`.
  - Employés :
    - pour chaque ligne, `pinStatus(employee.id)` affiche « Code ✔ » ou « Pas de code » ;
    - le bouton « Réinitialiser le code » demande une confirmation puis appelle `resetEmployeePin` ;
    - bloc « Changer le code Didier » (ancien, nouveau, confirmation) → `setBossPin`.
- [ ] **Étape 4 : e2e démo** `boss.mjs` dans le scratchpad. PASS si :
  - code Didier de démo `didier123` (prérempli dans `mem.pins.boss`) : `faux` → « Code incorrect. » ; `didier123` → page ;
  - 5 mauvais codes → message de blocage ;
  - Employés : renommer et ajouter marchent ;
  - Historique s'affiche ;
  - Récap : pas de `#recap-download` ni de `.sheet-btn`.
- [ ] **Étape 5 :** `npm test` et anciens e2e `pause2.mjs`, `notif.mjs`, `minute.mjs` → toujours PASS.
- [ ] **Étape 6 : commit** `feat: page Didier protégée par code (employés, historique), récap réduit aux heures`.

### Tâche 5 : onglet Journée (frise)

**Fichiers :** modifier `js/boss.js`, `index.html`, `css/style.css`.

**Consomme :** `dayTimeline` (tâche 2), `openShiftDialog({ shift, employeeId, onDone })` (app.js), `db.listShifts`.

- [ ] **Étape 1 : panneau Journée.**
  - En haut : `‹`, libellé « Mardi 2 déc. », `›`, bouton « Aujourd'hui ».
  - Graduations toutes les 2 heures.
  - Une ligne par `rows[i]` : prénom, piste en `position:relative`, barres en `position:absolute`, avec `left/width` en % de `(to-from)`, couleur de l'employé et `title`=label.
  - Le label est aussi affiché sous la piste (mobile, pas de survol).
  - Une barre ouverte est rayée à droite et suivie de la mention « en cours ». Une pause en cours est hachurée à partir de `pauseFromMin`.
  - Une ligne sans barre affiche « repos ».
- [ ] **Étape 2 : chargement.**
  - `listShifts({from: jour 00:00Z − 1 jour, to: jour + 2 jours})`, filtré par `dayTimeline`.
  - Un clic sur une barre ouvre `openShiftDialog`, avec `onDone` qui redessine la frise.
- [ ] **Étape 3 : e2e démo** `timeline.mjs` (services créés via le localStorage démo). PASS si :
  - la barre du service 18:14→01:32 a un `left` d'environ (734−240)/(1200−240) ;
  - le service ouvert a la classe `open` ;
  - un clic ouvre `#shift-dialog` ;
  - `›` change le libellé du jour.
- [ ] **Étape 4 : commit** `feat: frise de la journée sur la page Didier`.

### Tâche 6 : onglet Mois (heures, signatures, demande, fiches)

**Fichiers :** modifier `js/boss.js`, `js/export.js`, `index.html`, `css/style.css`.

**Consomme :** `timesheetSnapshot`, `snapshotHash`, `signatureState`, `defaultSignMessage`, `whatsappLink`, `listSignatures({month})`, `createSignatureRequest`, `downloadMonthExcel`, `downloadTimesheet`.

**Produit :**
- `downloadTimesheet(employee, shifts, monthKey, signature = null)`. Si `signature` est fournie, une ligne A36 contient `Signé électroniquement par NOÉ le 01/12/2026 à 18h40 (réf. <8 premiers caractères de l'id>)` et la plage s'étend à A1:F36.
- `openSignedSheet(signature, employee)` : ouvre une fenêtre imprimable contenant le titre « Fiche d'heures — Novembre 2026 — Noé », le tableau du `snapshot`, le total, l'image de la signature, « Signé le … à … », la référence complète et le hash. Le tout lance `window.print()` au chargement.

- [ ] **Étape 1 : panneau Mois.**
  - Sélecteur de mois (par défaut : mois précédent si on est avant le 10, sinon mois courant).
  - Tableau Employé, Heures, Signature, Fiche. Pour chaque employé, la Signature est calculée avec `signatureState(dernière signature, await snapshotHash(timesheetSnapshot(...)))` :
    - `signed` → « ✔ Signé le 01/12 à 18h40 » ;
    - `stale` → « ⚠ Modifié après signature » ;
    - `none` → « En attente ».
  - Boutons : « Fiche » (Excel, avec la signature si `signed`) et « Voir signée » (si une signature existe, y compris `stale`).
  - Bouton « Télécharger Excel (tout le monde) ».
- [ ] **Étape 2 : demande.**
  - Le bouton « Demander les signatures » ouvre un `<dialog>` avec le mois et un textarea prérempli par `defaultSignMessage`.
  - Envoyer appelle `createSignatureRequest`, puis affiche un lien « Partager sur WhatsApp » (`whatsappLink(message, location.origin)`, `target=_blank`) et Fermer.
- [ ] **Étape 3 :** ajouter `openSignedSheet` et le paramètre `signature` de `downloadTimesheet` dans `export.js`.
- [ ] **Étape 4 : e2e démo** `month.mjs`. PASS si :
  - le mois montre « En attente » ;
  - la demande crée une entrée et le lien WhatsApp commence par `https://wa.me/?text=` ;
  - après une signature insérée en démo, « ✔ Signé » s'affiche ;
  - la Fiche Excel contient la ligne « Signé électroniquement » en A36 ;
  - après modification d'un service, « ⚠ Modifié après signature » s'affiche.
- [ ] **Étape 5 : commit** `feat: onglet Mois (état des signatures, demande + WhatsApp, fiche signée)`.

### Tâche 7 : côté employé (bandeau et écran de signature)

**Fichiers :**
- Créer : `js/sign.js`
- Modifier : `index.html`, `js/app.js`, `css/style.css`

**Consomme :** `latestSignatureRequest`, `listSignatures({employeeId})`, `pinStatus`, `signMonth`, `timesheetSnapshot`, `snapshotHash`, `signatureState`.

**Produit :** `initSign(ctx)`, qui enregistre `renderers.sign`, et `paintSignBanner(me)`, appelé par `paintMe`.

- [ ] **Étape 1 : bandeau.**
  - Il s'affiche si la dernière demande existe et que `signatureState` vaut `none` ou `stale` pour ce mois.
  - Texte : « **Didier** : <message> », avec le bouton « Voir et signer », ou « Signer à nouveau » si `stale`.
  - Si l'état vaut `signed`, la carte « Ce mois-ci » (ou une ligne sous le bandeau) affiche « ✔ Heures de novembre signées le … ».
- [ ] **Étape 2 : écran `sign`.**
  - Il affiche :
    - « ← Retour » ;
    - le titre « Mes heures de novembre 2026 » ;
    - le tableau du snapshot (date, arrivée, départ, pause, total) et le total en `formatHM` ;
    - la phrase « Une erreur ? Préviens Didier avant de signer. » ;
    - la case « Je certifie que ces heures sont exactes » ;
    - un canvas de signature (pointer events, `touch-action:none`, bouton Effacer) ;
    - le code (4 chiffres, ou « Choisis ton code » et « Confirme-le » si `pinStatus` est faux) ;
    - le bouton Signer.
  - Signer est désactivé tant que la case n'est pas cochée, que le canvas est vide ou que le code n'est pas au format. Il l'est aussi si `snapshot.open`, avec le message « Tu as un service en cours : termine-le avant de signer. ».
  - Le PNG est exporté en `toDataURL('image/png')` sur un canvas réduit à 600 px de large au maximum.
  - Une fois signé : toast « Heures signées, merci ! », retour à `me`, bandeau caché.
  - Une erreur (code faux, blocage) s'affiche sous le champ code.
- [ ] **Étape 3 : e2e démo** `sign.mjs`. PASS si :
  - le bandeau apparaît après une demande ;
  - Signer est désactivé sans case cochée ;
  - première signature avec 1111/1111 → signée, bandeau caché ;
  - signer à nouveau avec 2222 → « Code incorrect. » ;
  - après modification d'un service → le bandeau revient avec « Signer à nouveau » ;
  - après `resetEmployeePin` → « Choisis ton code » réapparaît ;
  - un service en cours → Signer est désactivé et le message s'affiche.
- [ ] **Étape 4 :** `npm test` et tous les e2e (`boss`, `timeline`, `month`, `sign`, `pause2`, `notif`, `minute`) → PASS.
- [ ] **Étape 5 : commit** `feat: bandeau de demande et signature des heures côté employé`.

### Tâche 8 : documentation et mise en ligne

**Fichiers :** modifier `README.md`.

- [ ] **Étape 1 :** README, avec trois sections : Page Didier (code créé à la première visite, onglets), Signature des heures (fonctionnement, valeur, réinitialisation d'un code), Mise à jour de la base (`migration-signatures.sql`).
- [ ] **Étape 2 :** demander à l'utilisateur de coller `supabase/migration-signatures.sql` dans Supabase, puis vérifier par REST avec la clé publique :
  - `rpc/pin_status` répond `{ok:true,…}` ;
  - `GET /signatures` → 200 ;
  - `POST /signatures` → refusé (401 ou 403) ;
  - `GET /secret_pins` → refusé.
- [ ] **Étape 3 :** commit `docs: page Didier et signature des heures`, puis push. Attendre que `js/boss.js` soit servi sur https://pointeurbenbow.biz.
- [ ] **Étape 4 : contrôle en production.** L'utilisateur colle aussi la ligne SQL du code Didier. Ensuite, la page Didier s'ouvre avec ce code : frise, Mois, Employés et Historique se chargent sans erreur console, en lecture seule, sans rien modifier.

# Page « Didier » et signature électronique des heures — design

Date : 2026-12-03

## Pourquoi

Didier (le patron) doit faire valider leurs heures par les employés à la fin de chaque mois, pour le comptable. Aujourd'hui, tout se fait sur papier.

Il veut aussi une page à lui qui regroupe trois choses :
- voir d'un coup d'œil qui est arrivé et parti quand ;
- gérer les employés ;
- consulter l'historique.

Le « Récap du mois » reste, mais il ne sert plus qu'à voir les heures de chacun.

## Objectifs

1. Ajouter un écran **Didier**, protégé par un code. Il contient :
   - une **vue journée** (frise visuelle des services) ;
   - le **mois** : heures, état des signatures, téléchargements Excel, demande de signature ;
   - la **gestion des employés** ;
   - l'**historique**.
2. Simplifier le **Récap du mois** : mois, et pour chaque employé ses services et ses heures. Rien d'autre : pas de boutons Fiche ni Excel, pas de liens vers la gestion ou l'historique.
3. Permettre à Didier d'envoyer **un message commun** qui demande à chacun de valider et signer ses heures d'un mois donné.
4. Permettre à chaque employé de **signer électroniquement** ses heures du mois, avec :
   - le détail des heures sous ses yeux ;
   - une case « je certifie » ;
   - une signature au doigt ;
   - son code personnel à 4 chiffres.

   Ce code est choisi par l'employé lui-même à sa première signature.
5. Rendre une signature **difficile à contester**. On doit savoir :
   - qui a signé (code vérifié côté serveur) ;
   - quoi (le détail des heures, figé dans la signature) ;
   - quand (heure du serveur).

   Une fois enregistrée, une signature n'est plus modifiable depuis le site.

## Hors champ

- Les notifications « push » qui arrivent site fermé, car elles demandent un serveur d'envoi. Le message s'affiche en bandeau à l'ouverture du site. Un bouton « Partager sur WhatsApp » permet de prévenir tout le monde.
- Un code pour pointer : « J'arrive », « Je pars » et « Pause » restent sans code.
- Une signature certifiée par un tiers (Yousign, etc.) et l'envoi d'emails.
- Une vraie sécurité de la gestion des employés et des services. Le code Didier est une barrière dans l'interface. La base reste ouverte au site comme aujourd'hui.

## Anti-objectifs (ce qui serait un échec même si ça marche)

- Ralentir le pointage quotidien.
- Une signature que n'importe qui peut faire, modifier ou effacer à la place de quelqu'un d'autre depuis le site.
- Une signature qui reste « valide » alors que les heures ont été modifiées après coup.

## Contraintes

- Le site reste statique (HTML/CSS/JS modules), hébergé sur Cloudflare Pages, avec Supabase.
- Les seules clés utilisées sont la clé publique déjà présente. Jamais de service_role.
- Les changements de base sont livrés en script SQL que l'utilisateur colle dans Supabase. Il faut le faire avant de pousser le code, sinon la production casse.
- Le mode démo (localStorage) doit tout supporter, pour les tests e2e.
- Les heures sont à la minute, en heure de Paris, et cohérentes avec `buildTimesheet`.

## Approches envisagées

1. **Codes vérifiés dans Supabase (choisi).**
   - Les codes sont hachés (pgcrypto) dans une table que le site ne peut pas lire.
   - Des fonctions SQL `security definer` vérifient le code et écrivent la signature.
   - La table des signatures est en lecture seule pour le site.
   - Coût : un script SQL de plus.
2. **Codes vérifiés dans le navigateur.**
   - C'est plus simple.
   - Mais un code à 4 chiffres haché et lisible se retrouve en quelques secondes, et une signature reste modifiable.
   - Écartée, car la signature serait contestable.
3. **Service de signature professionnel.**
   - Payant, il faut les emails, et ça se passe hors du site.
   - Écartée, car disproportionnée.

L'utilisateur a choisi l'approche 1.

## Décisions prises avec l'utilisateur

- Code à 4 chiffres par employé, demandé **uniquement pour signer**. Un mot de passe distinct, fourni par l'utilisateur, protège la page Didier.
- **Chaque employé choisit son code à sa première signature** : il le tape deux fois.
  - Didier peut réinitialiser le code d'un employé qui l'a oublié. Il ne voit jamais les codes.
  - Risque accepté : quelqu'un pourrait signer en premier à la place d'un employé qui n'a pas encore de code. L'employé le verrait en ouvrant sa page (« déjà signé »). Didier réinitialise alors le code et redemande la signature.
- Le Récap du mois reste, réduit aux heures.

## Le design

### Navigation

- L'écran « Qui suis-je ? » garde le lien « Récap du mois → » et gagne un lien « Didier → ».
- Le lien Didier ouvre un écran de code.
  - Le code Didier est un mot de passe choisi par l'utilisateur. Il est enregistré haché dans Supabase par une ligne SQL donnée hors du dépôt, et n'apparaît jamais dans le code du site.
  - Une fois le bon code tapé, la page reste déverrouillée pour l'onglet en cours (sessionStorage).
  - Bouton « Verrouiller » pour la refermer.
- La page Didier a quatre onglets en haut : **Journée · Mois · Employés · Historique**.

### Onglet Journée (vue visuelle)

```
‹  Mardi 2 déc.  ›
        10h   12h   14h   16h   18h   20h   22h   00h   02h
Noé     ·····██████████████····················
Josh    ··················████████████████████▶ en cours
Eliot   (repos)
```

- Une ligne par employé actif, avec une barre à sa couleur de l'arrivée au départ. Sous la barre ou au toucher : « 18h14 → 01h32 · pause 13 min · 7h05 ».
  - Un service en cours s'arrête à l'heure actuelle, avec la mention « en cours ».
  - Une pause en cours est hachurée à partir de `pause_started_at`.
  - Les pauses terminées n'ont pas de position (on ne stocke que leur durée) : elles sont seulement affichées en minutes.
- Le jour va de 6h à 6h le lendemain : le bar ferme tard, donc un service de nuit reste sur sa journée. L'axe s'adapte aux services du jour, avec par défaut 10h → 02h.
- Toucher une barre ouvre la fenêtre de correction existante (modifier ou supprimer).
- Navigation jour par jour avec ‹ ›, et un bouton « Aujourd'hui ».

### Onglet Mois

- Un sélecteur de mois.
- Un tableau avec, pour chaque employé : les heures, l'état de la signature et un bouton **Fiche**. L'état de la signature vaut :
  - « ✔ Signé le 01/12 à 18h40 » ;
  - « En attente » ;
  - « ⚠ Heures modifiées après signature ».
- Bouton « Télécharger Excel (tout le monde) », qui existe déjà.
- Bouton **« Demander les signatures »** : ouvre une fenêtre avec le mois et un message pré-rempli, que Didier peut modifier. Par exemple : « Salut à tous, merci de vérifier et signer vos heures de novembre sur le site avant le 5. Didier ».
  - Après l'envoi, la fenêtre affiche « Partager sur WhatsApp » (lien `https://wa.me/?text=` avec le message et l'adresse du site).
- Quand un employé a signé, sa Fiche Excel ajoute une ligne : « Signé électroniquement par NOÉ le 01/12/2026 à 18h40 (réf. xxxx) ».
- Bouton « Voir la fiche signée » : une page imprimable (tableau figé, signature dessinée, date, référence), à enregistrer en PDF avec Imprimer.

### Onglets Employés et Historique

Ce sont les écrans actuels déplacés ici, avec deux ajouts dans Employés :
- pour chaque employé, « Code : créé ✔ / pas encore » et un bouton « Réinitialiser le code » ;
- un bloc « Changer le code Didier ».

### Côté employé

- Si une demande de signature existe pour un mois et que l'employé n'a pas de signature valide pour ce mois, un bandeau apparaît en haut de sa page :
  > **Didier** : Salut à tous, merci de vérifier et signer vos heures de novembre… **[Voir et signer]**
- L'écran de signature affiche :
  - le détail jour par jour (date, arrivée, départ, pause, total, comme la fiche) et le total du mois ;
  - une case « Je certifie que ces heures sont exactes » ;
  - une zone pour signer au doigt (canvas) avec « Effacer » ;
  - le code : 4 chiffres, ou à la première fois « Choisis ton code » (tapé deux fois) ;
  - le bouton **Signer**.
- Si une heure est fausse, l'employé ne signe pas. Il passe par « J'ai oublié de pointer » ou prévient Didier. Le texte le dit : « Une erreur ? Préviens Didier avant de signer. »
- Après la signature : « ✔ Heures de novembre signées le 01/12 à 18h40 », visible dans la carte du mois.
- Si les heures du mois changent après la signature, la signature devient « à refaire » : le bandeau revient et Didier voit ⚠.

### Données (script `supabase/migration-signatures.sql`)

- `create extension if not exists pgcrypto;`
- `secret_pins(owner text primary key, pin_hash text not null, created_at)` : `owner` vaut l'id de l'employé, ou `'boss'` pour Didier. **Aucun droit pour anon.**
- `pin_failures(owner text, at timestamptz)` sert au blocage : après 5 erreurs en 15 minutes pour un même code, on refuse avec « Trop d'essais, réessaie dans 15 minutes ». Aucun droit pour anon.
- `signature_requests(id uuid, month text 'YYYY-MM', message text, created_at)` : anon peut lire et ajouter.
- `signatures(id uuid, employee_id, month text, snapshot jsonb, total_hours numeric, snapshot_hash text, signature_png text, user_agent text, signed_at timestamptz default now())` : **anon peut seulement lire**. On peut signer plusieurs fois le même mois, et c'est la plus récente qui compte.
- Fonctions `security definer`, appelables par anon :
  - `pin_status(owner) → boolean` indique si le code existe ;
  - `check_boss_pin(pin) → boolean` ;
  - `set_boss_pin(old_pin, new_pin)` ;
  - `reset_employee_pin(boss_pin, employee_id)` supprime le code de l'employé ;
  - `sign_month(employee_id, pin, new_pin_if_first, month, snapshot, total_hours, snapshot_hash, signature_png, user_agent) → signature`.
    - Si l'employé n'a pas de code, la fonction crée le code fourni.
    - Sinon, elle vérifie le code (avec le blocage).
    - Puis elle insère la signature.
- `snapshot` : ce que l'employé a vu, à savoir les jours de `buildTimesheet` (date, arrivée, départ, pause, total, note) et le total.
- `snapshot_hash` : un SHA-256 du snapshot, calculé dans le navigateur. Le site recalcule le hash des heures actuelles et le compare pour détecter « modifié après signature ».
- `history` enregistre « a signé ses heures de novembre », « a demandé les signatures », « a réinitialisé le code de ».

### Code

- `logic.js` gagne des fonctions pures, testées :
  - `timesheetSnapshot(employee, shifts, month)` ;
  - `dayTimeline(shifts, employees, day)`, qui place les barres en minutes depuis 6h ;
  - `signatureState(signature, currentHash)`, qui renvoie `signed | stale | none` ;
  - `whatsappLink(message, url)`.
- `db.js` et `db-demo.js` gagnent : requêtes et signatures (lecture), appels RPC (`sb.rpc`). La démo stocke ses codes en clair dans localStorage, ce qui est sans importance pour la démo.
- `export.js` gagne la ligne de signature dans la fiche, et la page imprimable.
- `index.html`, `app.js` et `style.css` gagnent les écrans `boss-lock`, `boss` (4 onglets) et `sign`, et le Récap simplifié.

## Laissé au constructeur

- Le découpage exact de `app.js` (un fichier `boss.js` séparé si `app.js` devient trop gros).
- Le rendu exact de la frise : des divs en CSS suffisent, pas besoin de bibliothèque.
- La taille et la compression du PNG de signature (viser moins de 50 Ko).

## Vérification

- Tests unitaires des nouvelles fonctions pures.
- Tests e2e en mode démo :
  - code Didier (création, puis bon et mauvais code) ;
  - frise ;
  - demande de signature et bandeau ;
  - première signature avec création du code ;
  - deuxième signature avec mauvais code ;
  - modification après signature, qui donne ⚠ ;
  - réinitialisation du code ;
  - Récap réduit aux heures.
- En production, après le SQL : vérifier par REST que `signatures` refuse un insert direct et que `secret_pins` est illisible.
- Pas de signature de test en production. Le site ne peut pas effacer une signature, et une signature de test resterait donc dans la base.

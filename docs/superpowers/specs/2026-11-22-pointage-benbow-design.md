# Pointage Benbow — Design

## Pourquoi
Les employés du Benbow (bar) envoient leurs heures au patron en fin de mois : c'est long et pénible.
On veut un site ultra simple où chacun pointe depuis son téléphone, et où le patron télécharge
un Excel pour le comptable. But : simplifier les emplois du temps, **pas** surveiller.

## Objectifs
- Pointer en 2 tapotements : choisir son prénom → « J'arrive » / « Je pars ».
- Corriger facilement après coup (oubli, retard de 5 min) : ajouter, modifier, supprimer un service.
- Export Excel mensuel en un clic.
- Gratuit (hors nom de domaine), sur le nom de domaine de Noé.

## Non-objectifs
- Pas de contrôle de présence (pas de GPS, pas de QR code).
- Pas de comptes individuels, pas de rôles : tout le monde peut tout voir et tout modifier.
- Pas de calcul de paie, d'heures sup ou de majorations (le comptable s'en charge).

## Anti-objectifs (échec même si ça marche)
- Interface chargée ou lente, trop d'écrans, trop de champs.
- Être relou : bloquer un employé parce qu'il a oublié de pointer.

## Approches envisagées
- **A. Site statique + Supabase — CHOISI.** Quelques fichiers HTML/CSS/JS, hébergés sur
  Cloudflare Pages (ou Vercel), données dans Supabase (offre gratuite), Excel généré dans le
  navigateur. Léger, rapide, facile à modifier.
- B. Google Sheets comme base via Apps Script : le patron voit tout dans un tableur, mais
  1–2 s de latence par action et branchement au nom de domaine bricolé.
- C. Application Next.js : surdimensionnée pour ce besoin.

## Écrans (mobile d'abord)
1. **Mot de passe** : un champ, mot de passe commun (ex. `ilovebenbow`). Retenu sur le
   téléphone (localStorage) pour ne pas le retaper.
2. **Qui suis-je ?** : un gros bouton coloré par employé (Victor, Josh, Eliot, Noé,
   Geraldine au départ). Le dernier prénom choisi est mémorisé sur le téléphone.
3. **Page employé** :
   - En haut, le prénom avec un bouton bien visible « Pas toi ? Changer » → retour à
     « Qui suis-je ? » (en cas de mauvais prénom choisi).
   - Gros bouton « J'arrive » (ou « Je pars » si un service est en cours, avec l'heure d'arrivée).
   - Total d'heures du mois.
   - Liste de ses services du mois ; toucher un service → modifier les heures ou supprimer.
   - Lien « + J'ai oublié de pointer » → saisir arrivée et départ à la main.
   - Si un service est resté ouvert depuis plus de 16 h : bandeau « Tu as oublié de partir ? »
     avec correction directe (aucun blocage).
4. **Récap (pour le patron, visible par tous)** : sélecteur de mois, total par employé,
   bouton « Télécharger Excel ». Petit lien « Gérer les employés » (ajouter, renommer,
   changer de couleur, archiver) et petit lien « Historique » (journal des modifications).

## Règles
- Un service = arrivée + départ (départ vide = en cours).
- Un service appartient au **jour de son arrivée** (18h → 2h compte pour la soirée du début).
- Plusieurs services par jour autorisés.
- Un employé archivé disparaît de « Qui suis-je ? » mais reste dans les exports passés.
- Chaque création, modification ou suppression est notée dans l'historique
  (qui l'a faite, sur quel service, quand) — affiché discrètement, juste pour lever les doutes.

## Export Excel (.xlsx)
- Feuille **Totaux** : Employé | Nb de services | Heures (hh:mm) | Heures (décimal).
- Une feuille **par employé** : Date | Arrivée | Départ | Durée — avec total en bas.
- Nom du fichier : `Benbow-heures-2026-11.xlsx`.

## Technique (choix de Claude)
- Front : HTML/CSS/JS vanilla, sans build. Librairies via CDN : `supabase-js`, `SheetJS` (xlsx).
- Supabase, tables :
  - `employees` (id, name, color, archived, created_at)
  - `shifts` (id, employee_id, start_at, end_at nullable, created_at, updated_at)
  - `history` (id, actor_name, action, shift_id, details jsonb, created_at)
- Le mot de passe commun est vérifié côté navigateur ; la clé Supabase publique est dans le
  code. Sécurité volontairement légère (protège des curieux, pas d'un informaticien motivé) —
  accepté vu la confiance au sein de l'équipe.
- Fuseau horaire : Europe/Paris pour l'affichage et l'export.
- Hébergement : Cloudflare Pages relié à un dépôt GitHub, nom de domaine pointé dessus.
- Un guide pas-à-pas (README) pour créer le projet Supabase, lancer le script SQL et déployer.

## Laissé au constructeur
- Palette de couleurs exacte, typographie, micro-animations (rester sobre).
- Arrondi des durées à l'affichage (à la minute).

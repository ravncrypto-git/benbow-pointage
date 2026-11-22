// À remplir avec les infos de ton projet Supabase (Project Settings > API).
export const SUPABASE_URL = 'https://wexgrnycddyvjwrohobf.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_SQcIwDe_d_cF8bF-BWSdFA_JONsoYHp';

// Tant que Supabase n'est pas rempli, le site tourne en « mode démo » (données gardées dans le navigateur).
export const IS_CONFIGURED = SUPABASE_URL.startsWith('http');

// Mot de passe commun demandé à l'entrée du site.
export const APP_PASSWORD = 'ilovebenbow';

// À remplir avec les infos de ton projet Supabase (Project Settings > API).
export const SUPABASE_URL = 'A_REMPLIR';
export const SUPABASE_ANON_KEY = 'A_REMPLIR';

// Tant que Supabase n'est pas rempli, le site tourne en « mode démo » (données gardées dans le navigateur).
export const IS_CONFIGURED = SUPABASE_URL.startsWith('http');

// Mot de passe commun demandé à l'entrée du site.
export const APP_PASSWORD = 'ilovebenbow';

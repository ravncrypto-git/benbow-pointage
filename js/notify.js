// Notification « service en cours » : affichée pendant le service, mise à jour en pause, retirée au départ.
// Fonctionne sans serveur : elle est mise à jour quand l'employé agit ou ouvre le site sur son téléphone.
import { serviceNotification } from './logic.js';

const TAG = 'benbow-service';
const K_NOTIF = 'benbow.notif';
const read = () => { try { return localStorage.getItem(K_NOTIF) === '1'; } catch { return false; } };
const write = (on) => { try { on ? localStorage.setItem(K_NOTIF, '1') : localStorage.removeItem(K_NOTIF); } catch { /* ignoré */ } };

let regPromise = null;
function registration() {
  if (!('serviceWorker' in navigator)) return Promise.resolve(null);
  regPromise ??= navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).catch(() => null);
  return regPromise;
}

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

/**
 * 'on' | 'off' (proposer le bouton) | 'denied' (bloquées dans les réglages)
 * | 'ios-install' (iPhone : ajouter à l'écran d'accueil d'abord) | 'unsupported'.
 */
export function notifState() {
  if (!('Notification' in window) || !('serviceWorker' in navigator)) {
    return isIos() && !isStandalone() ? 'ios-install' : 'unsupported';
  }
  if (Notification.permission === 'denied') return 'denied';
  return Notification.permission === 'granted' && read() ? 'on' : 'off';
}

/** Demande l'autorisation (doit être appelé depuis un appui). Renvoie le nouvel état. */
export async function enableNotifications() {
  if (!('Notification' in window)) return notifState();
  await registration();
  const perm = await Notification.requestPermission();
  write(perm === 'granted');
  return notifState();
}

export function disableNotifications() {
  write(false);
  return clearServiceNotification().then(notifState);
}

/** Affiche / met à jour / retire la notification selon le service ouvert (null = pas de service). */
export async function syncServiceNotification(shift, employeeName) {
  if (notifState() !== 'on') return;
  const reg = await registration();
  if (!reg) return;
  const n = serviceNotification(shift);
  if (!n) return clearServiceNotification();
  await reg.showNotification(`${n.title} · ${employeeName}`, {
    body: n.body,
    tag: TAG,
    renotify: false,
    silent: true,
    requireInteraction: true,
    timestamp: new Date(shift.pause_started_at || shift.start_at).getTime(),
    icon: 'icons/icon-192.png',
    badge: 'icons/badge-96.png',
    data: { shiftId: shift.id },
  }).catch(() => {});
}

export async function clearServiceNotification() {
  const reg = await registration();
  if (!reg) return;
  for (const n of await reg.getNotifications({ tag: TAG })) n.close();
}

// Enregistre le service worker dès le chargement si les notifications sont activées.
if (read()) registration();

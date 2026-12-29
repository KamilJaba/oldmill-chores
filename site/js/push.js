// Phone alerts on this device: asking permission, and the address the server sends to.
import { SUPABASE_KEY, SUPABASE_URL } from '../config.js';

export const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
export const installed = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
export const permission = () => (canPush ? Notification.permission : 'default');

// The Done button on an alert works while the app is closed, so the background script has to know where the server is.
// It also keeps a copy of the app for when there's no connection, so it's set up on every phone.
const ready = 'serviceWorker' in navigator ? navigator.serviceWorker.register(`sw.js?${new URLSearchParams({ url: SUPABASE_URL, key: SUPABASE_KEY })}`).then(() => navigator.serviceWorker.ready) : null;
ready?.catch(() => { /* reported when someone turns alerts on */ });
/** Asks the background script to look for a newer version of the app. */
export const checkForUpdate = async () => { try { await ready; if (ready) (await navigator.serviceWorker.ready).active.postMessage({ check: true }); } catch { /* private browsing and the like */ } };
navigator.serviceWorker?.addEventListener('controllerchange', checkForUpdate); // a new background script took over: the old one may not have understood

const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0));
const pack = (sub) => { const { endpoint, keys } = sub.toJSON(); return { endpoint, p256dh: keys.p256dh, auth: keys.auth }; };

export async function currentSub() { return canPush ? (await (await ready).pushManager.getSubscription()) : null; }

/** Must be called straight from a tap, or iPhones won't ask. */
export async function subscribe(key) {
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications weren’t allowed, so alerts are still off.');
  const { pushManager } = await ready;
  let sub = await pushManager.getSubscription();
  const used = sub?.options?.applicationServerKey;
  if (used && new Uint8Array(used).join() !== bytes(key).join()) { await sub.unsubscribe(); sub = null; }
  const slow = new Promise((_, no) => { setTimeout(no, 60_000); }); // a new browser can need 30 seconds, but bad signal can hang for good
  try { sub ??= await Promise.race([pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }), slow]); }
  catch { throw new Error('This phone couldn’t set up alerts. Check your connection and try again.'); }
  return pack(sub);
}

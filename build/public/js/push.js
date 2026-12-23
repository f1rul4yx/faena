// Gestión de Web Push desde el navegador
import { post, errorMessage } from './api.js';
import { toast } from './ui.js';

export function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

export function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

async function getRegistration() {
  if (!('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.ready;
  } catch {
    return null;
  }
}

export async function getPushSubscription() {
  if (!pushSupported()) return null;
  const reg = await getRegistration();
  if (!reg) return null;
  try { return await reg.pushManager.getSubscription(); } catch { return null; }
}

export async function enablePush(ctx) {
  if (!pushSupported()) {
    toast('Este navegador no permite notificaciones push. En iPhone/iPad añade la app a la pantalla de inicio primero.', 'error', 6000);
    return false;
  }
  const publicKey = ctx.state.features && ctx.state.features.push_public_key;
  if (!publicKey) {
    toast('El servidor no tiene Web Push configurado', 'error');
    return false;
  }
  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      toast(permission === 'denied'
        ? 'Has bloqueado las notificaciones. Actívalas en los ajustes del navegador.'
        : 'No se ha concedido permiso para las notificaciones', 'error', 5000);
      return false;
    }
    const reg = await getRegistration();
    if (!reg) { toast('No se pudo preparar el service worker', 'error'); return false; }
    let subscription = await reg.pushManager.getSubscription();
    if (!subscription) {
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }
    const json = subscription.toJSON();
    await post('/push/subscribe', {
      endpoint: json.endpoint,
      keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
      user_agent: navigator.userAgent,
    });
    await ctx.refreshSession();
    toast('Notificaciones activadas en este dispositivo ✅', 'success');
    return true;
  } catch (err) {
    toast(errorMessage(err), 'error', 5000);
    return false;
  }
}

export async function disablePush(ctx) {
  try {
    const subscription = await getPushSubscription();
    if (subscription) {
      try { await post('/push/unsubscribe', { endpoint: subscription.endpoint }); } catch { /* seguimos */ }
      try { await subscription.unsubscribe(); } catch { /* nada */ }
    }
    await ctx.refreshSession();
    toast('Notificaciones desactivadas en este dispositivo');
    return true;
  } catch (err) {
    toast(errorMessage(err), 'error');
    return false;
  }
}

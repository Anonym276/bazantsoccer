/** Lokální oznámení o dokončeném tréninku (Capacitor na mobilu, Web Notification v prohlížeči). */
const hashId = (s: string) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return (h % 2000000000) + 1; };

export async function scheduleTrainingDone(cardId: string, title: string, body: string, at: number) {
  if (typeof window === 'undefined') return;
  try {
    const { Capacitor } = await import('@capacitor/core');
    if (Capacitor.isNativePlatform()) {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      const perm = await LocalNotifications.requestPermissions();
      if (perm.display !== 'granted') return;
      await LocalNotifications.schedule({ notifications: [{ id: hashId('train:' + cardId), title, body, schedule: { at: new Date(at), allowWhileIdle: true } }] });
      return;
    }
  } catch { /* spadne na web variantu */ }
  try {
    if (!('Notification' in window)) return;
    if (Notification.permission === 'default') await Notification.requestPermission();
    if (Notification.permission !== 'granted') return;
    const delay = Math.max(0, at - Date.now());
    if (delay > 2147000000) return;
    window.setTimeout(() => { try { new Notification(title, { body }); } catch { /* */ } }, delay);
  } catch { /* */ }
}

export async function cancelTrainingDone(cardId: string) {
  try {
    const { Capacitor } = await import('@capacitor/core');
    if (!Capacitor.isNativePlatform()) return;
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    await LocalNotifications.cancel({ notifications: [{ id: hashId('train:' + cardId) }] });
  } catch { /* */ }
}

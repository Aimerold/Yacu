/**
 * @deprecated Ce module de compatibilité est conservé temporairement pour
 * ne pas casser d'éventuelles importations externes. Le système de notifications
 * est désormais centralisé dans :
 * - `src/features/notifications/hooks/usePushNotifications.ts` (React)
 * - `src/lib/notifications.ts` (logique technique)
 *
 * N'ajoutez plus de logique ici.
 */

import {
  addNotificationResponseListener,
  initializeNotifications,
  registerAndSavePushToken,
} from '@/lib/notifications';

export const configurePushNotifications = addNotificationResponseListener;
export const registerPushToken = registerAndSavePushToken;
export { initializeNotifications };

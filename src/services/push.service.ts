/**
 * Ce module est désormais un point d'entrée de compatibilité vers
 * `src/lib/notifications.ts`. Il conserve les mêmes signatures publiques
 * pour ne pas casser les importations existantes.
 */
export {
  addNotificationResponseListener as configurePushNotifications,
  initializeNotifications,
  registerAndSavePushToken as registerPushToken,
} from '@/lib/notifications';

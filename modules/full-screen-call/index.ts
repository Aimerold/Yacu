import { requireNativeModule } from 'expo-modules-core';
import type { FullScreenCallNativeModule } from './src/FullScreenCall.types';

/**
 * Module natif minimal pour afficher une notification plein écran
 * lors d'un appel entrant sur Android.
 *
 * Sur iOS, ce module est un no-op : l'app affiche une notification standard
 * en attendant l'intégration CallKit (P1-5).
 */
const FullScreenCall = requireNativeModule<FullScreenCallNativeModule>(
  'FullScreenCall'
);

export default FullScreenCall;

export type {
  FullScreenCallNativeModule,
  IncomingCallNotificationData,
} from './src/FullScreenCall.types';

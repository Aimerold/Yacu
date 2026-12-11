import { registerGlobals } from '@livekit/react-native';
import { Stack } from 'expo-router';
import { Platform } from 'react-native';

// LiveKit recommande d'appeler registerGlobals() une seule fois au démarrage
// de l'application, avant toute utilisation de WebRTC. Ce polyfill est
// réservé aux plateformes natives (iOS/Android) car le Web fournit déjà
// les API WebRTC natives.
if (Platform.OS !== 'web') {
  registerGlobals();
}

export default function RootLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}

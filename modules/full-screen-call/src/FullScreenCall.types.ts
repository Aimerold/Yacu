/**
 * Données passées au module natif pour afficher l'appel entrant plein écran.
 */
export type IncomingCallNotificationData = {
  /** Titre affiché dans la notification. */
  title: string;
  /** Corps affiché dans la notification. */
  body: string;
  /** Identifiant de l'appel. */
  callId: string;
  /** Identifiant de la conversation. */
  conversationId: string;
};

/**
 * Interface du module natif `FullScreenCall` exposé par expo-modules-core.
 */
export type FullScreenCallNativeModule = {
  /**
   * Affiche une notification plein écran pour un appel entrant.
   * Nécessite la permission android.permission.USE_FULL_SCREEN_INTENT.
   *
   * Le tap sur la notification ouvre l'application via le deep link
   * `yacu://call/{callId}?conversationId={conversationId}`.
   */
  presentFullScreenIncomingCall: (
    data: IncomingCallNotificationData
  ) => void;

  /**
   * Supprime la notification plein écran d'appel entrant affichée par le
   * module natif. Permet d'arrêter la sonnerie native quand l'appel est pris
   * en charge par l'interface React Native.
   */
  dismissFullScreenIncomingCall: () => void;

  /**
   * Vérifie si l'application peut utiliser les full-screen intents.
   * Sur Android < 14, retourne toujours true si la permission est déclarée.
   * Sur Android 14+, retourne true uniquement si l'utilisateur a accordé
   * la permission dans les paramètres système.
   */
  canUseFullScreenIntent: () => boolean;

  /**
   * Demande la permission USE_FULL_SCREEN_INTENT sur Android 14+.
   * Retourne true si déjà accordée, false si la boîte de dialogue a été
   * affichée ou si la permission est refusée.
   */
  requestFullScreenIntentPermission: () => Promise<boolean>;

  /**
   * Ouvre les paramètres système de l'application.
   */
  openAppSettings: () => void;
};

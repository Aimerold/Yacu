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
   */
  presentFullScreenIncomingCall: (
    data: IncomingCallNotificationData
  ) => void;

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

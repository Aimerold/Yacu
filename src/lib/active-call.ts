let activeCallId: string | null = null;

/**
 * Mémorise l'identifiant de l'appel actuellement affiché dans CallScreen.
 * Utilisé pour éviter d'afficher IncomingCallModal quand CallScreen est déjà
 * ouvert pour le même appel.
 */
export function setActiveCallId(callId: string | null): void {
  activeCallId = callId;
}

export function getActiveCallId(): string | null {
  return activeCallId;
}

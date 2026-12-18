/**
 * Durée maximale de sonnerie côté client avant de marquer un appel comme
 * manqué. Cette valeur doit rester synchronisée avec la migration serveur
 * `expire_stale_calls` qui nettoie les appels restés en `ringing`.
 */
export const CALL_RINGING_TIMEOUT_SECONDS = 45;

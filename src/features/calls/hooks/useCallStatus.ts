import { CALL_RINGING_TIMEOUT_SECONDS } from '@/features/calls/config';
import { supabase } from '@/lib/supabase';
import { dismissNotificationsByCallId } from '@/lib/notifications';
import { CallError, markCallMissed } from '@/services/call.service';
import * as Sentry from '@sentry/react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export type UseCallStatusOptions = {
  callId: string | undefined;
  /** null tant que le rôle n'est pas déterminé. */
  isCaller: boolean | null;
  /** Statut initial connu, si déjà chargé. */
  initialStatus?: string | null;
  /** Appelé quand le statut devient terminal. */
  onTerminal: (status: string) => void;
  /** Appelé quand l'appel est accepté. */
  onAccepted: () => void;
  /** Mode groupe : pas de timeout de sonnerie, pas d'appel à endCall,
   *  et onAccepted n'est pas déclenché. */
  isGroup?: boolean;
};

export type UseCallStatusResult = {
  callStatus: string | null;
  hasAccepted: boolean;
  error: string;
};

const CALL_TIMEOUT_MS = CALL_RINGING_TIMEOUT_SECONDS * 1000;

const TERMINAL_STATUSES = [
  'declined',
  'cancelled',
  'missed',
  'ended',
  'failed',
  'busy',
];

// `ongoing` est un statut actif (non terminal) au même titre que `ringing`
// et `accepted`. Il n'apparaît donc pas dans TERMINAL_STATUSES.

/**
 * Suit le statut d'un appel via Supabase Realtime, déclenche les actions
 * associées aux transitions (accepté, terminal) et gère le timeout de sonnerie.
 *
 * `initialStatus` peut arriver après le premier rendu (chargement asynchrone
 * du rôle et du statut dans l'écran d'appel). Le statut exposé est donc dérivé
 * : `realtimeStatus ?? initialStatus`. Ainsi, dès que le statut initial est
 * connu, l'interface peut afficher les boutons Accepter/Refuser.
 *
 * Le statut Realtime est stocké avec le callId auquel il appartient, ce qui
 * permet d'ignorer automatiquement l'état de l'appel précédent quand le
 * callId change, sans avoir besoin d'un effet de réinitialisation.
 */
export function useCallStatus({
  callId,
  isCaller,
  initialStatus = null,
  onTerminal,
  onAccepted,
  isGroup = false,
}: UseCallStatusOptions): UseCallStatusResult {
  const [realtimeStatus, setRealtimeStatus] = useState<{
    callId: string;
    status: string;
  } | null>(null);
  const [error, setError] = useState('');

  const mountedRef = useRef(true);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notifiedAcceptedRef = useRef(false);
  const notifiedTerminalRef = useRef(false);

  const removeChannel = useCallback(() => {
    const current = channelRef.current;
    channelRef.current = null;
    if (current) {
      void supabase.removeChannel(current);
    }
  }, []);

  const clearRingingTimeout = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  }, []);

  // Dès que l'identifiant d'appel change, on réinitialise les notifications et
  // on libère les ressources de l'appel précédent. On ne modifie pas ici
  // `realtimeStatus` : le fait de stocker celui-ci avec son callId permet de
  // l'ignorer automatiquement pour le nouvel appel.
  useEffect(() => {
    notifiedAcceptedRef.current = false;
    notifiedTerminalRef.current = false;
    clearRingingTimeout();
    removeChannel();
  }, [callId, clearRingingTimeout, removeChannel]);

  const callStatus = useMemo(() => {
    if (realtimeStatus && realtimeStatus.callId === callId) {
      return realtimeStatus.status;
    }
    return initialStatus ?? null;
  }, [realtimeStatus, callId, initialStatus]);
  const hasAccepted = callStatus === 'accepted';

  // Notifie les transitions importantes une seule fois par appel.
  useEffect(() => {
    if (!callStatus || !callId) return;

    // Breadcrumb Sentry pour suivre les changements d'état d'appel.
    // Ne modifie aucune logique métier.
    if (!__DEV__) {
      Sentry.addBreadcrumb({
        category: 'call',
        type: 'debug',
        message: `Call ${callId} status changed to ${callStatus}`,
        data: { callId, status: callStatus, isCaller },
        level: 'info',
      });
    }

    if (TERMINAL_STATUSES.includes(callStatus)) {
      if (!notifiedTerminalRef.current) {
        notifiedTerminalRef.current = true;
        clearRingingTimeout();
        if (callId) {
          void dismissNotificationsByCallId(callId);
        }
        // On libère le canal Realtime dès qu'un statut terminal est connu, pour
        // ne pas propager d'événements fantômes vers le prochain appel.
        removeChannel();
        onTerminal(callStatus);
      }
      return;
    }

    if (callStatus === 'accepted' && !notifiedAcceptedRef.current && !isGroup) {
      notifiedAcceptedRef.current = true;
      clearRingingTimeout();
      if (callId) {
        void dismissNotificationsByCallId(callId);
      }
      onAccepted();
    }
  }, [
    callStatus,
    callId,
    isCaller,
    isGroup,
    clearRingingTimeout,
    removeChannel,
    onTerminal,
    onAccepted,
  ]);

  useEffect(() => {
    if (!callId) return;

    // Si le canal existe déjà pour ce callId, on ne fait rien.
    if (channelRef.current) {
      return;
    }

    const channel = supabase
      .channel(`call-status:${callId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'calls',
          filter: `id=eq.${callId}`,
        },
        (payload) => {
          if (!mountedRef.current) return;

          const updatedCall = payload.new as { status: string };
          // On associe explicitement le statut au callId pour éviter qu'un
          // événement retardé ou un changement d'appel ne mélange les états.
          setRealtimeStatus({ callId, status: updatedCall.status });
        }
      )
      .subscribe();

    channelRef.current = channel;

    return () => {
      removeChannel();
    };
  }, [callId, removeChannel]);

  useEffect(() => {
    if (
      !callId ||
      isCaller !== true ||
      hasAccepted ||
      callStatus !== 'ringing' ||
      isGroup
    ) {
      clearRingingTimeout();
      return;
    }

    timeoutRef.current = setTimeout(async () => {
      try {
        await markCallMissed(callId, 'timeout');
      } catch (error) {
        // Si l'appel a déjà été accepté entre-temps, le timeout est obsolète.
        // On ignore silencieusement pour ne pas afficher d'erreur à l'utilisateur.
        const code =
          error instanceof CallError
            ? error.code
            : error instanceof Error
              ? error.message
              : '';

        if (code.includes('call_already_accepted')) {
          return;
        }

        if (mountedRef.current) {
          setError('Unable to finish the call timeout.');
        }
      }
    }, CALL_TIMEOUT_MS);

    return () => clearRingingTimeout();
  }, [callId, isCaller, hasAccepted, callStatus, isGroup, clearRingingTimeout]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearRingingTimeout();
      removeChannel();
    };
  }, [clearRingingTimeout, removeChannel]);

  return { callStatus, hasAccepted, error };
}

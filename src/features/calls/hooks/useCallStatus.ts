import { supabase } from '@/lib/supabase';
import { dismissNotificationsByCallId } from '@/lib/notifications';
import { markCallMissed } from '@/services/call.service';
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
};

export type UseCallStatusResult = {
  callStatus: string | null;
  hasAccepted: boolean;
  error: string;
};

const CALL_TIMEOUT_MS = 45 * 1000;

const TERMINAL_STATUSES = [
  'declined',
  'cancelled',
  'missed',
  'ended',
  'failed',
  'busy',
];

/**
 * Suit le statut d'un appel via Supabase Realtime, déclenche les actions
 * associées aux transitions (accepté, terminal) et gère le timeout de sonnerie.
 *
 * `initialStatus` peut arriver après le premier rendu (chargement asynchrone
 * du rôle et du statut dans l'écran d'appel). Le statut exposé est donc dérivé
 * : `realtimeStatus ?? initialStatus`. Ainsi, dès que le statut initial est
 * connu, l'interface peut afficher les boutons Accepter/Refuser.
 */
export function useCallStatus({
  callId,
  isCaller,
  initialStatus = null,
  onTerminal,
  onAccepted,
}: UseCallStatusOptions): UseCallStatusResult {
  const [realtimeStatus, setRealtimeStatus] = useState<string | null>(null);
  const [error, setError] = useState('');

  const mountedRef = useRef(true);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notifiedAcceptedRef = useRef(false);
  const notifiedTerminalRef = useRef(false);

  const callStatus = useMemo(
    () => realtimeStatus ?? initialStatus ?? null,
    [realtimeStatus, initialStatus]
  );
  const hasAccepted = callStatus === 'accepted';

  // Réinitialise les notifications quand l'appel change.
  useEffect(() => {
    notifiedAcceptedRef.current = false;
    notifiedTerminalRef.current = false;
  }, [callId]);

  const clearRingingTimeout = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  }, []);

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
        onTerminal(callStatus);
      }
      return;
    }

    if (callStatus === 'accepted' && !notifiedAcceptedRef.current) {
      notifiedAcceptedRef.current = true;
      clearRingingTimeout();
      if (callId) {
        void dismissNotificationsByCallId(callId);
      }
      onAccepted();
    }
  }, [callStatus, callId, isCaller, clearRingingTimeout, onTerminal, onAccepted]);

  // CORRECTION : vérifier channelRef.current (pas son état) pour éviter
  // le conflit entre le cleanup asynchrone et la recréation du canal.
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
          setRealtimeStatus(updatedCall.status);
        }
      )
      .subscribe();

    channelRef.current = channel;

    return () => {
      const current = channelRef.current;
      channelRef.current = null;
      if (current) {
        void supabase.removeChannel(current);
      }
    };
  }, [callId]);

  useEffect(() => {
    if (
      !callId ||
      isCaller !== true ||
      hasAccepted ||
      callStatus !== 'ringing'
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
        if (
          error instanceof Error &&
          error.message.includes('call_already_accepted')
        ) {
          return;
        }

        if (mountedRef.current) {
          setError('Impossible de terminer le délai de sonnerie.');
        }
      }
    }, CALL_TIMEOUT_MS);

    return () => clearRingingTimeout();
  }, [callId, isCaller, hasAccepted, callStatus, clearRingingTimeout]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearRingingTimeout();
      if (channelRef.current) {
        void supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [clearRingingTimeout]);

  return { callStatus, hasAccepted, error };
}


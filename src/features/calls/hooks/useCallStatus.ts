import { supabase } from '@/lib/supabase';
import { markCallMissed } from '@/services/call.service';
import { useCallback, useEffect, useRef, useState } from 'react';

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
 */
export function useCallStatus({
  callId,
  isCaller,
  initialStatus = null,
  onTerminal,
  onAccepted,
}: UseCallStatusOptions): UseCallStatusResult {
  const [callStatus, setCallStatus] = useState<string | null>(
    initialStatus
  );
  const [hasAccepted, setHasAccepted] = useState(
    initialStatus === 'accepted'
  );
  const [error, setError] = useState('');

  const mountedRef = useRef(true);
  const hasAcceptedRef = useRef(hasAccepted);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(
    null
  );
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    hasAcceptedRef.current = hasAccepted;
  }, [hasAccepted]);

  const clearRingingTimeout = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  }, []);

  const handleTerminal = useCallback(
    (status: string) => {
      clearRingingTimeout();
      if (mountedRef.current) {
        setCallStatus(status);
      }
      onTerminal(status);
    },
    [clearRingingTimeout, onTerminal]
  );

  const handleAccepted = useCallback(() => {
    clearRingingTimeout();
    if (!hasAcceptedRef.current) {
      setHasAccepted(true);
      onAccepted();
    }
  }, [clearRingingTimeout, onAccepted]);

  useEffect(() => {
    if (!callId) return;

    if (
      channelRef.current?.state === 'joined' ||
      channelRef.current?.state === 'joining'
    ) {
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
          const status = updatedCall.status;
          setCallStatus(status);

          if (TERMINAL_STATUSES.includes(status)) {
            handleTerminal(status);
            return;
          }

          if (status === 'accepted') {
            handleAccepted();
          }
        }
      )
      .subscribe();

    channelRef.current = channel;

    return () => {
      if (channelRef.current) {
        void supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [callId, handleTerminal, handleAccepted]);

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
      } catch {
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

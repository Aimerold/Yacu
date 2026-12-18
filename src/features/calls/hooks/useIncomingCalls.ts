import { getActiveCallId } from '@/lib/active-call';
import { supabase } from '@/lib/supabase';
import { dismissNotificationsByCallId } from '@/lib/notifications';
import type { Call } from '@/services/call.service';
import { useCallback, useEffect, useRef, useState } from 'react';

export function useIncomingCalls() {
  const [incomingCall, setIncomingCall] = useState<Call | null>(null);
  const incomingCallIdRef = useRef<string | null>(null);

  const clearIncomingCall = useCallback(() => {
    incomingCallIdRef.current = null;
    setIncomingCall(null);
  }, []);

  useEffect(() => {
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    async function subscribe() {
      const { data: sessionData } = await supabase.auth.getSession();
      const userId = sessionData.session?.user.id;

      if (!userId || !active) return;

      channel = supabase
        .channel(`incoming-calls:${userId}`)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'calls',
            filter: `callee_id=eq.${userId}`,
          },
          (payload) => {
            const call = payload.new as Call;
            if (call.status === 'ringing') {
              // Ne pas afficher le modal si CallScreen est déjà ouvert pour
              // ce même appel (par exemple après un clic sur une notification
              // push ou lors d'une navigation manuelle).
              if (getActiveCallId() === call.id) {
                return;
              }
              incomingCallIdRef.current = call.id;
              setIncomingCall(call);
            }
          }
        )
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'calls',
            filter: `callee_id=eq.${userId}`,
          },
          (payload) => {
            const call = payload.new as Call;
            // Si c'est l'appel en cours qui a changé de statut
            if (incomingCallIdRef.current === call.id && call.status !== 'ringing') {
              // Ne pas fermer le modal sur l'état 'accepted' : l'interface d'appel
              // entrant (IncomingCallModal) doit rester visible et évoluer vers
              // l'écran d'appel connecté. On ne ferme que sur les statuts terminaux.
              const terminalStatuses = [
                'declined',
                'cancelled',
                'missed',
                'ended',
                'failed',
                'busy',
              ];
              if (terminalStatuses.includes(call.status)) {
                incomingCallIdRef.current = null;
                setIncomingCall(null);
              }
              void dismissNotificationsByCallId(call.id);
            }
          }
        )
        .subscribe();
    }

    void subscribe();

    return () => {
      active = false;
      if (channel) {
        void supabase.removeChannel(channel);
      }
    };
  }, []); //  Dépendances vides (le canal reste ouvert)

  return {
    incomingCall,
    clearIncomingCall,
  };
}
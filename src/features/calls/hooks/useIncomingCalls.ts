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
              incomingCallIdRef.current = null;
              setIncomingCall(null);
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
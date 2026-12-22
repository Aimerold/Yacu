import { GROUP_CALLS_ENABLED } from '@/features/calls/config';
import { getActiveCallId } from '@/lib/active-call';
import { dismissNotificationsByCallId } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import type { Call } from '@/services/call.service';
import { useCallback, useEffect, useRef, useState } from 'react';

const CP_TERMINAL_STATUSES = ['missed', 'declined', 'left'];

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
    let groupChannel: ReturnType<typeof supabase.channel> | null = null;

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

    async function subscribeGroup() {
      if (!GROUP_CALLS_ENABLED) return;

      const { data: sessionData } = await supabase.auth.getSession();
      const userId = sessionData.session?.user.id;

      if (!userId || !active) return;

      groupChannel = supabase
        .channel(`incoming-group-invitations:${userId}`)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'call_participants',
            filter: `user_id=eq.${userId}`,
          },
          async (payload) => {
            const participant = payload.new as {
              call_id: string;
              status: string;
            };

            if (participant.status !== 'invited') return;

            try {
              const { data: callData, error } = await supabase
                .from('calls')
                .select(
                  'id, conversation_id, caller_id, callee_id, status, end_reason, type, mode, created_at, started_at, ended_at'
                )
                .eq('id', participant.call_id)
                .eq('type', 'group')
                .in('status', ['ringing', 'accepted', 'ongoing'])
                .maybeSingle();

              if (error || !callData) return;
              if (getActiveCallId() === callData.id) return;

              if (active) {
                incomingCallIdRef.current = callData.id;
                setIncomingCall(callData as Call);
              }
            } catch (e) {
              if (__DEV__) {
                console.error(
                  '[useIncomingCalls] group invite fetch failed:',
                  e
                );
              }
            }
          }
        )
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'call_participants',
            filter: `user_id=eq.${userId}`,
          },
          (payload) => {
            const participant = payload.new as {
              call_id: string;
              status: string;
            };

            if (incomingCallIdRef.current !== participant.call_id) return;

            if (CP_TERMINAL_STATUSES.includes(participant.status)) {
              incomingCallIdRef.current = null;
              setIncomingCall(null);
              void dismissNotificationsByCallId(participant.call_id);
            }
          }
        )
        .subscribe();
    }

    void subscribe();
    void subscribeGroup();

    return () => {
      active = false;
      if (channel) {
        void supabase.removeChannel(channel);
      }
      if (groupChannel) {
        void supabase.removeChannel(groupChannel);
      }
    };
  }, []); //  Dépendances vides (le canal reste ouvert)

  return {
    incomingCall,
    clearIncomingCall,
  };
}
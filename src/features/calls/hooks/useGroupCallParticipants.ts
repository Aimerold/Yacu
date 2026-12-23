import { supabase } from '@/lib/supabase';
import {
  getGroupCallParticipants,
  type GroupCallParticipant,
} from '@/services/call.service';
import { useCallback, useEffect, useRef, useState } from 'react';

export function useGroupCallParticipants(callId: string | undefined) {
  const [participants, setParticipants] = useState<GroupCallParticipant[]>([]);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(
    null
  );

  const load = useCallback(async () => {
    if (!callId) {
      setLoading(false);
      return;
    }

    try {
      const rows = await getGroupCallParticipants(callId);
      setParticipants(rows);
      setError('');
      setLoaded(true);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Impossible de charger les participants.'
      );
    } finally {
      setLoading(false);
    }
  }, [callId]);

  useEffect(() => {
    if (!callId) return;

    let mounted = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();

    const channel = supabase
      .channel(`group-call-participants:${callId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'call_participants',
          filter: `call_id=eq.${callId}`,
        },
        () => {
          if (mounted) {
            void load();
          }
        }
      )
      .subscribe();

    channelRef.current = channel;

    return () => {
      mounted = false;
      if (channelRef.current) {
        void supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [callId, load]);

  return {
    participants,
    loading,
    loaded,
    error,
    reload: load,
  };
}

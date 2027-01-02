import type { Session } from '@supabase/supabase-js';
import IncomingCallModal from '@/features/calls/components/IncomingCallModal';
import { useIncomingCalls } from '@/features/calls/hooks/useIncomingCalls';
import { LegalGate } from '@/features/legal/components/LegalGate';
import { usePushNotifications } from '@/features/notifications/hooks/usePushNotifications';
import { useAppPresence } from '@/features/presence/hooks/useAppPresence';
import { supabase } from '@/lib/supabase';
import { markAllDelivered } from '@/services/receipt.service';
import { Redirect, Stack } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

export default function AppLayout() {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);

  const { incomingCall, clearIncomingCall } = useIncomingCalls();

  // Notifications Push : point d'entrée unique pour toute la zone authentifiée.
  usePushNotifications();

  // Battement de cœur de présence + marquage « reçu », pour toute la zone connectée
  useAppPresence();

  const lastHandledUserId = useRef<string | null>(null);

  useEffect(() => {
    let mounted = true;

    const runForUser = (session: Session | null) => {
      const userId = session?.user.id ?? null;

      if (!userId || lastHandledUserId.current === userId) return;

      lastHandledUserId.current = userId;
      void markAllDelivered().catch(() => undefined);
    };

    supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;

      const hasSession = !error && !!data.session;
      setAuthenticated(hasSession);
      runForUser(data.session);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (!mounted) return;

        setAuthenticated(!!session);
        runForUser(session);
      }
    );

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  if (authenticated === null) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: '#081426',
          justifyContent: 'center',
          alignItems: 'center',
        }}
      >
        <ActivityIndicator size="large" color="#FF8A32" />
      </View>
    );
  }

  if (!authenticated) {
    return <Redirect href="/(auth)/login" />;
  }

  return (
    <>
      <Stack screenOptions={{ headerShown: false }} />

      <IncomingCallModal
        key={incomingCall?.id ?? 'no-call'}
        call={incomingCall}
        onClose={clearIncomingCall}
      />

      <LegalGate />
    </>
  );
}

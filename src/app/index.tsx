import { supabase } from '@/lib/supabase';
import { Redirect } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

export default function Index() {
  const [session, setSession] = useState<boolean | null>(null);
  const initialSessionHandled = useRef(false);

  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted || initialSessionHandled.current) return;

      initialSessionHandled.current = true;
      setSession(error ? false : !!data.session);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (event, currentSession) => {
        if (!mounted) return;

        if (event === 'INITIAL_SESSION') {
          if (initialSessionHandled.current) return;
          initialSessionHandled.current = true;
          setSession(!!currentSession);
          return;
        }

        if (event === 'SIGNED_OUT') {
          setSession(false);
          return;
        }

        setSession(!!currentSession);
      }
    );

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  if (session === null) {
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

  return session ? (
    <Redirect href="/(app)/(tabs)/chats" />
  ) : (
    <Redirect href="/(auth)/login" />
  );
}

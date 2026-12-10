import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { getPresence } from '@/services/presence.service';
import type { PresenceInfo } from '@/services/presence.service';

const REFRESH_MS = 20000;
const ONLINE_TTL_MS = 65000;

/** Présence d'un contact, relue toutes les 20 s et au retour au premier plan. */
export function useContactPresence(
  userId: string | undefined
): PresenceInfo | null {
  const [presence, setPresence] = useState<PresenceInfo | null>(null);
  const onlineTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!userId) return;

    const id = userId;
    let active = true;

    async function refresh() {
      try {
        const map = await getPresence([id]);

        if (!active) return;

        const info = map.get(id) ?? null;
        setPresence(info);

        // Sécurité : si le correspondant n'est plus marqué en ligne, on s'en remet
        // au serveur. S'il est marqué en ligne, on met un timeout de garde au cas
        // où le heartbeat Realtime se perdrait.
        if (onlineTimerRef.current) clearTimeout(onlineTimerRef.current);

        if (info?.isOnline) {
          onlineTimerRef.current = setTimeout(() => {
            setPresence((current) => {
              if (!current?.isOnline) return current;
              return { isOnline: false, lastSeenAt: current.lastSeenAt };
            });
          }, ONLINE_TTL_MS);
        }
      } catch {
        // Hors ligne : on garde le dernier état connu.
      }
    }

    void refresh();

    const timer = setInterval(() => void refresh(), REFRESH_MS);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });

    return () => {
      active = false;
      clearInterval(timer);
      subscription.remove();

      if (onlineTimerRef.current) {
        clearTimeout(onlineTimerRef.current);
        onlineTimerRef.current = null;
      }
    };
  }, [userId]);

  return presence;
}

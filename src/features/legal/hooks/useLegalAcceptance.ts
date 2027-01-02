import { useCallback, useEffect, useRef, useState } from 'react';
import { LEGAL_GATE_ENABLED } from '@/features/legal/config';
import {
  acceptLegal,
  getLegalErrorMessage,
  getMyLegalAcceptance,
} from '@/services/legal.service';
import { LEGAL_VERSION } from '@/features/legal/legalContent';

export type LegalAcceptanceStatus =
  | 'checking'
  | 'accepted'
  | 'required'
  | 'error';

export type UseLegalAcceptanceResult = {
  status: LegalAcceptanceStatus;
  message: string;
  retry: () => void;
  accept: () => Promise<void>;
};

export function useLegalAcceptance(): UseLegalAcceptanceResult {
  const [status, setStatus] = useState<LegalAcceptanceStatus>(
    LEGAL_GATE_ENABLED ? 'checking' : 'accepted'
  );
  const [message, setMessage] = useState('');
  const busyRef = useRef(false);
  const mountedRef = useRef(true);

  const check = useCallback(async () => {
    if (!LEGAL_GATE_ENABLED) {
      if (mountedRef.current) {
        setStatus('accepted');
        setMessage('');
      }
      return;
    }

    if (mountedRef.current) {
      setStatus('checking');
      setMessage('');
    }

    try {
      const rows = await getMyLegalAcceptance();
      const hasTerms = rows.some(
        (row) => row.document === 'terms' && row.version === LEGAL_VERSION
      );
      const hasPrivacy = rows.some(
        (row) => row.document === 'privacy' && row.version === LEGAL_VERSION
      );

      if (mountedRef.current) {
        setStatus(hasTerms && hasPrivacy ? 'accepted' : 'required');
        setMessage('');
      }
    } catch (error) {
      if (mountedRef.current) {
        setStatus('error');
        setMessage(getLegalErrorMessage(error));
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;

    // La vérification initiale est volontairement déclenchée au montage.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void check();

    return () => {
      mountedRef.current = false;
    };
  }, [check]);

  const retry = useCallback(() => {
    void check();
  }, [check]);

  const accept = useCallback(async () => {
    if (!LEGAL_GATE_ENABLED) return;
    if (busyRef.current) return;

    busyRef.current = true;

    try {
      await acceptLegal(LEGAL_VERSION);

      if (mountedRef.current) {
        setStatus('accepted');
        setMessage('');
      }
    } catch (error) {
      if (mountedRef.current) {
        setStatus('required');
        setMessage(getLegalErrorMessage(error));
      }
    } finally {
      busyRef.current = false;
    }
  }, []);

  return {
    status,
    message,
    retry,
    accept,
  };
}

import { useCallback, useMemo, useRef, useState } from 'react';
import {
  MediaError,
  pickImageFromLibrary,
  takePhoto,
  type PreparedImage,
} from '@/services/media.service';
import { createPost, getNewsErrorMessage } from '@/services/news.service';

const MAX_LENGTH = 5000;

type UseCreatePostResult = {
  content: string;
  image: PreparedImage | null;
  submitting: boolean;
  error: string;
  canSubmit: boolean;
  remaining: number;
  approachingLimit: boolean;
  setContent: (value: string) => void;
  pickImage: (source: 'library' | 'camera', onNotice: (message: string) => void) => Promise<void>;
  removeImage: () => void;
  submit: () => Promise<void>;
  reset: () => void;
};

/** Hook de création d'une publication pour le fil d'actualité. */
export function useCreatePost(
  onSuccess: () => void | Promise<void>
): UseCreatePostResult {
  const [content, setContentState] = useState('');
  const [image, setImage] = useState<PreparedImage | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const submittingRef = useRef(false);

  const trimmed = content.trim();
  const canSubmit = (trimmed.length > 0 || image !== null) && !submitting;
  const remaining = MAX_LENGTH - content.length;
  const approachingLimit = remaining <= 200 && remaining >= 0;

  const setContent = useCallback((value: string) => {
    if (value.length <= MAX_LENGTH) {
      setContentState(value);
      setError('');
    }
  }, []);

  const pickImage = useCallback(
    async (source: 'library' | 'camera', onNotice: (message: string) => void) => {
      try {
        const picked =
          source === 'camera'
            ? await takePhoto()
            : await pickImageFromLibrary();

        if (picked) {
          setImage(picked);
          setError('');
        }
      } catch (e) {
        onNotice(
          e instanceof MediaError ? e.message : "Impossible d'ajouter la photo."
        );
      }
    },
    []
  );

  const removeImage = useCallback(() => {
    setImage(null);
  }, []);

  const reset = useCallback(() => {
    setContentState('');
    setImage(null);
    setSubmitting(false);
    setError('');
  }, []);

  const submit = useCallback(async () => {
    if (!canSubmit || submittingRef.current) return;

    submittingRef.current = true;
    setSubmitting(true);
    setError('');

    try {
      await createPost({
        content: trimmed,
        image,
      });

      reset();

      try {
        await onSuccess();
      } catch {
        // Une erreur de rechargement ne doit pas annuler la publication réussie.
      }
    } catch (e) {
      setError(getNewsErrorMessage(e));
    } finally {
      setSubmitting(false);
      submittingRef.current = false;
    }
  }, [canSubmit, image, onSuccess, reset, trimmed]);

  return useMemo(
    () => ({
      content,
      image,
      submitting,
      error,
      canSubmit,
      remaining,
      approachingLimit,
      setContent,
      pickImage,
      removeImage,
      submit,
      reset,
    }),
    [
      approachingLimit,
      canSubmit,
      content,
      error,
      image,
      pickImage,
      remaining,
      removeImage,
      reset,
      setContent,
      submit,
      submitting,
    ]
  );
}

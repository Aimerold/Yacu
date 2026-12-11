import { useState } from 'react';
import {
  MediaError,
  pickImageFromLibrary,
  takePhoto,
  type PreparedImage,
} from '@/services/media.service';
import {
  FileError,
  pickChatFile,
  type PreparedFile,
} from '@/services/file.service';

export type UseChatDraftsResult = {
  draftImage: PreparedImage | null;
  draftFile: PreparedFile | null;
  pickPhoto: (
    source: 'library' | 'camera',
    onError: (message: string) => void
  ) => Promise<void>;
  pickFile: (onError: (message: string) => void) => Promise<void>;
  clearImage: () => void;
  clearFile: () => void;
  setDraftImage: (image: PreparedImage | null) => void;
  setDraftFile: (file: PreparedFile | null) => void;
};

/**
 * Hook dédié à la gestion des brouillons média (image et fichier)
 * avant l'envoi dans une conversation.
 */
export function useChatDrafts(): UseChatDraftsResult {
  const [draftImage, setDraftImage] = useState<PreparedImage | null>(
    null
  );
  const [draftFile, setDraftFile] = useState<PreparedFile | null>(
    null
  );

  const pickPhoto = async (
    source: 'library' | 'camera',
    onError: (message: string) => void
  ) => {
    try {
      const image =
        source === 'camera'
          ? await takePhoto()
          : await pickImageFromLibrary();

      if (image) {
        setDraftFile(null);
        setDraftImage(image);
      }
    } catch (e) {
      onError(
        e instanceof MediaError
          ? e.message
          : "Impossible d'ajouter la photo."
      );
    }
  };

  const pickFile = async (onError: (message: string) => void) => {
    try {
      const file = await pickChatFile();

      if (file) {
        setDraftImage(null);
        setDraftFile(file);
      }
    } catch (e) {
      onError(
        e instanceof FileError
          ? e.message
          : "Impossible d'ajouter le fichier."
      );
    }
  };

  return {
    draftImage,
    draftFile,
    pickPhoto,
    pickFile,
    clearImage: () => setDraftImage(null),
    clearFile: () => setDraftFile(null),
    setDraftImage,
    setDraftFile,
  };
}

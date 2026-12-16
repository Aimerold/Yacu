import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import {
  cleanupAllPendingAudios,
  deletePendingAudio,
  getPendingAudio,
  getPendingAudioDirectory,
  savePendingAudio,
} from '@/services/pending-audio.service';

jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///mock-documents/',
  getInfoAsync: jest.fn(),
  makeDirectoryAsync: jest.fn(),
  copyAsync: jest.fn(),
  deleteAsync: jest.fn(),
}));

jest.mock('@/utils/id', () => ({
  generateId: jest.fn(() => 'audio-id-1'),
}));

const CONVERSATION_ID = 'conv-1';

function mockFileExists(exists: boolean) {
  (FileSystem.getInfoAsync as jest.Mock).mockImplementation((uri: string) => {
    const isDirectory = uri.endsWith('/');
    return Promise.resolve({ exists: isDirectory ? exists : true });
  });
}

function mockSourceMissing() {
  (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({ exists: false });
}

describe('pending-audio.service', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
  });

  it('getPendingAudioDirectory retourne le bon chemin', () => {
    expect(getPendingAudioDirectory(CONVERSATION_ID)).toBe(
      'file:///mock-documents/pending-audio/conv-1/'
    );
  });

  it('savePendingAudio crée le répertoire, copie le fichier et stocke les métadonnées', async () => {
    mockFileExists(false);
    (FileSystem.makeDirectoryAsync as jest.Mock).mockResolvedValue(undefined);
    (FileSystem.copyAsync as jest.Mock).mockResolvedValue(undefined);

    const result = await savePendingAudio(
      CONVERSATION_ID,
      'file:///tmp/recording.m4a',
      1_200,
      12_000,
      [0.1, 0.5, 0.8]
    );

    expect(FileSystem.makeDirectoryAsync).toHaveBeenCalledWith(
      'file:///mock-documents/pending-audio/conv-1/',
      { intermediates: true }
    );
    expect(FileSystem.copyAsync).toHaveBeenCalledWith({
      from: 'file:///tmp/recording.m4a',
      to: 'file:///mock-documents/pending-audio/conv-1/audio-id-1.m4a',
    });
    expect(result.audioId).toBe('audio-id-1');
    expect(result.durationMs).toBe(1_200);
    expect(result.size).toBe(12_000);
    expect(result.waveform).toEqual([0.1, 0.5, 0.8]);

    const stored = await getPendingAudio(CONVERSATION_ID);
    expect(stored).not.toBeNull();
    expect(stored?.audioId).toBe('audio-id-1');
  });

  it('savePendingAudio ne recrée pas le répertoire sil existe déjà', async () => {
    mockFileExists(true);
    (FileSystem.makeDirectoryAsync as jest.Mock).mockResolvedValue(undefined);
    (FileSystem.copyAsync as jest.Mock).mockResolvedValue(undefined);

    await savePendingAudio(
      CONVERSATION_ID,
      'file:///tmp/recording.m4a',
      1_000,
      10_000,
      []
    );

    expect(FileSystem.makeDirectoryAsync).not.toHaveBeenCalled();
    expect(FileSystem.copyAsync).toHaveBeenCalled();
  });

  it('savePendingAudio rejette si le fichier source est introuvable', async () => {
    mockSourceMissing();

    await expect(
      savePendingAudio(
        CONVERSATION_ID,
        'file:///tmp/missing.m4a',
        1_000,
        10_000,
        []
      )
    ).rejects.toThrow('Fichier audio source introuvable.');
  });

  it('getPendingAudio retourne null si aucune donnée stockée', async () => {
    const result = await getPendingAudio(CONVERSATION_ID);
    expect(result).toBeNull();
  });

  it('getPendingAudio supprime les métadonnées si le fichier est manquant', async () => {
    mockFileExists(false);
    (FileSystem.makeDirectoryAsync as jest.Mock).mockResolvedValue(undefined);
    (FileSystem.copyAsync as jest.Mock).mockResolvedValue(undefined);

    await savePendingAudio(
      CONVERSATION_ID,
      'file:///tmp/recording.m4a',
      1_000,
      10_000,
      []
    );

    mockSourceMissing();
    const result = await getPendingAudio(CONVERSATION_ID);

    expect(result).toBeNull();
  });

  it('deletePendingAudio supprime le fichier et AsyncStorage', async () => {
    mockFileExists(true);
    (FileSystem.makeDirectoryAsync as jest.Mock).mockResolvedValue(undefined);
    (FileSystem.copyAsync as jest.Mock).mockResolvedValue(undefined);

    await savePendingAudio(
      CONVERSATION_ID,
      'file:///tmp/recording.m4a',
      1_000,
      10_000,
      []
    );

    await deletePendingAudio(CONVERSATION_ID);

    expect(FileSystem.deleteAsync).toHaveBeenCalledWith(
      'file:///mock-documents/pending-audio/conv-1/audio-id-1.m4a',
      { idempotent: true }
    );
    expect(await getPendingAudio(CONVERSATION_ID)).toBeNull();
  });

  it('cleanupAllPendingAudios supprime tous les vocaux en cours', async () => {
    mockFileExists(true);
    (FileSystem.makeDirectoryAsync as jest.Mock).mockResolvedValue(undefined);
    (FileSystem.copyAsync as jest.Mock).mockResolvedValue(undefined);

    await savePendingAudio(
      CONVERSATION_ID,
      'file:///tmp/recording.m4a',
      1_000,
      10_000,
      []
    );

    await cleanupAllPendingAudios();

    expect(FileSystem.deleteAsync).toHaveBeenCalled();
    expect(await getPendingAudio(CONVERSATION_ID)).toBeNull();
  });
});

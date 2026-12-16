import { renderHook, act } from '@testing-library/react-native';
import type { PreparedImage } from '@/services/media.service';
import { sendTextMessage } from '@/services/message.service';
import { addPendingTextMessage } from '@/services/offline-messages.service';

jest.mock('@/services/message.service', () => ({
  MESSAGE_MAX_LENGTH: 2000,
  sendTextMessage: jest.fn(),
  sendImageMessage: jest.fn(),
  sendFileMessage: jest.fn(),
  sendAudioMessage: jest.fn(),
}));

jest.mock('@/services/offline-messages.service', () => ({
  addPendingTextMessage: jest.fn(),
  removePendingTextMessage: jest.fn(),
}));

jest.mock('@/services/media.service', () => ({
  buildChatImagePath: jest.fn(() => 'mock-image-path'),
  uploadChatImage: jest.fn(),
}));

jest.mock('@/services/file.service', () => ({
  buildChatFilePath: jest.fn(() => 'mock-file-path'),
  uploadChatFile: jest.fn(),
}));

jest.mock('@/services/audio.service', () => ({
  buildChatAudioPath: jest.fn(() => 'mock-audio-path'),
  uploadChatAudio: jest.fn(),
  audioToArrayBuffer: jest.fn(),
}));

jest.mock('@/utils/id', () => ({
  generateId: jest.fn(() => 'msg-id'),
}));

import { useSendMessage } from '@/features/messages/hooks/useSendMessage';

const conversationId = 'conv-1';
const myId = 'user-1';
const OTHER_ID = 'user-2';

describe('useSendMessage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (sendTextMessage as jest.Mock).mockResolvedValue({
      id: 'msg-id',
      conversation_id: conversationId,
      sender_id: myId,
      type: 'text',
      content: 'Hello',
      created_at: new Date().toISOString(),
    });
    (addPendingTextMessage as jest.Mock).mockResolvedValue(undefined);
  });

  it('exposes send helpers', async () => {
    const { result } = await renderHook(() =>
      useSendMessage({
        conversationId,
        myId,
        setMessages: jest.fn(),
        setNotice: jest.fn(),
        stopTyping: jest.fn(),
        actions: { replyingTo: null, cancelReply: jest.fn() },
        pendingImages: { current: new Map() },
        pendingFiles: { current: new Map() },
        pendingAudios: { current: new Map() },
      })
    );

    expect(result.current.sendText).toBeDefined();
    expect(result.current.sendImage).toBeDefined();
    expect(result.current.sendFile).toBeDefined();
    expect(result.current.sendAudio).toBeDefined();
    expect(result.current.deliver).toBeDefined();
  });

  it('sends reply_to_id when replying in a private conversation', async () => {
    const setMessages = jest.fn((fn) => {
      if (typeof fn === 'function') {
        fn([]);
      }
    });
    const setNotice = jest.fn();
    const stopTyping = jest.fn();
    const cancelReply = jest.fn();
    const setInput = jest.fn();
    const setInputHeight = jest.fn();

    const replyingTo: any = {
      id: 'reply-target-id',
      sender_id: OTHER_ID,
      type: 'text',
      content: 'Message cible',
    };

    const { result } = await renderHook(() =>
      useSendMessage({
        conversationId,
        myId,
        setMessages,
        setNotice,
        stopTyping,
        actions: { replyingTo, cancelReply },
        pendingImages: { current: new Map() },
        pendingFiles: { current: new Map() },
        pendingAudios: { current: new Map() },
      })
    );

    await act(async () => {
      await result.current.sendText('Réponse privée', {
        setInput,
        setInputHeight,
        minInputHeight: 44,
      });
    });

    expect(addPendingTextMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        replyToId: 'reply-target-id',
      })
    );
    expect(sendTextMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        replyToId: 'reply-target-id',
      })
    );
    expect(cancelReply).toHaveBeenCalled();
  });

  it('queues optimistic text message and calls sendTextMessage', async () => {
    const setMessages = jest.fn((fn) => {
      if (typeof fn === 'function') {
        fn([]);
      }
    });
    const setNotice = jest.fn();
    const stopTyping = jest.fn();
    const cancelReply = jest.fn();
    const setInput = jest.fn();
    const setInputHeight = jest.fn();

    const { result } = await renderHook(() =>
      useSendMessage({
        conversationId,
        myId,
        setMessages,
        setNotice,
        stopTyping,
        actions: { replyingTo: null, cancelReply },
        pendingImages: { current: new Map() },
        pendingFiles: { current: new Map() },
        pendingAudios: { current: new Map() },
      })
    );

    await act(async () => {
      await result.current.sendText('Hello', {
        setInput,
        setInputHeight,
        minInputHeight: 44,
      });
    });

    expect(setMessages).toHaveBeenCalled();
    expect(addPendingTextMessage).toHaveBeenCalledWith({
      id: 'msg-id',
      conversationId,
      content: 'Hello',
      replyToId: null,
      createdAt: expect.any(String),
    });
    expect(sendTextMessage).toHaveBeenCalledWith({
      id: 'msg-id',
      conversationId,
      content: 'Hello',
      replyToId: undefined,
    });
    expect(setInput).toHaveBeenCalledWith('');
    expect(setInputHeight).toHaveBeenCalledWith(44);
  });

  it('stages an image draft for delivery', async () => {
    const setMessages = jest.fn((fn) => {
      if (typeof fn === 'function') fn([]);
    });
    const clearDraft = jest.fn();
    const draft: PreparedImage = {
      uri: 'file://image.jpg',
      base64: 'base64data',
      width: 100,
      height: 100,
    };

    const pendingImages = { current: new Map() };

    const { result } = await renderHook(() =>
      useSendMessage({
        conversationId,
        myId,
        setMessages,
        setNotice: jest.fn(),
        stopTyping: jest.fn(),
        actions: { replyingTo: null, cancelReply: jest.fn() },
        pendingImages,
        pendingFiles: { current: new Map() },
        pendingAudios: { current: new Map() },
      })
    );

    act(() => {
      result.current.sendImage(draft, clearDraft);
    });

    expect(pendingImages.current.has('msg-id')).toBe(true);
    expect(setMessages).toHaveBeenCalled();
    expect(clearDraft).toHaveBeenCalled();
  });
});

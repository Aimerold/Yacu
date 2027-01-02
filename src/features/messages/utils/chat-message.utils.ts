import type { ChatMessage } from '@/features/messages/types/chat-message';
import { EDIT_WINDOW_MINUTES } from '@/services/message.service';
import type { PeerReceipts } from '@/services/receipt.service';

function timeOf(message: ChatMessage): number {
  const value = Date.parse(message.created_at);
  return Number.isNaN(value) ? 0 : value;
}

export function upsertMessages(
  list: ChatMessage[],
  incoming: ChatMessage[]
): ChatMessage[] {
  const byId = new Map(
    list.map((message) => [message.id, message])
  );

  for (const message of incoming) {
    const existing = byId.get(message.id);

    byId.set(message.id, {
      ...message,
      localUri: message.localUri ?? existing?.localUri,
    });
  }

  return Array.from(byId.values()).sort(
    (a, b) => timeOf(b) - timeOf(a)
  );
}

export function isPermissionError(error: unknown): boolean {
  const code = (error as { code?: string } | undefined)?.code;

  // PostgREST code 42501 = insufficient privilege (RLS policy violation).
  if (code === '42501') {
    const text = error instanceof Error ? error.message.toLowerCase() : '';

    // On ne considère comme erreur de permission que les violations RLS portant
    // sur les messages ou les conversations. Une violation RLS sur le stockage
    // (bucket chat-audio, table storage.objects) doit être traitée comme une
    // erreur technique, pas comme un refus d'accès à la conversation.
    return (
      text.includes('messages') ||
      text.includes('conversation') ||
      text.includes('conversation_members')
    );
  }

  const text = error instanceof Error ? error.message.toLowerCase() : '';

  return (
    text.includes('row-level security') &&
    (text.includes('messages') ||
      text.includes('conversation') ||
      text.includes('conversation_members'))
  );
}


const EDIT_WINDOW_MS = EDIT_WINDOW_MINUTES * 60 * 1000;

export function canEditMessage(
  message: ChatMessage,
  myId: string | null
): boolean {
  return (
    !!myId &&
    message.sender_id === myId &&
    message.type === 'text' &&
    message.status === 'sent' &&
    !message.deleted_at &&
    Date.now() - Date.parse(message.created_at) <= EDIT_WINDOW_MS
  );
}

export function canActOnMessage(
  message: ChatMessage,
  myId: string | null
): boolean {
  if (!myId || message.sender_id !== myId || message.deleted_at) {
    return false;
  }

  return message.status === 'sent' || message.status === 'failed';
}

export function deliveryOf(
  message: ChatMessage,
  receipts: PeerReceipts | null
): 'sent' | 'delivered' | 'read' {
  if (!receipts) return 'sent';

  const created = Date.parse(message.created_at);

  if (receipts.readAt !== null && receipts.readAt >= created) {
    return 'read';
  }

  if (
    receipts.deliveredAt !== null &&
    receipts.deliveredAt >= created
  ) {
    return 'delivered';
  }

  return 'sent';
}

export function editErrorMessage(error: unknown): string {
  const code = (error as { code?: string } | undefined)?.code;
  const text = error instanceof Error ? error.message : '';

  if (code === 'edit_window_expired' || text.includes('edit_window_expired')) {
    return `The editing window (${EDIT_WINDOW_MINUTES} minutes) has expired.`;
  }

  if (code === 'forbidden' || text.includes('forbidden')) {
    return "You can't edit this message.";
  }

  if (code === 'not_editable' || text.includes('not_editable')) {
    return 'This message can no longer be edited.';
  }

  return 'Unable to edit the message. Try again.';
}
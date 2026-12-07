import {
    Ionicons,
} from '@expo/vector-icons';
import {
    Pressable,
    StyleSheet,
    Text,
    View,
} from 'react-native';

import type { PreparedFile } from '@/services/file.service';
import { formatFileSize } from '@/services/file.service';

type Props = {
  file: PreparedFile;
  bottomPadding: number;
  canSend: boolean;
  onCancel: () => void;
  onSend: () => void;
};

export default function ChatFileDraft({
  file,
  bottomPadding,
  canSend,
  onCancel,
  onSend,
}: Props) {
  return (
    <View
      style={[
        styles.draftBar,
        { paddingBottom: bottomPadding },
      ]}
    >
      <View style={styles.icon}>
        <Ionicons name="document-outline" size={24} color="#FF8A32" />
      </View>

      <View style={styles.info}>
        <Text style={styles.name} numberOfLines={1}>
          {file.name}
        </Text>

        <Text style={styles.size}>
          {formatFileSize(file.size)}
        </Text>
      </View>

      <Pressable
        style={[styles.draftButton, styles.draftCancel]}
        onPress={onCancel}
      >
        <Text style={styles.draftCancelText}>
          Annuler
        </Text>
      </Pressable>

      <Pressable
        style={[styles.draftButton, styles.draftSend]}
        onPress={onSend}
        disabled={!canSend}
      >
        <Text style={styles.sendText}>
          Envoyer
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  draftBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#10223A',
  },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 8,
    backgroundColor: '#10223A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: {
    flex: 1,
  },
  name: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  size: {
    color: '#A8B6C8',
    fontSize: 12,
    marginTop: 2,
  },
  draftButton: {
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  draftCancel: {
    backgroundColor: '#263A54',
  },
  draftCancelText: {
    color: '#FFFFFF',
    fontWeight: '600',
  },
  draftSend: {
    backgroundColor: '#FF8A32',
  },
  sendText: {
    color: '#081426',
    fontWeight: '700',
  },
});

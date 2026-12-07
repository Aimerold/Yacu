import { Ionicons } from '@expo/vector-icons';
import {
    Pressable,
    StyleSheet,
    Text,
    View,
} from 'react-native';

type Props = {
  senderName: string;
  preview: string;
  onCancel: () => void;
};

export default function ChatReplyBanner({
  senderName,
  preview,
  onCancel,
}: Props) {
  return (
    <View style={styles.replyBanner}>
      <Ionicons
        name="arrow-undo-outline"
        size={18}
        color="#FF8A32"
      />

      <View style={styles.replyBannerText}>
        <Text style={styles.replyTitle}>
          Répondre à {senderName}
        </Text>

        <Text
          style={styles.replyPreview}
          numberOfLines={1}
        >
          {preview}
        </Text>
      </View>

      <Pressable
        onPress={onCancel}
        hitSlop={10}
        accessibilityLabel="Annuler la réponse"
      >
        <Ionicons
          name="close"
          size={20}
          color="#A8B6C8"
        />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  replyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#10223A',
    borderTopWidth: 1,
    borderTopColor: '#263A54',
  },
  replyBannerText: {
    flex: 1,
  },
  replyTitle: {
    color: '#FF8A32',
    fontSize: 13,
    fontWeight: '700',
  },
  replyPreview: {
    color: '#A8B6C8',
    fontSize: 13,
    marginTop: 2,
  },
});

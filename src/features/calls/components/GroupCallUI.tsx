import Avatar from '@/components/ui/Avatar';
import { colors } from '@/theme/tokens';
import { Ionicons } from '@expo/vector-icons';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { GroupCallParticipant } from '@/services/call.service';

type Props = {
  groupName: string;
  statusText: string;
  participants: GroupCallParticipant[];
  muted: boolean;
  speakerOn: boolean;
  onToggleMute: () => void;
  onToggleSpeaker: () => void;
  onEndCall: () => void;
  ending?: boolean;
  disabled?: boolean;
};

function getStatusLabel(status: string): string {
  switch (status) {
    case 'invited':
      return 'Sonne…';
    case 'accepted':
      return 'Connexion…';
    case 'joining':
    case 'joined':
      return 'Dans l\'appel';
    case 'declined':
      return 'A refusé';
    case 'missed':
      return 'Sans réponse';
    case 'left':
      return 'A quitté';
    default:
      return status;
  }
}

export default function GroupCallUI({
  groupName,
  statusText,
  participants,
  muted,
  speakerOn,
  onToggleMute,
  onToggleSpeaker,
  onEndCall,
  ending = false,
  disabled = false,
}: Props) {
  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.groupName} numberOfLines={2}>
          {groupName}
        </Text>
        <Text style={styles.status}>{statusText}</Text>
      </View>

      <ScrollView
        style={styles.list}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
      >
        {participants.map((participant) => (
          <View key={participant.userId} style={styles.row}>
            <Avatar
              name={participant.name}
              uri={participant.avatarUrl}
              size={48}
            />
            <View style={styles.rowText}>
              <Text style={styles.name} numberOfLines={1}>
                {participant.name}
              </Text>
              <Text style={styles.label}>{getStatusLabel(participant.status)}</Text>
            </View>
          </View>
        ))}
      </ScrollView>

      <View style={styles.actions}>
        <View style={styles.actionColumn}>
          <Pressable
            style={[
              styles.controlButton,
              muted && styles.controlButtonActive,
              !speakerOn && !muted && styles.controlButtonInactive,
            ]}
            onPress={onToggleMute}
            disabled={disabled}
            accessibilityLabel="Microphone"
            accessibilityRole="button"
            testID="mute-button"
          >
            <Ionicons
              name={muted ? 'mic-off' : 'mic'}
              size={26}
              color="#FFFFFF"
            />
          </Pressable>
          <Text style={styles.actionLabel}>{muted ? 'Couper' : 'Micro'}</Text>
        </View>

        <View style={styles.actionColumn}>
          <Pressable
            style={[
              styles.controlButton,
              speakerOn && styles.controlButtonActive,
              !speakerOn && !muted && styles.controlButtonInactive,
            ]}
            onPress={onToggleSpeaker}
            disabled={disabled}
            accessibilityLabel="Haut-parleur"
            accessibilityRole="button"
            testID="speaker-button"
          >
            <Ionicons
              name={speakerOn ? 'volume-high' : 'volume-medium'}
              size={26}
              color="#FFFFFF"
            />
          </Pressable>
          <Text style={styles.actionLabel}>
            {speakerOn ? 'Haut-parleur' : 'Écouteur'}
          </Text>
        </View>

        <View style={styles.actionColumn}>
          <Pressable
            style={styles.endButton}
            onPress={onEndCall}
            disabled={disabled || ending}
            accessibilityLabel="Raccrocher"
            accessibilityRole="button"
            testID="end-button"
          >
            {ending ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Ionicons
                name="call"
                size={30}
                color="#FFFFFF"
                style={styles.endIcon}
              />
            )}
          </Pressable>
          <Text style={[styles.actionLabel, styles.endLabel]}>Raccrocher</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    alignItems: 'center',
    paddingTop: 60,
    paddingHorizontal: 32,
  },
  groupName: {
    color: colors.text,
    fontSize: 28,
    fontWeight: '700',
    textAlign: 'center',
    letterSpacing: -0.5,
  },
  status: {
    color: colors.textSecondary,
    fontSize: 15,
    textAlign: 'center',
    marginTop: 10,
  },
  list: {
    flex: 1,
    marginTop: 32,
    paddingHorizontal: 32,
  },
  listContent: {
    gap: 16,
    paddingBottom: 32,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  name: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '600',
  },
  label: {
    color: colors.textSecondary,
    fontSize: 13,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-evenly',
    width: '100%',
    paddingTop: 24,
    paddingBottom: 48,
  },
  actionColumn: {
    alignItems: 'center',
    gap: 14,
  },
  controlButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#1E3A5F',
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlButtonActive: {
    backgroundColor: '#EF4444',
  },
  controlButtonInactive: {
    backgroundColor: '#1E3A5F',
  },
  endButton: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#EF4444',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.35,
    shadowRadius: 16,
    elevation: 12,
  },
  endIcon: {
    transform: [{ rotate: '135deg' }],
  },
  actionLabel: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '500',
  },
  endLabel: {
    color: '#EF4444',
  },
});

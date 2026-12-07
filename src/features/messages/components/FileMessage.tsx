import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import {
    ActivityIndicator,
    Linking,
    Pressable,
    StyleSheet,
    Text,
    View,
} from 'react-native';

import {
    formatFileSize,
    getSignedFileUrl,
} from '@/services/file.service';

type Props = {
  fileName: string | null;
  fileSize: number | null;
  mediaPath: string | null;
  onLongPress?: () => void;
};

export default function FileMessage({
  fileName,
  fileSize,
  mediaPath,
  onLongPress,
}: Props) {
  if (!mediaPath) {
    return <FileMessagePlaceholder kind="error" />;
  }

  return (
    <FileMessageContent
      fileName={fileName}
      fileSize={fileSize}
      mediaPath={mediaPath}
      onLongPress={onLongPress}
    />
  );
}

function FileMessageContent({
  fileName,
  fileSize,
  mediaPath,
  onLongPress,
}: Props & { mediaPath: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;

    getSignedFileUrl(mediaPath, fileName ?? undefined)
      .then((signed) => {
        if (active) {
          setUrl(signed);
          setFailed(false);
        }
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
    };
  }, [mediaPath, fileName]);

  const displayName = fileName ?? 'Fichier';
  const sizeLabel = fileSize ? formatFileSize(fileSize) : '';

  function handlePress() {
    if (!url) return;

    void Linking.openURL(url).catch(() => {
      // L'ouverture a échoué : l'utilisateur peut réessayer.
    });
  }

  if (failed || !url) {
    return <FileMessagePlaceholder kind={failed ? 'error' : 'loading'} />;
  }

  return (
    <Pressable onPress={handlePress} onLongPress={onLongPress} delayLongPress={350}>
      <View style={styles.container}>
        <View style={styles.icon}>
          <Ionicons name="document-outline" size={28} color="#FF8A32" />
        </View>

        <View style={styles.info}>
          <Text style={styles.name} numberOfLines={1}>
            {displayName}
          </Text>

          {!!sizeLabel && (
            <Text style={styles.size}>{sizeLabel}</Text>
          )}
        </View>

        <View style={styles.arrow}>
          <Ionicons name="download-outline" size={18} color="#A8B6C8" />
        </View>
      </View>
    </Pressable>
  );
}

function FileMessagePlaceholder({ kind }: { kind: 'loading' | 'error' }) {
  return (
    <View style={styles.container}>
      <View style={styles.icon}>
        {kind === 'error' ? (
          <Ionicons name="alert-circle-outline" size={28} color="#FF8A32" />
        ) : (
          <ActivityIndicator color="#FF8A32" />
        )}
      </View>

      <View style={styles.info}>
        <Text style={styles.placeholderText}>
          {kind === 'error' ? 'Fichier indisponible' : 'Chargement...'}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    backgroundColor: 'rgba(0,0,0,0.15)',
    borderRadius: 12,
    minWidth: 220,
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
  arrow: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#10223A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholderText: {
    color: '#A8B6C8',
    fontSize: 13,
  },
});

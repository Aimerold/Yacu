import { useEffect, useState } from 'react';
import type React from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { getSignedImageUrl } from '@/services/media.service';

const MAX_IMAGE_WIDTH = 220;
const MAX_IMAGE_HEIGHT = 280;

function useResettingState<T>(
  key: string | number,
  initialValue: T
): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [state, setState] = useState(initialValue);
  const [previousKey, setPreviousKey] = useState(key);

  if (key !== previousKey) {
    setPreviousKey(key);
    setState(initialValue);
  }

  return [state, setState];
}

type DisplaySize = {
  width: number;
  height: number;
};

type Props = {
  mediaPath: string | null;
  localUri?: string;
  onOpen: () => void;
  onLongPress?: () => void;
};

function computeDisplaySize(
  sourceWidth: number,
  sourceHeight: number
): DisplaySize {
  const ratio = sourceWidth / sourceHeight;

  if (ratio >= 1) {
    return {
      width: MAX_IMAGE_WIDTH,
      height: MAX_IMAGE_WIDTH / ratio,
    };
  }

  return {
    width: MAX_IMAGE_HEIGHT * ratio,
    height: MAX_IMAGE_HEIGHT,
  };
}

export default function ImageMessage({
  mediaPath,
  localUri,
  onOpen,
  onLongPress,
}: Props) {
  if (localUri) {
    return (
      <ImageMessageImage
        key={localUri}
        uri={localUri}
        onOpen={onOpen}
        onLongPress={onLongPress}
      />
    );
  }

  if (mediaPath) {
    return (
      <SignedImageMessage
        key={mediaPath}
        mediaPath={mediaPath}
        onOpen={onOpen}
        onLongPress={onLongPress}
      />
    );
  }

  return <ImageMessagePlaceholder kind="error" />;
}

function SignedImageMessage({
  mediaPath,
  onOpen,
  onLongPress,
}: Omit<Props, 'localUri'> & { mediaPath: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;

    getSignedImageUrl(mediaPath)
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
  }, [mediaPath]);

  if (failed || !url) {
    return <ImageMessagePlaceholder kind={failed ? 'error' : 'loading'} />;
  }

  return (
    <ImageMessageImage
      key={url}
      uri={url}
      onOpen={onOpen}
      onLongPress={onLongPress}
    />
  );
}

function ImageMessageImage({
  uri,
  onOpen,
  onLongPress,
}: {
  uri: string;
  onOpen: () => void;
  onLongPress?: () => void;
}) {
  const [size, setSize] = useResettingState<DisplaySize | null>(uri, null);
  const [failed, setFailed] = useResettingState(uri, false);

  useEffect(() => {
    let active = true;

    Image.getSize(
      uri,
      (width, height) => {
        if (!active) return;
        setSize(computeDisplaySize(width, height));
      },
      () => {
        if (!active) return;
        setFailed(true);
      }
    );

    return () => {
      active = false;
    };
  }, [uri, setFailed, setSize]);

  if (failed || !size) {
    return <ImageMessagePlaceholder kind={failed ? 'error' : 'loading'} />;
  }

  return (
    <Pressable onPress={onOpen} onLongPress={onLongPress} delayLongPress={350}>
      <Image
        source={{ uri }}
        style={[styles.image, size]}
        resizeMode="contain"
        onError={() => setFailed(true)}
        testID="image-message-image"
        accessibilityLabel="Message photo"
      />
    </Pressable>
  );
}

function ImageMessagePlaceholder({ kind }: { kind: 'loading' | 'error' }) {
  return (
    <View style={styles.placeholder} testID="image-message-placeholder">
      {kind === 'error' ? (
        <Text style={styles.placeholderText}>Image unavailable</Text>
      ) : (
        <ActivityIndicator color="#FF8A32" />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  image: {
    borderRadius: 12,
    backgroundColor: '#263A54',
  },
  placeholder: {
    width: 220,
    height: 220,
    borderRadius: 12,
    backgroundColor: '#263A54',
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholderText: {
    color: '#A8B6C8',
    fontSize: 13,
  },
});

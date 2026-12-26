
import { StyleSheet, Text, View } from 'react-native';

export default function CallWebFallback() {
  return (
    <View style={styles.container} testID="call-web-fallback">
      <Text style={styles.title}>Yacu Calls</Text>

      <Text style={styles.message}>
        Audio and video calls are available in the Yacu mobile application.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#081426',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '700',
  },
  message: {
    color: '#A8B6C8',
    fontSize: 15,
    textAlign: 'center',
    marginTop: 12,
  },
});

import { Redirect } from 'expo-router';
import { NewsScreenContent } from '@/features/news/components/NewsScreenContent';
import { NEWS_ENABLED } from '@/features/news/config';

export default function NewsScreen() {
  if (!NEWS_ENABLED) {
    return <Redirect href="/(app)/(tabs)/chats" />;
  }

  return <NewsScreenContent />;
}

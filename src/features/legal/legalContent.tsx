import { View, Text, StyleSheet, type ViewStyle } from 'react-native';

export const LEGAL_VERSION = '2026-12-27';

export const TERMS_TEXT = `
# Terms of Use
Version 2026-12-27

## 1. Who we are
Yacu is operated by [CONTACT NAME] ("we"). By creating an account or using Yacu you agree to these Terms. If you do not agree, do not use the app. Contact: [CONTACT EMAIL].

## 2. Your account
- You must be at least [MINIMUM AGE] years old.
- Give accurate information and keep your login details secure.
- You are responsible for what happens under your account.

## 3. What you may not do
- Post or send illegal content, or content that sexualizes minors.
- Harass, threaten, or abuse others, or share hate content.
- Impersonate another person or organization.
- Send spam, scams, or malware, or try to break or overload the service.
- Collect other users' data without permission.
- Post private information about others without their consent.

## 4. Your content
You keep ownership of what you post. You give us a limited license to store, display, and transmit it only to run the service. Posts on the News feed are visible to all signed-in users. Only post what you have the right to share. Other users can copy or screenshot content you share.

## 5. Messages and calls
Messages and calls are protected in transit but are not end-to-end encrypted. Do not use Yacu for emergency calls.

## 6. Reporting, blocking, and moderation
You can report posts and comments and block users. We may remove content, restrict features, or suspend accounts that break these Terms. We do not review all content and do not promise to review every report.

## 7. Deleting your account
You can delete your account in Settings. Some data may be kept where the law requires it or to handle abuse reports.

## 8. Availability and changes
Yacu is provided "as is". We may change, suspend, or end features at any time, and the service may be interrupted.

## 9. Limits of liability
To the extent the law allows, we are not liable for indirect or consequential losses, or for content posted by users. Nothing here limits rights that cannot be limited by law.

## 10. Changes to these Terms
When we change these Terms we publish a new version and ask you to accept it again.

## 11. Governing law and contact
These Terms are governed by the laws of [COUNTRY]. Questions: [CONTACT EMAIL].
`;

export const PRIVACY_TEXT = `

# Privacy Policy
Version 2026-12-27

## 1. Who is responsible
[CONTACT NAME] ("we") is responsible for your data in Yacu. Contact: [CONTACT EMAIL].

## 2. Data we collect
- Account: email, username, display name, avatar, bio.
- Content: messages, images, files, voice messages, posts, comments, reactions.
- Calls: call history (who, when, duration, outcome). We do not record calls.
- Activity: online status and last-seen time, according to your settings.
- Device: push notification tokens and basic technical information.
- Safety: reports you make, users you block, and your acceptance of these documents.
- Error reports: crash and error data to fix bugs [IF ENABLED].

## 3. How we use it
To run the app (messaging, calls, News), send notifications, keep the service safe, handle reports, fix bugs, and meet legal duties. We do not sell your data and do not show ads.

## 4. Who we share it with
Service providers that process data for us:
- Supabase: database, sign-in, and file storage.
- LiveKit: audio and video calls.
- Expo: push notifications.
- [ERROR REPORTING PROVIDER]: error reports.
- [TRANSLATION PROVIDER]: message translation, only when you use it.
We may also disclose data when the law requires it.

## 5. What other users can see
Your profile (name, username, avatar, bio), your online status and last-seen time unless you turn them off, your posts and comments, and group membership. Photos attached to posts are stored at a link that anyone who has the link can open.

## 6. Where data is stored and how it is protected
Data is hosted by our providers in [HOSTING REGION]. We use access controls and encryption in transit. Messages are not end-to-end encrypted.

## 7. How long we keep it
Until you delete it or your account, except [RETENTION DETAILS]. Photos of deleted posts are removed from storage within about 24 hours.

## 8. Your choices and rights
You can edit your profile, change privacy settings, block users, and delete your account in Settings. You can ask for access, correction, or deletion at [CONTACT EMAIL].

## 9. Children
Yacu is not for children under [MINIMUM AGE]. If you believe a child has an account, contact us.

## 10. Changes
We publish a new version when this policy changes and ask you to accept it again.

## 11. Contact
[CONTACT NAME], [CONTACT EMAIL].

`;

export type LegalDocId = 'terms' | 'privacy';

export function getLegalText(docId: LegalDocId): string {
  return docId === 'terms' ? TERMS_TEXT : PRIVACY_TEXT;
}

type ContentBlock =
  | { type: 'h1'; text: string }
  | { type: 'h2'; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'bullet'; text: string };

export function parseLegalMarkdown(text: string): ContentBlock[] {
  const lines = text.split('\n');
  const blocks: ContentBlock[] = [];
  let paragraphLines: string[] = [];

  function flushParagraph() {
    if (paragraphLines.length === 0) return;
    blocks.push({ type: 'paragraph', text: paragraphLines.join(' ').trim() });
    paragraphLines = [];
  }

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (line.length === 0) {
      flushParagraph();
      continue;
    }

    if (line.startsWith('# ')) {
      flushParagraph();
      blocks.push({ type: 'h1', text: line.slice(2).trim() });
      continue;
    }

    if (line.startsWith('## ')) {
      flushParagraph();
      blocks.push({ type: 'h2', text: line.slice(3).trim() });
      continue;
    }

    if (line.startsWith('- ')) {
      flushParagraph();
      blocks.push({ type: 'bullet', text: line.slice(2).trim() });
      continue;
    }

    paragraphLines.push(line);
  }

  flushParagraph();

  return blocks;
}

type RenderLegalDocumentProps = {
  text: string;
  style?: ViewStyle;
};

export function RenderLegalDocument({ text, style }: RenderLegalDocumentProps) {
  const blocks = parseLegalMarkdown(text);

  return (
    <View style={style}>
      {blocks.map((block, index) => {
        const key = `${block.type}-${index}`;

        if (block.type === 'h1') {
          return (
            <Text key={key} style={styles.h1}>
              {block.text}
            </Text>
          );
        }

        if (block.type === 'h2') {
          return (
            <Text key={key} style={styles.h2}>
              {block.text}
            </Text>
          );
        }

        if (block.type === 'bullet') {
          return (
            <View key={key} style={styles.bulletRow}>
              <Text style={styles.bulletMarker}>•</Text>
              <Text style={styles.bulletText}>{block.text}</Text>
            </View>
          );
        }

        return (
          <Text key={key} style={styles.paragraph}>
            {block.text}
          </Text>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  h1: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '800',
    marginTop: 16,
    marginBottom: 12,
  },
  h2: {
    color: '#FF8A32',
    fontSize: 16,
    fontWeight: '700',
    marginTop: 18,
    marginBottom: 8,
  },
  paragraph: {
    color: '#C1CCDA',
    fontSize: 15,
    lineHeight: 22,
    marginBottom: 12,
  },
  bulletRow: {
    flexDirection: 'row',
    marginBottom: 8,
    paddingLeft: 4,
  },
  bulletMarker: {
    color: '#A8B6C8',
    fontSize: 15,
    marginRight: 10,
    lineHeight: 22,
  },
  bulletText: {
    color: '#C1CCDA',
    fontSize: 15,
    lineHeight: 22,
    flex: 1,
  },
});

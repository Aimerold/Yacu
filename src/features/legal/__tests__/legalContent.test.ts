import { LEGAL_GATE_ENABLED } from '@/features/legal/config';
import {
  LEGAL_VERSION,
  PRIVACY_TEXT,
  TERMS_TEXT,
  parseLegalMarkdown,
} from '@/features/legal/legalContent';

describe('legalContent', () => {
  it('LEGAL_VERSION matches the version line in both documents', () => {
    const versionPattern = /Version\s+(\S+)/;

    const termsMatch = TERMS_TEXT.match(versionPattern);
    const privacyMatch = PRIVACY_TEXT.match(versionPattern);

    expect(termsMatch).not.toBeNull();
    expect(privacyMatch).not.toBeNull();
    expect(termsMatch![1]).toBe(LEGAL_VERSION);
    expect(privacyMatch![1]).toBe(LEGAL_VERSION);
  });

  it('does not contain placeholders when the gate flag is enabled', () => {
    if (!LEGAL_GATE_ENABLED) {
      return;
    }

    const placeholderPattern = /\[[A-Z][A-Z ]*\]/g;

    expect(TERMS_TEXT).not.toMatch(placeholderPattern);
    expect(PRIVACY_TEXT).not.toMatch(placeholderPattern);
  });

  it('parses headings, bullets, and paragraphs', () => {
    const blocks = parseLegalMarkdown(`
# Title
Version line

## Section
Paragraph one.
Still paragraph one.

- Bullet A
- Bullet B

Paragraph two.
`);

    expect(blocks).toEqual([
      { type: 'h1', text: 'Title' },
      { type: 'paragraph', text: 'Version line' },
      { type: 'h2', text: 'Section' },
      { type: 'paragraph', text: 'Paragraph one. Still paragraph one.' },
      { type: 'bullet', text: 'Bullet A' },
      { type: 'bullet', text: 'Bullet B' },
      { type: 'paragraph', text: 'Paragraph two.' },
    ]);
  });

  it('ignores leading and trailing blank lines', () => {
    const blocks = parseLegalMarkdown('\n\n# Only heading\n\n');

    expect(blocks).toEqual([{ type: 'h1', text: 'Only heading' }]);
  });
});

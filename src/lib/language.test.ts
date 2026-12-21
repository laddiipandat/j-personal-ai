import { describe, expect, it } from 'vitest';
import { cleanForSpeech, detectSpeechLang, pickVoice } from './language';

describe('detectSpeechLang', () => {
  it('uses Hindi for Devanagari text', () => {
    expect(detectSpeechLang('नमस्ते, आप कैसे हो?')).toBe('hi-IN');
  });
  it('uses Indian English for Hinglish and English', () => {
    expect(detectSpeechLang('Haan bilkul, main help karungi')).toBe('en-IN');
    expect(detectSpeechLang('Sure, I can help with that.')).toBe('en-IN');
  });
});

describe('pickVoice', () => {
  const voices = [
    { name: 'Microsoft Ravi', lang: 'en-IN' },
    { name: 'Microsoft Heera', lang: 'en-IN' },
    { name: 'Microsoft Hemant', lang: 'hi-IN' },
    { name: 'Google हिन्दी', lang: 'hi-IN' },
    { name: 'Samantha', lang: 'en-US' },
  ];

  it('prefers a female voice in the exact language', () => {
    expect(pickVoice(voices, 'en-IN')?.name).toBe('Microsoft Heera');
    expect(pickVoice(voices, 'hi-IN')?.name).toBe('Google हिन्दी');
  });

  it('prefers a natural (neural) female voice over a plain one', () => {
    const edge = [
      { name: 'Microsoft Kalpana - Hindi (India)', lang: 'hi-IN' },
      { name: 'Microsoft Madhur Online (Natural) - Hindi (India)', lang: 'hi-IN' },
      { name: 'Microsoft Swara Online (Natural) - Hindi (India)', lang: 'hi-IN' },
    ];
    expect(pickVoice(edge, 'hi-IN')?.name).toBe('Microsoft Swara Online (Natural) - Hindi (India)');
  });

  it('falls back to any voice of the same base language', () => {
    expect(pickVoice([{ name: 'Samantha', lang: 'en_US' }], 'en-IN')?.name).toBe('Samantha');
  });

  it('returns undefined when nothing matches', () => {
    expect(pickVoice([{ name: 'Thomas', lang: 'fr-FR' }], 'hi-IN')).toBeUndefined();
  });
});

describe('cleanForSpeech', () => {
  it('strips markdown so symbols are not read aloud', () => {
    expect(cleanForSpeech('**Haan!** Ye [link](https://x.y) dekho\n# Title')).toBe('Haan! Ye link dekho Title');
  });
});

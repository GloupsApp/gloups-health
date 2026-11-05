import { describe, expect, it } from 'bun:test';
import { buildPhotoMessage } from './photo-prompt';

const base = { eatenAtLabel: 'mardi 19h40', recentCorrections: [], habits: '', portions: '' };

describe('photo message', () => {
  it('hands a plate-distance depth reading to the model as the scale', () => {
    const message = buildPhotoMessage({ ...base, depth: { distanceCm: 33, frameWidthCm: 34.6 } });
    expect(message).toContain('image large de 35 cm');
  });

  it('keeps a reading from across the room away from the model', () => {
    const message = buildPhotoMessage({ ...base, depth: { distanceCm: 170.2, frameWidthCm: 182.4 } });
    expect(message).not.toContain('capteur');
  });

  it('hands the note over as a complement to the photo, not as the meal', () => {
    const message = buildPhotoMessage({ ...base, note: 'avec du parmesan' });
    expect(message).toContain('avec du parmesan');
    expect(message).toContain('la photo reste ta source');
  });
});

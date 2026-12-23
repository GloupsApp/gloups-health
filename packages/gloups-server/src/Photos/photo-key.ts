import { PhotoWidth } from '@gloups/contracts';
import { Array as Arr, String as Str } from 'effect';

/** Follows from the meal, so a photo sent twice is kept once. */
export const photoKey = (photo: { readonly personId: string; readonly mealId: string; readonly position: number }) =>
  `${photo.personId}/${photo.mealId}/${photo.position}.jpg`;

/** Every photo of one person, and nobody else's. */
export const personPrefix = (personId: string) => `${personId}/`;

/** A smaller copy sits beside its photo. */
export const thumbnailKey = (copy: { readonly of: string; readonly width: PhotoWidth }) => `${copy.of}.w${copy.width}.jpg`;

export const thumbnailKeys = (key: string) => Arr.map(PhotoWidth.literals, (width) => thumbnailKey({ of: key, width }));

/** The photo an object is, or is a smaller copy of. */
export const originalKey = (key: string) => Str.replace(key, /\.w\d+\.jpg$/u, '');

/** Today's keys, and those from before the rebuild: `<person>/<time>-<random>.jpg`. One dot, so never a smaller copy. */
const AFTER_PERSON = /^(?:[\w-]{1,64}\/)?[\w-]{1,64}\.\w{1,8}$/u;

/** Whether a key someone sent names a photo of this person's. */
export const isPhotoOf = (personId: string) => {
  const prefix = personPrefix(personId);
  return (key: string) => Str.startsWith(key, prefix) && AFTER_PERSON.test(Str.slice(key, prefix.length));
};

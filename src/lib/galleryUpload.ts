import { ApiError, MediaAsset, uploadToGallery } from './api';

/** The Gallery's upload limit per file (MAX_UPLOAD_BYTES in apps/api media-assets.controller.ts). */
export const GALLERY_UPLOAD_MAX_BYTES = 25 * 1024 * 1024;

/** File types the Gallery takes: photos, videos and audio. SVG is refused on the server (it can carry scripts). */
export const GALLERY_UPLOAD_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,video/*,audio/*';

/** Pictures a new image can start from (what OpenAI reads). */
export const STARTING_PICTURE_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif';

export type UploadKind = 'image' | 'video' | 'audio';

export function uploadKind(file: File): UploadKind | null {
  const type = file.type.toLowerCase();
  if (type.startsWith('image/svg')) return null;
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('video/')) return 'video';
  if (type.startsWith('audio/')) return 'audio';
  return null;
}

export interface SkippedUpload {
  name: string;
  reason: string;
}

export interface UploadOutcome {
  uploaded: MediaAsset[];
  skipped: SkippedUpload[];
}

const KIND_WORDS: Record<UploadKind, string> = {
  image: 'a photo',
  video: 'a video',
  audio: 'an audio file',
};

/**
 * Uploads files into the Gallery one at a time (progress stays readable, and the server takes one file at a time),
 * skipping what it would refuse anyway: other file types, files over 25 MB, and pictures or videos beyond the
 * person's free room. `room` = how many more pictures and videos fit (audio does not count); null = not known, the
 * server decides. When the server says the Gallery is full, the remaining pictures and videos are skipped.
 */
export async function uploadFilesToGallery(
  files: File[],
  options: {
    room: number | null;
    /** Only these kinds are taken (default: photos, videos and audio). */
    accept?: UploadKind[];
    onProgress?: (done: number, total: number, current: string) => void;
  },
): Promise<UploadOutcome> {
  const accept = options.accept ?? ['image', 'video', 'audio'];
  let room = options.room;
  const uploaded: MediaAsset[] = [];
  const skipped: SkippedUpload[] = [];

  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    options.onProgress?.(index, files.length, file.name);
    const kind = uploadKind(file);
    if (!kind || !accept.includes(kind)) {
      skipped.push({
        name: file.name,
        reason:
          accept.length === 1
            ? `not ${KIND_WORDS[accept[0]]} (JPEG, PNG, WebP or GIF)`
            : 'not a photo, video or audio file',
      });
      continue;
    }
    if (file.size > GALLERY_UPLOAD_MAX_BYTES) {
      skipped.push({ name: file.name, reason: 'larger than 25 MB' });
      continue;
    }
    const countsTowardLimit = kind !== 'audio';
    if (countsTowardLimit && room !== null && room <= 0) {
      skipped.push({ name: file.name, reason: 'your Gallery is full' });
      continue;
    }
    try {
      // One at a time on purpose (see above).
      // eslint-disable-next-line no-await-in-loop
      uploaded.push(await uploadToGallery(file));
      if (countsTowardLimit && room !== null) room -= 1;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        room = 0;
        skipped.push({ name: file.name, reason: 'your Gallery is full' });
      } else {
        skipped.push({
          name: file.name,
          reason: err instanceof ApiError ? err.message : 'the upload failed - check your connection',
        });
      }
    }
  }
  options.onProgress?.(files.length, files.length, '');
  return { uploaded, skipped };
}

/** "3 skipped: a.svg (not a photo...), b.mov (larger than 25 MB) and 1 more" - short enough for one line. */
export function describeSkipped(skipped: SkippedUpload[], show = 3): string {
  const listed = skipped.slice(0, show).map((s) => `${s.name} (${s.reason})`);
  const more = skipped.length - listed.length;
  return `${skipped.length} not added: ${listed.join(', ')}${more > 0 ? ` and ${more} more` : ''}.`;
}

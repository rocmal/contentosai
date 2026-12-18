import { MediaAssetType } from './entities/media-asset.entity';

/**
 * What a file uploaded straight into the gallery becomes, decided by its MIME type.
 * Images, videos and audio (for example a voice recording from the phone) are accepted;
 * anything else returns null and is refused. SVG is refused too: it is a page that can carry
 * scripts, not a photo (and storage would keep it only as a download, see storedExtension).
 */
export function galleryTypeForUpload(mimeType: string | undefined): MediaAssetType | null {
  const type = (mimeType ?? '').toLowerCase();
  if (type.startsWith('image/svg')) return null;
  if (type.startsWith('image/')) return MediaAssetType.IMAGE;
  if (type.startsWith('video/')) return MediaAssetType.VIDEO;
  if (type.startsWith('audio/')) return MediaAssetType.AUDIO;
  return null;
}

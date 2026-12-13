const sharp = require("sharp");

const PRODUCT_PHOTOS_BUCKET = "product-photos";
const MAX_PHOTO_BYTES = 1024 * 1024; // 1 MB
const SIGNED_URL_TTL_SECONDS = 3600; // 1 hour

function detectImageFormat(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "png";
  }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "webp";
  }

  return null;
}

async function reencodeProductPhoto(buffer) {
  const format = detectImageFormat(buffer);
  if (!format) {
    const err = new Error("Only JPEG, PNG, or WebP images are allowed.");
    err.status = 400;
    throw err;
  }

  // Re-encoding strips EXIF/GPS metadata and resizes to max 400x400 WebP.
  return sharp(buffer)
    .rotate()
    .resize(400, 400, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();
}

async function signProductPhotoPath(supabaseAdmin, photoPath) {
  if (!photoPath || !supabaseAdmin?.storage) return null;
  try {
    const { data, error } = await supabaseAdmin.storage
      .from(PRODUCT_PHOTOS_BUCKET)
      .createSignedUrl(photoPath, SIGNED_URL_TTL_SECONDS);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  } catch {
    return null;
  }
}

async function signProductPhotoMap(supabaseAdmin, photoPaths) {
  const unique = [...new Set((photoPaths || []).filter(Boolean))];
  const urlMap = new Map();
  if (unique.length === 0 || !supabaseAdmin?.storage) return urlMap;

  try {
    const bucket = supabaseAdmin.storage.from(PRODUCT_PHOTOS_BUCKET);
    if (typeof bucket.createSignedUrls === "function") {
      const { data, error } = await bucket.createSignedUrls(unique, SIGNED_URL_TTL_SECONDS);
      if (!error && Array.isArray(data)) {
        for (const item of data) {
          if (item?.path && item?.signedUrl) {
            urlMap.set(item.path, item.signedUrl);
          }
        }
        return urlMap;
      }
    }
    await Promise.all(
      unique.map(async (p) => {
        const url = await signProductPhotoPath(supabaseAdmin, p);
        if (url) urlMap.set(p, url);
      })
    );
  } catch {
    // Non-fatal: return whatever signed URLs succeeded
  }
  return urlMap;
}

module.exports = {
  PRODUCT_PHOTOS_BUCKET,
  MAX_PHOTO_BYTES,
  SIGNED_URL_TTL_SECONDS,
  detectImageFormat,
  reencodeProductPhoto,
  signProductPhotoPath,
  signProductPhotoMap,
};

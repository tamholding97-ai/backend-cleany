import sharp from "sharp";
import { AppError } from "./errors";

// Uploaded pictures (the Dashboard API's and the Companies API's) are checked by reading them (not by their
// name or type), turned the right way up, stripped of their metadata (location etc.) and saved as WebP in three
// widths. The widths are never larger than the picture; a picture under 200 px on a side is first enlarged to
// 200 px.

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ACCEPTED = new Set(["jpeg", "png", "webp", "avif", "heif", "gif"]);
const MAX_PIXELS = 40_000_000;
const MIN_SIDE = 200;
const MAX_ENLARGED_SIDE = 4000;

export const VARIANTS = { small: 400, medium: 900, large: 1600 } as const;
export type VariantName = keyof typeof VARIANTS;

export interface ProcessedImage {
  width: number;
  height: number;
  variants: { name: VariantName; body: Buffer; width: number; height: number }[];
}

export async function processImage(input: Buffer): Promise<ProcessedImage> {
  const meta = await sharp(input, { limitInputPixels: MAX_PIXELS })
    .metadata()
    .catch(() => {
      throw new AppError("FILE_NOT_IMAGE", "This file isn't a picture we can use. Upload a JPG, PNG or WebP.");
    });
  if (!meta.format || !ACCEPTED.has(meta.format) || !meta.width || !meta.height) {
    throw new AppError("FILE_NOT_IMAGE", "This file isn't a picture we can use. Upload a JPG, PNG or WebP.");
  }
  // Width and height as shown (after turning it the right way up)
  const turned = (meta.orientation ?? 1) >= 5;
  let width = turned ? meta.height : meta.width;
  let height = turned ? meta.width : meta.height;

  // A small picture is enlarged (keeping its shape) until its shorter side is MIN_SIDE, instead of
  // being refused; the long side is kept under MAX_ENLARGED_SIDE for very thin pictures.
  let source = input;
  if (width < MIN_SIDE || height < MIN_SIDE) {
    const scale = Math.min(MIN_SIDE / Math.min(width, height), MAX_ENLARGED_SIDE / Math.max(width, height));
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
    source = await sharp(input, { limitInputPixels: MAX_PIXELS, animated: false })
      .rotate()
      .resize({ width, height, fit: "fill", kernel: "lanczos3" })
      .png()
      .toBuffer();
  }

  const variants = await Promise.all(
    (Object.entries(VARIANTS) as [VariantName, number][]).map(async ([name, maxWidth]) => {
      const { data, info } = await sharp(source, { limitInputPixels: MAX_PIXELS, animated: false })
        .rotate()
        .resize({ width: maxWidth, withoutEnlargement: true })
        .webp({ quality: name === "small" ? 75 : 80 })
        .toBuffer({ resolveWithObject: true });
      return { name, body: data, width: info.width, height: info.height };
    }),
  );
  return { width, height, variants };
}

/**
 * A square picture (a profile photo): turned the right way up, cropped to its middle and resized to `size` pixels,
 * as WebP. FILE_NOT_IMAGE when it isn't a picture we can read (send iPhone photos as JPEG).
 */
export async function squarePicture(input: Buffer, size = 512) {
  const meta = await sharp(input, { limitInputPixels: MAX_PIXELS })
    .metadata()
    .catch(() => null);
  if (!meta?.format || !ACCEPTED.has(meta.format) || !meta.width || !meta.height) throw new AppError("FILE_NOT_IMAGE", "This file isn't a picture we can use. Upload a JPG, PNG or WebP.");
  const body = await sharp(input, { limitInputPixels: MAX_PIXELS, animated: false })
    .rotate()
    .resize({ width: size, height: size, fit: "cover", position: "attention" })
    .webp({ quality: 82 })
    .toBuffer()
    .catch(() => {
      throw new AppError("FILE_NOT_IMAGE", "This file isn't a picture we can use. Upload a JPG, PNG or WebP.");
    });
  return { body, width: size, height: size };
}

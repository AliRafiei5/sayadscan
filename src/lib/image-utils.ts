// Runs in the browser only (uses canvas).

const MAX_SIDE = 2000; // longest side in pixels
const START_QUALITY = 0.88; // JPEG quality
const MIN_QUALITY = 0.5;
const MAX_OUTPUT_BYTES = 3.5 * 1024 * 1024; // server limit is 4 MB

function canvasToBlob(
  canvas: HTMLCanvasElement,
  quality: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error("Could not encode the image")),
      "image/jpeg",
      quality,
    );
  });
}

/**
 * Shrinks a photo/scan so it can be uploaded: resizes it (longest side
 * <= 2000 px) and re-encodes it as JPEG. Lowers the quality step by step
 * if the result is still too big.
 */
export async function compressImage(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);

  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas is not supported");

    // White background (PNG scans may be transparent; JPEG has no alpha).
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);

    let quality = START_QUALITY;
    let blob = await canvasToBlob(canvas, quality);
    while (blob.size > MAX_OUTPUT_BYTES && quality > MIN_QUALITY) {
      quality -= 0.1;
      blob = await canvasToBlob(canvas, quality);
    }
    if (blob.size > MAX_OUTPUT_BYTES) {
      throw new Error("Image is still too large after compression");
    }

    const baseName = file.name.replace(/\.[^.]+$/, "") || "cheque";
    return new File([blob], `${baseName}.jpg`, { type: "image/jpeg" });
  } finally {
    bitmap.close();
  }
}
// Pixel helpers shared by image, sequence and MP4 export. No DOM or three.js dependency.

/** Base64 of a byte array, in chunks so large frames do not overflow the call stack. */
export function bytesToBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
  }
  return btoa(binary);
}

/** Copy of tightly packed RGBA rows in reverse order (top-down becomes bottom-up and back). */
export function flipRows(rgba, width, height) {
  const out = new rgba.constructor(rgba.length), stride = width * 4;
  for (let y = 0; y < height; y++) out.set(rgba.subarray(y * stride, (y + 1) * stride), (height - 1 - y) * stride);
  return out;
}

/** Top-down canvas pixels to the bottom-up base64 frame the Android MP4 encoder expects. */
export function rgbaToBottomUpBase64(rgba, width, height) {
  return bytesToBase64(flipRows(new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.length), width, height));
}

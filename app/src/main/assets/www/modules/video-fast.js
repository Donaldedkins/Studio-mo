// Fast MP4 path: the WebView's H.264 encoder takes frames straight from the render canvas, so only the small
// compressed chunks cross into Android (no readPixels, raw base64 or Java colour conversion).
import { bytesToBase64, flipRows } from './frames.js';

let broken = false; // after one failure, the next export uses the classic path

/** Encoder config this device accepts, or null to use the classic path. */
export async function fastConfig(width, height, fps, bitrate, saver = globalThis.AndroidSaver, Encoder = globalThis.VideoEncoder) {
  if (broken || !Encoder || !globalThis.VideoFrame || typeof saver?.startChunkVideo !== 'function') return null;
  // Baseline profile (no B-frames), level 4.2 then 5.1 for large sizes.
  for (const codec of ['avc1.42002A', 'avc1.420033']) {
    const config = { codec, width, height, bitrate, framerate: fps, latencyMode: 'quality', avc: { format: 'annexb' } };
    try { if ((await Encoder.isConfigSupported(config)).supported) return config; } catch { /* try the next one */ }
  }
  return null;
}

export function createFastVideo(config, saver = globalThis.AndroidSaver) {
  const { width, height, framerate: fps } = config;
  let error = null, sent = 0, added = 0;
  const encoder = new VideoEncoder({
    output(chunk) {
      if (error) return;
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      if (saver.addVideoChunk(bytesToBase64(data), chunk.timestamp, chunk.type === 'key')) sent++;
      else error = new Error('Android could not write the video.');
    },
    error(e) { error = e; },
  });
  encoder.configure(config);
  const check = () => { if (error) { broken = true; throw error; } };
  const submit = async frame => {
    try { encoder.encode(frame, { keyFrame: added % (fps * 2) === 0 }); added++; }
    catch (e) { error ||= e; }
    finally { frame.close(); }
    while (!error && encoder.encodeQueueSize > 2) await new Promise(r => setTimeout(r, 2));
    check();
  };
  const timing = () => ({ timestamp: Math.round(added * 1e6 / fps), duration: Math.round(1e6 / fps) });
  return {
    /** Call in the same task as the draw, while the WebGL canvas still holds the picture. */
    addCanvas: canvas => submit(new VideoFrame(canvas, { ...timing(), alpha: 'discard' })),
    /** Bottom-up RGBA (readPixels order), used for motion blur. */
    addPixels: rgba => submit(new VideoFrame(flipRows(rgba, width, height),
      { ...timing(), format: 'RGBX', codedWidth: width, codedHeight: height })),
    async finish() {
      try { await encoder.flush(); } catch (e) { error ||= e; }
      if (!error && sent !== added) error = new Error(`Encoder returned ${sent} of ${added} frames.`);
      check();
      encoder.close();
    },
    close() { broken = true; if (encoder.state !== 'closed') encoder.close(); },
  };
}

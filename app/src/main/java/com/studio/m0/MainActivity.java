package com.studio.m0;

import android.app.Activity;
import android.graphics.Color;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaFormat;
import android.media.MediaMuxer;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.view.WindowManager;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import com.studio.m0.render.FilamentRenderer;
import com.studio.m0.render.FilamentSceneBridge;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;

public class MainActivity extends Activity {
    private static final int PICK = 1, SAVE = 2;
    private WebView web;
    private FrameLayout root;
    private FilamentSceneBridge filamentBridge;
    private ValueCallback<Uri[]> chooser;
    private FileOutputStream saveStream;
    private File saveFile;
    private MediaCodec videoEncoder;
    private MediaMuxer videoMuxer;
    private int videoTrack = -1, videoWidth, videoHeight, videoFps, videoColorFormat;
    private long videoFrameIndex;
    private boolean videoMuxerStarted;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        root = new FrameLayout(this);
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        web.addJavascriptInterface(new Saver(), "AndroidSaver");

        // Serve the bundled files from a private https address so JavaScript modules load.
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (!"app.local".equals(u.getHost())) return null;
                String path = u.getPath().substring(1);
                String type = path.endsWith(".js") ? "text/javascript"
                        : path.endsWith(".html") ? "text/html" : "application/octet-stream";
                try {
                    return new WebResourceResponse(type, "UTF-8", getAssets().open("www/" + path));
                } catch (IOException e) {
                    return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found",
                            null, new ByteArrayInputStream(new byte[0]));
                }
            }

            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                Toast.makeText(MainActivity.this, "Ran out of memory. Restarting.",
                        Toast.LENGTH_LONG).show();
                recreate();
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = callback;
                // Show every file: Android has no file type for fbx, glb or hdr.
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,
                        params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                startActivityForResult(i, PICK);
                return true;
            }
        });
        // Filament is optional and is created only if the user explicitly selects it.
        // This keeps app launch and the default renderer independent of native GPU support.
        filamentBridge = new FilamentSceneBridge(this, root);
        web.setBackgroundColor(Color.TRANSPARENT);
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.addJavascriptInterface(filamentBridge, "AndroidFilament");
        setContentView(root);
        web.loadUrl("https://app.local/index.html");
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        boolean ok = result == RESULT_OK && data != null;
        if (request == PICK && chooser != null) {
            Uri[] uris = null;
            if (ok) {
                ClipData clip = data.getClipData();
                if (clip != null) {
                    uris = new Uri[clip.getItemCount()];
                    for (int i = 0; i < uris.length; i++) uris[i] = clip.getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    uris = new Uri[]{data.getData()};
                }
            }
            chooser.onReceiveValue(uris);
            chooser = null;
        } else if (request == SAVE && ok && saveFile != null) {
            try (InputStream in = new FileInputStream(saveFile);
                 OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                Toast.makeText(this, "Saved", Toast.LENGTH_SHORT).show();
            } catch (Exception e) {
                Toast.makeText(this, "Save failed: " + e.getMessage(), Toast.LENGTH_LONG).show();
            }
        }
    }

    /** The page sends a file in base64 pieces, then Android asks where to save it. */
    private class Saver {
        @JavascriptInterface
        public void begin() throws IOException {
            saveFile = new File(getCacheDir(), "export.tmp");
            saveStream = new FileOutputStream(saveFile);
        }

        @JavascriptInterface
        public void chunk(String base64) throws IOException {
            saveStream.write(Base64.decode(base64, Base64.DEFAULT));
        }

        @JavascriptInterface
        public void finish(String name, String mime) throws IOException {
            saveStream.close();
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(mime);
                i.putExtra(Intent.EXTRA_TITLE, name);
                startActivityForResult(i, SAVE);
            });
        }

        // These methods must live on the exact object registered with WebView.
        // MainActivity-level @JavascriptInterface methods are not exposed when
        // the registered object is an instance of this inner Saver class.
        @JavascriptInterface
        public boolean startVideo(int width, int height, int fps, int bitrate) {
            return MainActivity.this.startVideo(width, height, fps, bitrate);
        }

        @JavascriptInterface
        public boolean addVideoFrame(String base64Rgba) {
            return MainActivity.this.addVideoFrame(base64Rgba);
        }

        @JavascriptInterface
        public boolean finishVideo() {
            return MainActivity.this.finishVideo();
        }

        @JavascriptInterface
        public void cancelVideo() {
            MainActivity.this.cancelVideo();
        }
    }


    /** Start an AVC encoder. Frames arrive as tightly packed RGBA from the WebGL render canvas. */
    @JavascriptInterface
    public synchronized boolean startVideo(int width, int height, int fps, int bitrate) {
        try {
            stopVideoEncoder(false);
            videoWidth = width & ~1;
            videoHeight = height & ~1;
            videoFps = Math.max(1, Math.min(60, fps));
            MediaFormat format = MediaFormat.createVideoFormat("video/avc", videoWidth, videoHeight);
            MediaCodec codec = MediaCodec.createEncoderByType("video/avc");
            MediaCodecInfo.CodecCapabilities caps = codec.getCodecInfo().getCapabilitiesForType("video/avc");
            int chosen = -1;
            for (int candidate : new int[]{MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Planar,
                    MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420SemiPlanar}) {
                for (int supported : caps.colorFormats) if (supported == candidate) chosen = candidate;
                if (chosen != -1) break;
            }
            if (chosen == -1) throw new IOException("This device has no supported YUV420 AVC input format");
            videoColorFormat = chosen;
            format.setInteger(MediaFormat.KEY_COLOR_FORMAT, chosen);
            format.setInteger(MediaFormat.KEY_BIT_RATE, Math.max(1000000, bitrate));
            format.setInteger(MediaFormat.KEY_FRAME_RATE, videoFps);
            format.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 2);
            codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
            codec.start();
            videoEncoder = codec;
            File out = new File(getCacheDir(), "anora-video.mp4");
            if (out.exists()) out.delete();
            videoMuxer = new MediaMuxer(out.getAbsolutePath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
            videoTrack = -1;
            videoMuxerStarted = false;
            videoFrameIndex = 0;
            saveFile = out;
            return true;
        } catch (Exception e) {
            stopVideoEncoder(false);
            final String message = e.getMessage() == null ? "Could not start MP4 encoder" : e.getMessage();
            runOnUiThread(() -> Toast.makeText(MainActivity.this, message, Toast.LENGTH_LONG).show());
            return false;
        }
    }

    @JavascriptInterface
    public synchronized boolean addVideoFrame(String base64Rgba) {
        try {
            if (videoEncoder == null) throw new IOException("Video encoder is not running");
            byte[] rgba = Base64.decode(base64Rgba, Base64.DEFAULT);
            byte[] yuv = rgbaToYuv420(rgba, videoWidth, videoHeight, videoColorFormat);
            int inputIndex = videoEncoder.dequeueInputBuffer(10000);
            if (inputIndex < 0) throw new IOException("Video encoder input timed out");
            ByteBuffer input = videoEncoder.getInputBuffer(inputIndex);
            if (input == null || input.capacity() < yuv.length) throw new IOException("Video frame is too large for encoder");
            input.clear();
            input.put(yuv);
            long pts = videoFrameIndex * 1000000L / videoFps;
            videoEncoder.queueInputBuffer(inputIndex, 0, yuv.length, pts, 0);
            videoFrameIndex++;
            drainVideoEncoder(false);
            return true;
        } catch (Exception e) {
            final String message = e.getMessage() == null ? "MP4 frame encoding failed" : e.getMessage();
            runOnUiThread(() -> Toast.makeText(MainActivity.this, message, Toast.LENGTH_LONG).show());
            return false;
        }
    }

    @JavascriptInterface
    public synchronized boolean finishVideo() {
        try {
            if (videoEncoder == null) throw new IOException("No video export is active");
            int inputIndex = videoEncoder.dequeueInputBuffer(10000);
            if (inputIndex >= 0) videoEncoder.queueInputBuffer(inputIndex, 0, 0,
                    videoFrameIndex * 1000000L / videoFps, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
            drainVideoEncoder(true);
            videoEncoder.stop();
            videoEncoder.release();
            videoEncoder = null;
            if (videoMuxerStarted) videoMuxer.stop();
            videoMuxer.release();
            videoMuxer = null;
            videoMuxerStarted = false;
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("video/mp4");
                i.putExtra(Intent.EXTRA_TITLE, "Anora-Render.mp4");
                startActivityForResult(i, SAVE);
            });
            return true;
        } catch (Exception e) {
            stopVideoEncoder(false);
            final String message = e.getMessage() == null ? "Could not finish MP4 file" : e.getMessage();
            runOnUiThread(() -> Toast.makeText(MainActivity.this, message, Toast.LENGTH_LONG).show());
            return false;
        }
    }

    private void drainVideoEncoder(boolean end) throws IOException {
        MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
        while (true) {
            int index = videoEncoder.dequeueOutputBuffer(info, end ? 10000 : 0);
            if (index == MediaCodec.INFO_TRY_AGAIN_LATER) {
                if (!end) break;
                continue;
            }
            if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                if (videoMuxerStarted) throw new IOException("Encoder output format changed twice");
                videoTrack = videoMuxer.addTrack(videoEncoder.getOutputFormat());
                videoMuxer.start();
                videoMuxerStarted = true;
            } else if (index >= 0) {
                ByteBuffer data = videoEncoder.getOutputBuffer(index);
                if (data != null && info.size > 0 && videoMuxerStarted) {
                    data.position(info.offset);
                    data.limit(info.offset + info.size);
                    videoMuxer.writeSampleData(videoTrack, data, info);
                }
                boolean eos = (info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0;
                videoEncoder.releaseOutputBuffer(index, false);
                if (eos) break;
            }
        }
    }

    private byte[] rgbaToYuv420(byte[] rgba, int width, int height, int format) throws IOException {
        int frame = width * height;
        if (rgba.length != frame * 4) throw new IOException("Invalid RGBA frame size");
        byte[] out = new byte[frame * 3 / 2];
        int uStart = frame, vStart = frame + frame / 4;
        for (int y = 0; y < height; y++) {
            int sourceY = height - 1 - y; // WebGL readPixels starts at the bottom row.
            for (int x = 0; x < width; x++) {
                int p = (sourceY * width + x) * 4;
                int r = rgba[p] & 255, g = rgba[p + 1] & 255, b = rgba[p + 2] & 255;
                int yy = ((66 * r + 129 * g + 25 * b + 128) >> 8) + 16;
                out[y * width + x] = (byte) Math.max(0, Math.min(255, yy));
                if ((y & 1) == 0 && (x & 1) == 0) {
                    int u = ((-38 * r - 74 * g + 112 * b + 128) >> 8) + 128;
                    int v = ((112 * r - 94 * g - 18 * b + 128) >> 8) + 128;
                    int ci = (y / 2) * (width / 2) + (x / 2);
                    if (format == MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Planar) {
                        out[uStart + ci] = (byte) Math.max(0, Math.min(255, u));
                        out[vStart + ci] = (byte) Math.max(0, Math.min(255, v));
                    } else {
                        int uv = frame + ci * 2;
                        out[uv] = (byte) Math.max(0, Math.min(255, u));
                        out[uv + 1] = (byte) Math.max(0, Math.min(255, v));
                    }
                }
            }
        }
        return out;
    }

    @JavascriptInterface
    public synchronized void cancelVideo() {
        File partial = saveFile;
        stopVideoEncoder(false);
        if (partial != null && partial.getName().equals("anora-video.mp4")) partial.delete();
    }

    private void stopVideoEncoder(boolean finish) {
        try { if (videoEncoder != null) { videoEncoder.stop(); videoEncoder.release(); } } catch (Exception ignored) {}
        try { if (videoMuxer != null) videoMuxer.release(); } catch (Exception ignored) {}
        videoEncoder = null; videoMuxer = null; videoMuxerStarted = false; videoTrack = -1;
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("(function(){return window.anoraHandleBack ? window.anoraHandleBack() : false})()", value -> {
            if (!"true".equals(value)) {
                new AlertDialog.Builder(MainActivity.this)
                        .setMessage("Close Anora 3D?")
                        .setPositiveButton("Close", (d, w) -> finish())
                        .setNegativeButton("Stay", null)
                        .show();
            }
        });
    }

    @Override protected void onPause() {
        super.onPause();
        web.onPause();
        if (filamentBridge != null) filamentBridge.pause();
    }
    @Override protected void onResume() {
        super.onResume();
        web.onResume();
        if (filamentBridge != null) filamentBridge.resume();
    }
    @Override protected void onDestroy() {
        if (filamentBridge != null) filamentBridge.dispose();
        if (web != null) web.destroy();
        super.onDestroy();
    }
}

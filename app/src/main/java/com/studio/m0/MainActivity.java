package com.studio.m0;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.IntentFilter;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Debug;
import android.os.PowerManager;
import android.os.Process;
import android.os.SystemClock;
import android.graphics.Color;
import android.media.Image;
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
import com.studio.m0.storage.FileBrowser;
import com.studio.m0.storage.ProjectStorage;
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
import android.provider.Settings;

import org.json.JSONObject;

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
    private int videoTrack = -1, videoWidth, videoHeight, videoFps;
    private long videoFrameIndex;
    private boolean videoMuxerStarted;
    private boolean resumed, keepWebAlive;
    private Runnable pendingLaunch;

    /** The file picker cannot open while Anora is in the background, so it waits until the user is back. */
    private void launchWhenVisible(Runnable launch) {
        if (resumed) launch.run(); else pendingLaunch = launch;
    }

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
        web.addJavascriptInterface(new Device(), "AndroidDevice");
        web.addJavascriptInterface(new RenderBridge(), "AndroidRender");
        // Projects live as files in private app storage, not in WebView localStorage.
        web.addJavascriptInterface(new ProjectStorage(getFilesDir()), "AndroidProjects");

        web.addJavascriptInterface(new com.studio.m0.render.DepthBridge(this, web), "AndroidDepth");

        final FileBrowser files = new FileBrowser(this);
        web.addJavascriptInterface(files, "AndroidFiles");

        // Serve the bundled files from a private https address so JavaScript modules load.
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (!"app.local".equals(u.getHost())) return null;
                String path = u.getPath().substring(1);
                if (path.startsWith("_file/")) {
                    try {
                        return new WebResourceResponse(FileBrowser.mimeOf(path), null,
                                files.open("/" + path.substring(6)));
                    } catch (IOException e) {
                        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found",
                                null, new ByteArrayInputStream(new byte[0]));
                    }
                }
                if (path.startsWith("_thumb/")) {
                    try {
                        String size = u.getQueryParameter("s");
                        return new WebResourceResponse("image/jpeg", null,
                                files.thumbnail("/" + path.substring(7), size == null ? 96 : Integer.parseInt(size)));
                    } catch (IOException | NumberFormatException e) {
                        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found",
                                null, new ByteArrayInputStream(new byte[0]));
                    }
                }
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

    /** Read-only phone readings for the health overlay. The page asks about once a second. */
    private class Device {
        private long cpuAt, cpuUsed, memoryAt;
        private long appKb = -1;

        @JavascriptInterface
        public synchronized String read() {
            JSONObject out = new JSONObject();
            try {
                long now = SystemClock.elapsedRealtime();
                int cores = Runtime.getRuntime().availableProcessors();
                out.put("model", Build.MODEL);
                out.put("cores", cores);

                ActivityManager.MemoryInfo memory = new ActivityManager.MemoryInfo();
                ((ActivityManager) getSystemService(ACTIVITY_SERVICE)).getMemoryInfo(memory);
                out.put("availMB", memory.availMem / 1048576);
                out.put("totalMB", memory.totalMem / 1048576);
                out.put("lowMemory", memory.lowMemory);
                // Measuring our own footprint is the costly reading, so it is refreshed less often.
                if (appKb < 0 || now - memoryAt >= 5000) { appKb = Debug.getPss(); memoryAt = now; }
                out.put("appMB", appKb / 1024);

                long used = Process.getElapsedCpuTime();
                if (cpuAt > 0 && now > cpuAt)
                    out.put("cpu", Math.min(100, Math.round(100f * (used - cpuUsed) / ((now - cpuAt) * cores))));
                cpuAt = now;
                cpuUsed = used;

                Intent battery = registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
                if (battery != null) {
                    int level = battery.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
                    int scale = battery.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
                    if (level >= 0 && scale > 0) out.put("battery", level * 100 / scale);
                    out.put("charging", battery.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0);
                    int tenths = battery.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0);
                    if (tenths > 0) out.put("tempC", tenths / 10.0);
                }
                PowerManager power = (PowerManager) getSystemService(POWER_SERVICE);
                out.put("powerSave", power.isPowerSaveMode());
                if (Build.VERSION.SDK_INT >= 29) out.put("thermal", power.getCurrentThermalStatus());
                out.put("freeMB", getFilesDir().getUsableSpace() / 1048576);
            } catch (Exception ignored) {
                // A reading this phone cannot give is simply left out.
            }
            return out.toString();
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
            runOnUiThread(() -> launchWhenVisible(() -> {
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(mime);
                i.putExtra(Intent.EXTRA_TITLE, name);
                startActivityForResult(i, SAVE);
            }));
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
        public boolean startChunkVideo(int width, int height, int fps) {
            return MainActivity.this.startChunkVideo(width, height, fps);
        }

        @JavascriptInterface
        public boolean addVideoChunk(String base64, double ptsUs, boolean key) {
            return MainActivity.this.addVideoChunk(base64, (long) ptsUs, key);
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
            // Flexible YUV lets each phone's encoder describe its own plane layout and padding.
            format.setInteger(MediaFormat.KEY_COLOR_FORMAT,
                    MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible);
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

    private boolean chunkMode;

    /** Muxer only: the WebView has already encoded the H.264 (Annex B) chunks. */
    public synchronized boolean startChunkVideo(int width, int height, int fps) {
        try {
            stopVideoEncoder(false);
            videoWidth = width;
            videoHeight = height;
            videoFps = Math.max(1, Math.min(60, fps));
            File out = new File(getCacheDir(), "anora-video.mp4");
            if (out.exists()) out.delete();
            videoMuxer = new MediaMuxer(out.getAbsolutePath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
            chunkMode = true;
            saveFile = out;
            return true;
        } catch (Exception e) {
            stopVideoEncoder(false);
            return false;
        }
    }

    public synchronized boolean addVideoChunk(String base64, long ptsUs, boolean key) {
        try {
            if (!chunkMode || videoMuxer == null) throw new IOException("No video export is active");
            byte[] data = Base64.decode(base64, Base64.DEFAULT);
            if (!videoMuxerStarted) {
                // The first key chunk carries SPS and PPS, which the MP4 track header needs.
                byte[] sps = findNal(data, 7), pps = findNal(data, 8);
                if (!key || sps == null || pps == null) throw new IOException("Video stream has no header");
                MediaFormat format = MediaFormat.createVideoFormat("video/avc", videoWidth, videoHeight);
                format.setByteBuffer("csd-0", ByteBuffer.wrap(sps));
                format.setByteBuffer("csd-1", ByteBuffer.wrap(pps));
                videoTrack = videoMuxer.addTrack(format);
                videoMuxer.start();
                videoMuxerStarted = true;
            }
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            info.set(0, data.length, ptsUs, key ? MediaCodec.BUFFER_FLAG_KEY_FRAME : 0);
            videoMuxer.writeSampleData(videoTrack, ByteBuffer.wrap(data), info);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** The NAL unit of the given type, with a four-byte start code, or null. */
    private static byte[] findNal(byte[] d, int type) {
        for (int i = 0; i + 3 < d.length; i++) {
            if (d[i] != 0 || d[i + 1] != 0 || d[i + 2] != 1 || (d[i + 3] & 31) != type) continue;
            int end = i + 3;
            while (end + 2 < d.length && !(d[end] == 0 && d[end + 1] == 0 && (d[end + 2] == 1 || d[end + 2] == 0))) end++;
            if (end + 2 >= d.length) end = d.length;
            byte[] nal = new byte[end - i + 1];
            nal[3] = 1;
            System.arraycopy(d, i + 3, nal, 4, end - i - 3);
            return nal;
        }
        return null;
    }

    @JavascriptInterface
    public synchronized boolean addVideoFrame(String base64Rgba) {
        try {
            if (videoEncoder == null) throw new IOException("Video encoder is not running");
            byte[] rgba = Base64.decode(base64Rgba, Base64.DEFAULT);
            if (rgba.length != videoWidth * videoHeight * 4) throw new IOException("Invalid RGBA frame size");
            int inputIndex = awaitInputBuffer();
            Image image = videoEncoder.getInputImage(inputIndex);
            if (image == null) throw new IOException("Encoder did not provide a writable frame");
            writeYuv(rgba, image, videoWidth, videoHeight);
            long pts = videoFrameIndex * 1000000L / videoFps;
            videoEncoder.queueInputBuffer(inputIndex, 0, videoWidth * videoHeight * 3 / 2, pts, 0);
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
            if (chunkMode) {
                if (!videoMuxerStarted) throw new IOException("No frames were written");
            } else {
                if (videoEncoder == null) throw new IOException("No video export is active");
                videoEncoder.queueInputBuffer(awaitInputBuffer(), 0, 0,
                        videoFrameIndex * 1000000L / videoFps, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                drainVideoEncoder(true);
                videoEncoder.stop();
                videoEncoder.release();
                videoEncoder = null;
            }
            chunkMode = false;
            if (videoMuxerStarted) videoMuxer.stop();
            videoMuxer.release();
            videoMuxer = null;
            videoMuxerStarted = false;
            runOnUiThread(() -> launchWhenVisible(() -> {
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("video/mp4");
                i.putExtra(Intent.EXTRA_TITLE, "Anora-Render.mp4");
                startActivityForResult(i, SAVE);
            }));
            return true;
        } catch (Exception e) {
            stopVideoEncoder(false);
            final String message = e.getMessage() == null ? "Could not finish MP4 file" : e.getMessage();
            runOnUiThread(() -> Toast.makeText(MainActivity.this, message, Toast.LENGTH_LONG).show());
            return false;
        }
    }

    /** Wait for a free input buffer, draining output meanwhile so the encoder cannot stall. */
    private int awaitInputBuffer() throws IOException {
        long deadline = System.nanoTime() + 5_000_000_000L;
        while (System.nanoTime() < deadline) {
            int index = videoEncoder.dequeueInputBuffer(10000);
            if (index >= 0) return index;
            drainVideoEncoder(false);
        }
        throw new IOException("Video encoder input timed out");
    }

    private void drainVideoEncoder(boolean end) throws IOException {
        MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
        long deadline = System.nanoTime() + 10_000_000_000L;
        while (true) {
            int index = videoEncoder.dequeueOutputBuffer(info, end ? 10000 : 0);
            if (index == MediaCodec.INFO_TRY_AGAIN_LATER) {
                if (!end) break;
                if (System.nanoTime() > deadline) throw new IOException("Video encoder did not finish");
                continue;
            }
            if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                if (videoMuxerStarted) throw new IOException("Encoder output format changed twice");
                videoTrack = videoMuxer.addTrack(videoEncoder.getOutputFormat());
                videoMuxer.start();
                videoMuxerStarted = true;
            } else if (index >= 0) {
                // Codec setup data is already in the track format; it must not be written as a sample.
                if ((info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0) info.size = 0;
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

    private static void writeYuv(byte[] rgba, Image image, int width, int height) {
        Image.Plane[] planes = image.getPlanes();
        ByteBuffer yp = planes[0].getBuffer(), up = planes[1].getBuffer(), vp = planes[2].getBuffer();
        int yRow = planes[0].getRowStride(), yStep = planes[0].getPixelStride();
        int uRow = planes[1].getRowStride(), uStep = planes[1].getPixelStride();
        int vRow = planes[2].getRowStride(), vStep = planes[2].getPixelStride();
        for (int y = 0; y < height; y++) {
            int sourceY = height - 1 - y; // WebGL readPixels starts at the bottom row.
            for (int x = 0; x < width; x++) {
                int p = (sourceY * width + x) * 4;
                int r = rgba[p] & 255, g = rgba[p + 1] & 255, b = rgba[p + 2] & 255;
                int yy = ((66 * r + 129 * g + 25 * b + 128) >> 8) + 16;
                yp.put(y * yRow + x * yStep, (byte) Math.max(0, Math.min(255, yy)));
                if ((y & 1) == 0 && (x & 1) == 0) {
                    int u = ((-38 * r - 74 * g + 112 * b + 128) >> 8) + 128;
                    int v = ((112 * r - 94 * g - 18 * b + 128) >> 8) + 128;
                    up.put((y / 2) * uRow + (x / 2) * uStep, (byte) Math.max(0, Math.min(255, u)));
                    vp.put((y / 2) * vRow + (x / 2) * vStep, (byte) Math.max(0, Math.min(255, v)));
                }
            }
        }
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
        videoEncoder = null; videoMuxer = null; videoMuxerStarted = false; videoTrack = -1; chunkMode = false;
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

    /** What the page tells Android about a running render: keep alive, progress, finish, and whether Cancel was pressed. */
    private class RenderBridge {
        @JavascriptInterface public void begin(int total, String engine) {
            keepWebAlive = !"filament".equals(engine);   // Filament's native surface is released in the background
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED)
                    requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 7);
                try { RenderService.start(MainActivity.this, total); } catch (RuntimeException ignored) { }
            });
        }
        @JavascriptInterface public void progress(int done, int total, String left) { RenderService.progress(done, total, left); }
        @JavascriptInterface public void finish(boolean ok, String message) { keepWebAlive = false; RenderService.finish(MainActivity.this, ok, message); }
        @JavascriptInterface public boolean cancelRequested() { return RenderService.isCancelRequested(); }
        @JavascriptInterface public boolean canOverlay() { return RenderService.canOverlay(MainActivity.this); }
        @JavascriptInterface public boolean isForeground() { return resumed; }
        @JavascriptInterface public void askOverlay() {
            runOnUiThread(() -> {
                try { startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName()))); }
                catch (RuntimeException ignored) { }
            });
        }
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent != null && intent.getBooleanExtra("anora_render_done", false) && web != null)
            web.evaluateJavascript("window.anoraRenderPreview && window.anoraRenderPreview()", null);
    }

    @Override protected void onPause() {
        resumed = false;
        super.onPause();
        if (RenderService.isActive()) RenderService.setBackground(true);
        if (!(RenderService.isActive() && keepWebAlive)) {
            web.onPause();
            if (filamentBridge != null) filamentBridge.pause();
        }
    }
    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        RenderService.setBackground(false);
        web.onResume();
        if (filamentBridge != null) filamentBridge.resume();
        if (pendingLaunch != null) { Runnable r = pendingLaunch; pendingLaunch = null; r.run(); }
    }
    @Override protected void onDestroy() {
        if (filamentBridge != null) filamentBridge.dispose();
        if (web != null) web.destroy();
        super.onDestroy();
    }
}

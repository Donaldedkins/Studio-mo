package com.studio.m0.render;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtSession;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.util.Arrays;
import java.util.Collections;

/** Offline monocular depth (Depth Anything V2 Small, int8) for Image to Mesh. Output: larger = nearer. */
public final class DepthBridge {
    private static final String MODEL = "models/depth.onnx";
    private final Context context;
    private final WebView web;
    private final Object lock = new Object();

    public DepthBridge(Context context, WebView web) { this.context = context; this.web = web; }

    @JavascriptInterface
    public boolean available() {
        try (InputStream in = context.getAssets().open(MODEL)) { return true; }
        catch (Exception e) { return false; }
    }

    /** picture: base64 JPEG whose sides are multiples of 14. Answers through window.__anoraDepth(id, json). */
    @JavascriptInterface
    public void estimate(String id, String picture) {
        new Thread(() -> {
            JSONObject out = new JSONObject();
            try {
                synchronized (lock) { run(picture, out); }
            } catch (Throwable e) {
                try { out.put("error", String.valueOf(e.getMessage())); } catch (Exception ignored) { }
            }
            final String js = "window.__anoraDepth&&window.__anoraDepth(" + JSONObject.quote(id) + "," + out + ")";
            web.post(() -> web.evaluateJavascript(js, null));
        }, "anora-depth").start();
    }

    private void run(String picture, JSONObject out) throws Exception {
        byte[] jpg = Base64.decode(picture, Base64.DEFAULT);
        Bitmap bmp = BitmapFactory.decodeByteArray(jpg, 0, jpg.length);
        int w = bmp.getWidth(), h = bmp.getHeight();
        int[] px = new int[w * h];
        bmp.getPixels(px, 0, w, 0, 0, w, h);
        bmp.recycle();
        float[] mean = {0.485f, 0.456f, 0.406f}, std = {0.229f, 0.224f, 0.225f};
        FloatBuffer in = ByteBuffer.allocateDirect(w * h * 12).order(ByteOrder.nativeOrder()).asFloatBuffer();
        for (int c = 0; c < 3; c++)
            for (int p : px) in.put((((p >> (16 - 8 * c)) & 255) / 255f - mean[c]) / std[c]);
        in.rewind();
        byte[] model;
        try (InputStream s = context.getAssets().open(MODEL)) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream(1 << 25);
            byte[] chunk = new byte[1 << 16];
            for (int n; (n = s.read(chunk)) > 0; ) bytes.write(chunk, 0, n);
            model = bytes.toByteArray();
        }
        OrtEnvironment env = OrtEnvironment.getEnvironment();
        try (OrtSession.SessionOptions options = new OrtSession.SessionOptions()) {
            options.setIntraOpNumThreads(Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors() / 2)));
            try (OrtSession session = env.createSession(model, options);
                 OnnxTensor tensor = OnnxTensor.createTensor(env, in, new long[]{1, 3, h, w});
                 OrtSession.Result result = session.run(Collections.singletonMap(session.getInputNames().iterator().next(), tensor))) {
                OnnxTensor value = (OnnxTensor) result.get(0);
                long[] shape = value.getInfo().getShape();
                int dh = (int) shape[shape.length - 2], dw = (int) shape[shape.length - 1];
                float[] d = new float[dw * dh];
                value.getFloatBuffer().get(d);
                // Clip 0.5% outliers so one stray pixel cannot flatten the whole scene.
                float[] sorted = d.clone();
                Arrays.sort(sorted);
                float lo = sorted[sorted.length / 200], hi = sorted[sorted.length - 1 - sorted.length / 200];
                float span = Math.max(1e-6f, hi - lo);
                ByteBuffer packed = ByteBuffer.allocate(d.length * 2).order(ByteOrder.LITTLE_ENDIAN);
                for (float v : d) packed.putShort((short) Math.round(Math.max(0f, Math.min(1f, (v - lo) / span)) * 65535f));
                out.put("w", dw).put("h", dh).put("data", Base64.encodeToString(packed.array(), Base64.NO_WRAP));
            }
        }
    }
}

package com.studio.m0.render;

import android.app.Activity;
import android.os.Looper;
import android.util.Base64;
import android.widget.FrameLayout;
import android.webkit.JavascriptInterface;

import java.io.ByteArrayOutputStream;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Narrow WebView bridge into the native Filament backend.
 * The editor object list lives in the page; each object is sent as its own small GLB (a few hundred KB, not
 * the whole scene), so one edit never re-sends everything. No method here waits for the GPU thread while
 * the page is drawing: loading is started and then polled with {@link #getObjectState(String)}.
 */
public final class FilamentSceneBridge {
    /** Upper bound for one object's GLB. The page shrinks textures first, so this is only reached by huge meshes. */
    private static final int MAX_OBJECT_BYTES = 100 * 1024 * 1024;
    private final Activity activity;
    private final FrameLayout host;
    private volatile FilamentRenderer renderer;
    private ByteArrayOutputStream pending;
    private String pendingId;
    private final ConcurrentHashMap<String, String> states = new ConcurrentHashMap<>();
    private volatile String lastError = "";
    private volatile int captureWidth;
    private volatile int captureHeight;
    private volatile boolean useSurfaceView = true;
    private volatile boolean initStarted;

    public FilamentSceneBridge(Activity activity, FrameLayout host) {
        this.activity = activity;
        this.host = host;
    }

    /**
     * Construct the native GPU backend only after the user selects Filament.
     * WebView bridge methods run off the UI thread, so construction is marshalled safely.
     */
    private FilamentRenderer ensureRenderer() {
        FilamentRenderer current = renderer;
        if (current != null) return current;
        final java.util.concurrent.atomic.AtomicReference<FilamentRenderer> created =
                new java.util.concurrent.atomic.AtomicReference<>();
        final java.util.concurrent.atomic.AtomicReference<RuntimeException> failure =
                new java.util.concurrent.atomic.AtomicReference<>();
        if (Looper.myLooper() == Looper.getMainLooper()) {
            renderer = new FilamentRenderer(activity, host, useSurfaceView);
            return renderer;
        }
        CountDownLatch ready = new CountDownLatch(1);
        activity.runOnUiThread(() -> {
            try {
                if (renderer == null) renderer = new FilamentRenderer(activity, host, useSurfaceView);
                created.set(renderer);
            } catch (RuntimeException | LinkageError error) {
                failure.set(new IllegalStateException("Filament GPU initialization failed: " +
                        (error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage()), error));
            } finally {
                ready.countDown();
            }
        });
        try {
            if (!ready.await(20, TimeUnit.SECONDS))
                throw new IllegalStateException("Timed out initializing Filament");
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Filament initialization was interrupted", error);
        }
        if (failure.get() != null) throw failure.get();
        current = created.get();
        if (current == null) throw new IllegalStateException("Filament could not be initialized");
        return current;
    }

    /**
     * Starts creating the native renderer on the UI thread and returns at once, so the page keeps running while
     * the GPU engine and its materials start up. Poll {@link #isReady()} and {@link #getLastError()}.
     */
    @JavascriptInterface
    public void prepare() {
        if (renderer != null || initStarted) return;
        initStarted = true;
        lastError = "";
        activity.runOnUiThread(() -> {
            try {
                if (renderer == null) renderer = new FilamentRenderer(activity, host, useSurfaceView);
            } catch (RuntimeException | LinkageError error) {
                lastError = "Filament GPU initialization failed: " +
                        (error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage());
                initStarted = false;
            }
        });
    }

    @JavascriptInterface
    public boolean isReady() { return renderer != null; }

    // ---------------------------------------------------------------- per-object upload

    /** Starts the upload of one object. The id is the editor object id (letters, digits, - and _ only). */
    @JavascriptInterface
    public synchronized boolean beginObject(String id) {
        lastError = "";
        if (id == null || !id.matches("[A-Za-z0-9_-]{1,64}")) { lastError = "Invalid object id"; return false; }
        pending = new ByteArrayOutputStream();
        pendingId = id;
        return true;
    }

    @JavascriptInterface
    public synchronized boolean objectChunk(String base64) {
        if (pending == null || base64 == null) { lastError = "Object transfer was not started"; return false; }
        try {
            byte[] chunk = Base64.decode(base64, Base64.DEFAULT);
            if ((long) pending.size() + chunk.length > MAX_OBJECT_BYTES) {
                pending = null;
                pendingId = null;
                lastError = "Object is larger than the 100 MB Filament transfer limit";
                return false;
            }
            pending.write(chunk, 0, chunk.length);
            return true;
        } catch (IllegalArgumentException error) {
            pending = null;
            pendingId = null;
            lastError = "Invalid base64 data in object chunk";
            return false;
        }
    }

    /**
     * Hands the finished upload to the render thread and returns at once. The result is read with
     * {@link #getObjectState(String)}: "loading", "ready" or "error: ...".
     */
    @JavascriptInterface
    public synchronized boolean finishObject() {
        if (pending == null || pendingId == null) { lastError = "No object upload was received"; return false; }
        final byte[] bytes = pending.toByteArray();
        final String id = pendingId;
        pending = null;
        pendingId = null;
        final FilamentRenderer target;
        try { target = ensureRenderer(); } catch (RuntimeException | LinkageError error) {
            lastError = error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage();
            return false;
        }
        states.put(id, "loading");
        target.getSurfaceView().post(() -> {
            try {
                target.loadObject(id, bytes, () -> states.put(id, "ready"),
                        message -> states.put(id, "error: " + message));
            } catch (RuntimeException error) {
                states.put(id, "error: " + error.getMessage());
            }
        });
        return true;
    }

    @JavascriptInterface
    public String getObjectState(String id) {
        String state = id == null ? null : states.get(id);
        return state == null ? "none" : state;
    }

    @JavascriptInterface
    public void removeObject(String id) {
        if (id == null) return;
        states.remove(id);
        FilamentRenderer target = renderer;
        if (target != null) target.getSurfaceView().post(() -> target.removeObject(id));
    }

    @JavascriptInterface
    public void clearObjects() {
        states.clear();
        FilamentRenderer target = renderer;
        if (target != null) target.getSurfaceView().post(target::clearObjects);
    }

    @JavascriptInterface
    public void setObjectVisible(String id, boolean visible) {
        FilamentRenderer target = renderer;
        if (id != null && target != null) target.getSurfaceView().post(() -> target.setObjectVisible(id, visible));
    }

    @JavascriptInterface
    public String getLastError() { return lastError; }

    @JavascriptInterface
    public synchronized void cancelObject() {
        pending = null;
        pendingId = null;
    }

    /** "surface" (fast, default) or "texture" (compatibility). Only used when the renderer is first created. */
    @JavascriptInterface
    public void setSurfaceKind(String kind) { if (renderer == null) useSurfaceView = !"texture".equals(kind); }

    // ---------------------------------------------------------------- live settings

    @JavascriptInterface
    public void setQuality(String level, boolean ambientOcclusion, double aoIntensity) {
        FilamentRenderer target = renderer;
        if (target != null) target.getSurfaceView().post(() -> target.setQuality(level, ambientOcclusion, aoIntensity));
    }

    /** Ambient occlusion on or off, strength (0 to 4) and radius. Light enough to call on every slider step. */
    @JavascriptInterface
    public void setAmbientOcclusion(boolean enabled, double intensity, double radius) {
        FilamentRenderer target = renderer;
        if (target != null) target.getSurfaceView().post(() -> target.setAmbientOcclusion(enabled, intensity, radius));
    }

    /** Realism look (tone mapper, bloom, MSAA, FXAA, AO quality, soft shadows, dynamic resolution). */
    @JavascriptInterface
    public void setLook(String tone, double bloom, int msaa, boolean fxaa, String aoQuality,
                        boolean softShadows, boolean dynamicResolution) {
        FilamentRenderer target = renderer;
        if (target != null) target.getSurfaceView().post(() ->
                target.setLook(tone, bloom, msaa, fxaa, aoQuality, softShadows, dynamicResolution));
    }

    /** HDRI lighting on or off; off leaves a flat ambient fallback (0 to 1). */
    @JavascriptInterface
    public void setHdriLighting(boolean on, double fallback) {
        FilamentRenderer target = renderer;
        if (target != null) target.getSurfaceView().post(() -> target.setHdriLighting(on, fallback));
    }

    @JavascriptInterface
    public void setShadows(boolean enabled) {
        FilamentRenderer target = renderer;
        if (target != null) target.getSurfaceView().post(() -> target.setShadows(enabled));
    }

    @JavascriptInterface
    public void setEnvironment(String name, double yawDegrees, boolean showBackground) {
        FilamentRenderer target = renderer;
        if (target != null) target.getSurfaceView().post(() -> target.setEnvironment(name, yawDegrees, showBackground));
    }

    @JavascriptInterface
    public void setBackground(double r, double g, double b) {
        FilamentRenderer target = renderer;
        if (target != null) target.getSurfaceView().post(() -> target.setBackground(r, g, b));
    }

    /** One line describing what the native renderer is doing, for the performance overlay. */
    @JavascriptInterface
    public String getInfo() {
        FilamentRenderer target = renderer;
        return target == null ? "Filament not started" : target.describe();
    }

    /**
     * Live node transforms: a JSON array of [name, [16 numbers]] pairs (column-major local matrices).
     * Returns at once with the number of transforms accepted; they are applied on the render thread before
     * the next frame, and the newest value for a node always wins. Nothing here waits for the GPU thread.
     */
    @JavascriptInterface
    public int setTransforms(String json) {
        final FilamentRenderer target = renderer;
        if (target == null || json == null) return 0;
        final String[] names;
        final float[][] matrices;
        try {
            org.json.JSONArray list = new org.json.JSONArray(json);
            names = new String[list.length()];
            matrices = new float[list.length()][16];
            for (int i = 0; i < names.length; i++) {
                org.json.JSONArray entry = list.getJSONArray(i);
                names[i] = entry.getString(0);
                org.json.JSONArray m = entry.getJSONArray(1);
                for (int k = 0; k < 16; k++) matrices[i][k] = (float) m.getDouble(k);
            }
        } catch (org.json.JSONException error) {
            return 0;
        }
        target.queueTransforms(names, matrices);
        return names.length;
    }

    @JavascriptInterface
    public void setCamera(double ex, double ey, double ez, double tx, double ty, double tz,
                          double ux, double uy, double uz, double fov, double aspect,
                          double near, double far) {
        FilamentRenderer target = renderer;
        if (target != null) target.getSurfaceView().post(() -> target.setCamera(ex,ey,ez,tx,ty,tz,ux,uy,uz,fov,aspect,near,far));
    }

    @JavascriptInterface
    public void setVisible(boolean visible) {
        FilamentRenderer target = renderer;
        if (visible) target = ensureRenderer();
        if (target != null) { FilamentRenderer active = target; active.getSurfaceView().post(() -> active.setVisible(visible)); }
    }

    @JavascriptInterface
    public void setLamps(String json) {
        FilamentRenderer target = renderer;
        if (target != null) target.getSurfaceView().post(() -> target.setLamps(json));
    }

    @JavascriptInterface
    public void setLighting(double dx, double dy, double dz, double r, double g, double b,
                            double power, double ambientPower, double exposure) {
        FilamentRenderer target = renderer;
        if (target != null) target.getSurfaceView().post(
                () -> target.setLighting(dx, dy, dz, r, g, b, power, ambientPower, exposure));
    }

    @JavascriptInterface
    public int getCaptureWidth() { return captureWidth; }

    @JavascriptInterface
    public int getCaptureHeight() { return captureHeight; }

    @JavascriptInterface
    public void setViewportRect(int left, int top, int width, int height) {
        FilamentRenderer target = renderer;
        if (target != null) target.getSurfaceView().post(() -> target.setViewportBounds(left, top, width, height));
    }

    /** Capture one native Filament frame and return tightly packed RGBA bytes as base64. */
    @JavascriptInterface
    public String captureFrameBase64() {
        CountDownLatch complete = new CountDownLatch(1);
        AtomicReference<byte[]> pixels = new AtomicReference<>();
        final FilamentRenderer target;
        try { target = ensureRenderer(); } catch (RuntimeException error) { return ""; }
        target.getSurfaceView().post(() -> target.captureFrame(result -> {
            captureWidth = target.getSurfaceWidth();
            captureHeight = target.getSurfaceHeight();
            pixels.set(result);
            complete.countDown();
        }));
        try {
            if (!complete.await(20, TimeUnit.SECONDS)) return "";
            byte[] result = pixels.get();
            return result == null ? "" : Base64.encodeToString(result, Base64.NO_WRAP);
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            return "";
        }
    }

    public void pause() { FilamentRenderer target = renderer; if (target != null) target.pause(); }
    public void resume() { FilamentRenderer target = renderer; if (target != null) target.resume(); }
    public void dispose() { FilamentRenderer target = renderer; renderer = null; if (target != null) target.dispose(); }
}

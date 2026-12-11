package com.studio.m0.render;

import android.app.Activity;
import android.os.Looper;
import android.util.Base64;
import android.widget.FrameLayout;
import android.webkit.JavascriptInterface;

import java.io.ByteArrayOutputStream;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/** Narrow WebView bridge for bounded GLB snapshot transfer into the native Filament backend. */
public final class FilamentSceneBridge {
    private static final int MAX_SCENE_BYTES = 16 * 1024 * 1024;
    private final Activity activity;
    private final FrameLayout host;
    private volatile FilamentRenderer renderer;
    private ByteArrayOutputStream pending;
    private volatile String lastError = "";
    private volatile int captureWidth;
    private volatile int captureHeight;
    private volatile boolean useSurfaceView = true;

    // Keep environment controls even when Filament has not been initialized yet.
    private volatile String envName = null;
    private volatile double envYaw = 0;
    private volatile boolean envBg = false;
    private volatile double lightAzOffset = 0;
    private static final double DEFAULT_LIGHT_AZ = -50;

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

    @JavascriptInterface
    public synchronized boolean beginScene() {
        lastError = "";
        pending = new ByteArrayOutputStream();
        return true;
    }

    @JavascriptInterface
    public synchronized boolean sceneChunk(String base64) {
        if (pending == null || base64 == null) { lastError = "Scene transfer was not started"; return false; }
        try {
            byte[] chunk = Base64.decode(base64, Base64.DEFAULT);
            if ((long) pending.size() + chunk.length > MAX_SCENE_BYTES) {
                pending = null;
                lastError = "Scene snapshot exceeds the 16 MB transfer limit";
                return false;
            }
            pending.write(chunk, 0, chunk.length);
            return true;
        } catch (IllegalArgumentException error) {
            pending = null;
            lastError = "Invalid base64 data in scene snapshot chunk";
            return false;
        }
    }

    @JavascriptInterface
    public synchronized boolean finishScene() {
        if (pending == null) { lastError = "No scene snapshot was received"; return false; }
        byte[] bytes = pending.toByteArray();
        pending = null;
        CountDownLatch complete = new CountDownLatch(1);
        AtomicReference<RuntimeException> failure = new AtomicReference<>();
        final FilamentRenderer target;
        try { target = ensureRenderer(); } catch (RuntimeException | LinkageError error) {
            lastError = error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage();
            return false;
        }
        target.getSurfaceView().post(() -> {
            try {
                target.loadGlb(bytes, complete::countDown, message -> {
                    failure.set(new IllegalStateException(message));
                    complete.countDown();
                });
            } catch (RuntimeException error) {
                failure.set(error);
                complete.countDown();
            }
        });
        try {
            if (!complete.await(15, TimeUnit.SECONDS)) { lastError = "Timed out loading the GLB snapshot on the Filament render thread"; return false; }
            if (failure.get() != null) { lastError = failure.get().getMessage(); return false; }
            return true;
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            lastError = "Interrupted while waiting for Filament to load the scene";
            return false;
        }
    }

    @JavascriptInterface
    public String getLastError() { return lastError; }

    /** "surface" (fast, default) or "texture" (compatibility). Only used when the renderer is first created. */
    @JavascriptInterface
    public void setSurfaceKind(String kind) { if (renderer == null) useSurfaceView = !"texture".equals(kind); }

    @JavascriptInterface
    public void setQuality(String level, boolean ambientOcclusion, double aoIntensity) {
        FilamentRenderer target = renderer;
        if (target != null) target.getSurfaceView().post(() -> target.setQuality(level, ambientOcclusion, aoIntensity));
    }

    private void applyEnvironment(FilamentRenderer target) {
        if (target == null || envName == null) return;
        double yaw = envYaw + lightAzOffset;
        yaw = ((yaw + 180) % 360 + 360) % 360 - 180;
        final double y = yaw;
        final String n = envName;
        final boolean bg = envBg;
        target.getSurfaceView().post(() -> target.setEnvironment(n, y, bg));
    }

    @JavascriptInterface
    public void setEnvironment(String name, double yawDegrees, boolean showBackground) {
        envName = name;
        envYaw = yawDegrees;
        envBg = showBackground;
        applyEnvironment(renderer);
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
     * Returns how many nodes were found, so the page can fall back to a scene refresh if none matched.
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
        final AtomicReference<Integer> applied = new AtomicReference<>(0);
        final CountDownLatch done = new CountDownLatch(1);
        target.getSurfaceView().post(() -> {
            try { applied.set(target.setNodeTransforms(names, matrices)); } finally { done.countDown(); }
        });
        try {
            if (!done.await(250, TimeUnit.MILLISECONDS)) return -1;
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            return 0;
        }
        return applied.get();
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
    public void setLighting(double dx, double dy, double dz, double r, double g, double b,
                            double power, double ambientPower, double exposure) {
        FilamentRenderer target = renderer;
        if (target == null) return;
        target.getSurfaceView().post(
                () -> target.setLighting(dx, dy, dz, r, g, b, power, ambientPower, exposure));
        if (Math.abs(dx) + Math.abs(dz) > 1e-6) {
            double az = Math.toDegrees(Math.atan2(-dx, -dz));
            if (Math.abs(az - DEFAULT_LIGHT_AZ - lightAzOffset) > 0.05) {
                lightAzOffset = az - DEFAULT_LIGHT_AZ;
                applyEnvironment(target);
            }
        }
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

    @JavascriptInterface
    public synchronized void cancelScene() {
        pending = null;
    }

    public void pause() { FilamentRenderer target = renderer; if (target != null) target.pause(); }
    public void resume() { FilamentRenderer target = renderer; if (target != null) target.resume(); }
    public void dispose() { FilamentRenderer target = renderer; renderer = null; if (target != null) target.dispose(); }
}

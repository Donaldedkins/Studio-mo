package com.studio.m0.render;

import android.util.Base64;
import android.webkit.JavascriptInterface;

import java.io.ByteArrayOutputStream;

/** Narrow WebView bridge for bounded GLB snapshot transfer into the native Filament backend. */
public final class FilamentSceneBridge {
    private static final int MAX_SCENE_BYTES = 48 * 1024 * 1024;
    private final FilamentRenderer renderer;
    private ByteArrayOutputStream pending;

    public FilamentSceneBridge(FilamentRenderer renderer) {
        this.renderer = renderer;
    }

    @JavascriptInterface
    public synchronized boolean beginScene() {
        pending = new ByteArrayOutputStream();
        return true;
    }

    @JavascriptInterface
    public synchronized boolean sceneChunk(String base64) {
        if (pending == null || base64 == null) return false;
        try {
            byte[] chunk = Base64.decode(base64, Base64.DEFAULT);
            if ((long) pending.size() + chunk.length > MAX_SCENE_BYTES) {
                pending = null;
                return false;
            }
            pending.write(chunk);
            return true;
        } catch (IllegalArgumentException error) {
            pending = null;
            return false;
        }
    }

    @JavascriptInterface
    public synchronized boolean finishScene() {
        if (pending == null) return false;
        byte[] bytes = pending.toByteArray();
        pending = null;
        try {
            renderer.loadGlb(bytes);
            return true;
        } catch (RuntimeException error) {
            return false;
        }
    }

    @JavascriptInterface
    public void setCamera(double ex, double ey, double ez, double tx, double ty, double tz,
                          double ux, double uy, double uz, double fov, double aspect,
                          double near, double far) {
        renderer.getSurfaceView().post(() -> renderer.setCamera(ex,ey,ez,tx,ty,tz,ux,uy,uz,fov,aspect,near,far));
    }

    @JavascriptInterface
    public void setVisible(boolean visible) {
        renderer.getSurfaceView().post(() -> renderer.setVisible(visible));
    }

    @JavascriptInterface
    public void setViewportRect(int left, int top, int width, int height) {
        renderer.getSurfaceView().post(() -> renderer.setViewportBounds(left, top, width, height));
    }

    @JavascriptInterface
    public synchronized void cancelScene() {
        pending = null;
    }
}

package com.studio.m0.render;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;
import android.view.Choreographer;
import android.view.Surface;
import android.view.SurfaceHolder;
import android.view.TextureView;
import android.view.View;
import android.widget.FrameLayout;

import com.google.android.filament.Camera;
import com.google.android.filament.Engine;
import com.google.android.filament.Filament;
import com.google.android.filament.Renderer;
import com.google.android.filament.Scene;
import com.google.android.filament.SwapChain;
import com.google.android.filament.Viewport;
import com.google.android.filament.Texture;
import com.google.android.filament.android.UiHelper;
import com.google.android.filament.gltfio.AssetLoader;
import com.google.android.filament.gltfio.FilamentAsset;
import com.google.android.filament.gltfio.MaterialProvider;
import com.google.android.filament.gltfio.ResourceLoader;
import com.google.android.filament.gltfio.UbershaderProvider;
import com.google.android.filament.gltfio.Gltfio;
import com.google.android.filament.EntityManager;

import java.nio.ByteBuffer;
import java.util.function.Consumer;

/**
 * Isolated native Filament surface. All Filament calls are confined to the UI/render thread.
 * The WebView remains the authoring source; this renderer displays GLB snapshots only.
 */
public final class FilamentRenderer implements Choreographer.FrameCallback {
    private final Activity activity;
    private final TextureView surfaceView;
    private final UiHelper uiHelper;
    private Engine engine;
    private Renderer renderer;
    private com.google.android.filament.View filamentView;
    private Scene scene;
    private Camera camera;
    private SwapChain swapChain;
    private MaterialProvider materialProvider;
    private AssetLoader assetLoader;
    private ResourceLoader resourceLoader;
    private FilamentAsset asset;
    private boolean running;
    private boolean disposed;
    private int surfaceWidth;
    private int surfaceHeight;

    public FilamentRenderer(Activity activity, FrameLayout host) {
        this.activity = activity;
        // Load the core Filament JNI library before the glTF JNI library.
        // UbershaderProvider native methods are implemented by gltfio-android.
        Filament.init();
        Gltfio.init();
        surfaceView = new TextureView(activity);
        surfaceView.setOpaque(true);
        surfaceView.setVisibility(View.GONE);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT);
        host.addView(surfaceView, lp);
        uiHelper = new UiHelper(UiHelper.ContextErrorPolicy.DONT_CHECK);
        uiHelper.setOpaque(true);
        uiHelper.setRenderCallback(new UiHelper.RendererCallback() {
            @Override public void onNativeWindowChanged(Surface surface) {
                if (swapChain != null) engine.destroySwapChain(swapChain);
                swapChain = engine.createSwapChain(surface, uiHelper.getSwapChainFlags());
                schedule();
            }
            @Override public void onDetachedFromSurface() {
                stopFrames();
                if (swapChain != null) {
                    engine.destroySwapChain(swapChain);
                    engine.flushAndWait();
                    swapChain = null;
                }
            }
            @Override public void onResized(int width, int height) {
                surfaceWidth = width;
                surfaceHeight = height;
                if (filamentView != null && width > 0 && height > 0) {
                    filamentView.setViewport(new Viewport(0, 0, width, height));
                    camera.setProjection(45.0, (double) width / height, 0.05, 500.0,
                            Camera.Fov.VERTICAL);
                }
            }
        });
        engine = Engine.create();
        renderer = engine.createRenderer();
        scene = engine.createScene();
        filamentView = engine.createView();
        int cameraEntity = EntityManager.get().create();
        camera = engine.createCamera(cameraEntity);
        camera.lookAt(4.0, 3.0, 6.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0);
        camera.setProjection(45.0, 1.0, 0.05, 500.0, Camera.Fov.VERTICAL);
        filamentView.setCamera(camera);
        filamentView.setScene(scene);
        materialProvider = new UbershaderProvider(engine);
        assetLoader = new AssetLoader(engine, materialProvider, EntityManager.get());
        resourceLoader = new ResourceLoader(engine);
        uiHelper.attachTo(surfaceView);
    }

    public TextureView getSurfaceView() { return surfaceView; }

    public void setViewportBounds(int left, int top, int width, int height) {
        if (disposed || width <= 0 || height <= 0) return;
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(width, height);
        lp.leftMargin = left;
        lp.topMargin = top;
        surfaceView.setLayoutParams(lp);
    }

    public void setCamera(double ex, double ey, double ez, double tx, double ty, double tz,
                          double ux, double uy, double uz, double fov, double aspect,
                          double near, double far) {
        if (disposed || camera == null) return;
        double safeNear = Math.max(0.001, near);
        double safeFar = Math.max(safeNear + 0.01, far);
        double safeAspect = Math.max(0.1, aspect);
        double safeFov = Math.max(1.0, Math.min(179.0, fov));
        camera.lookAt(ex, ey, ez, tx, ty, tz, ux, uy, uz);
        camera.setProjection(safeFov, safeAspect, safeNear, safeFar, Camera.Fov.VERTICAL);
    }

    public void setVisible(boolean visible) {
        if (disposed) return;
        surfaceView.setVisibility(visible ? View.VISIBLE : View.GONE);
        if (visible) schedule(); else stopFrames();
    }

    public void loadGlb(byte[] bytes) {
        if (disposed || bytes == null || bytes.length < 20) return;
        if (asset != null) {
            scene.removeEntities(asset.getEntities());
            assetLoader.destroyAsset(asset);
            asset = null;
        }
        ByteBuffer data = ByteBuffer.allocateDirect(bytes.length);
        data.put(bytes).flip();
        asset = assetLoader.createAsset(data);
        if (asset == null) throw new IllegalArgumentException("Filament could not parse the GLB snapshot");
        resourceLoader.loadResources(asset);
        asset.releaseSourceData();
        scene.addEntities(asset.getEntities());
        schedule();
    }

    /**
     * Renders the currently loaded Filament scene and asynchronously reads back RGBA pixels.
     * Must be invoked on the Android UI/render thread. The callback is dispatched on that thread.
     */
    public void captureFrame(Consumer<byte[]> callback) {
        if (disposed || !uiHelper.isReadyToRender() || swapChain == null ||
                surfaceWidth <= 0 || surfaceHeight <= 0) {
            callback.accept(null);
            return;
        }
        final int width = surfaceWidth;
        final int height = surfaceHeight;
        final ByteBuffer pixels = ByteBuffer.allocateDirect(width * height * 4);
        if (!renderer.beginFrame(swapChain, System.nanoTime())) {
            callback.accept(null);
            return;
        }
        try {
            filamentView.setViewport(new Viewport(0, 0, width, height));
            renderer.render(filamentView);
            Texture.PixelBufferDescriptor descriptor = new Texture.PixelBufferDescriptor(
                    pixels, Texture.Format.RGBA, Texture.Type.UBYTE, 1, 0, 0, 0,
                    new Handler(Looper.getMainLooper()), () -> {
                        byte[] result = new byte[pixels.capacity()];
                        pixels.rewind();
                        pixels.get(result);
                        callback.accept(result);
                    });
            renderer.readPixels(0, 0, width, height, descriptor);
        } finally {
            renderer.endFrame();
        }
    }

    private void schedule() {
        if (!running && !disposed && surfaceView.getVisibility() == View.VISIBLE) {
            running = true;
            Choreographer.getInstance().postFrameCallback(this);
        }
    }

    private void stopFrames() {
        if (running) Choreographer.getInstance().removeFrameCallback(this);
        running = false;
    }

    @Override public void doFrame(long frameTimeNanos) {
        running = false;
        if (disposed || surfaceView.getVisibility() != View.VISIBLE ||
                swapChain == null || !uiHelper.isReadyToRender()) return;
        if (renderer.beginFrame(swapChain, frameTimeNanos)) {
            renderer.render(filamentView);
            renderer.endFrame();
        }
        schedule();
    }

    public void pause() { stopFrames(); }

    public void resume() { schedule(); }

    public void dispose() {
        if (disposed) return;
        disposed = true;
        stopFrames();
        uiHelper.detach();
        if (asset != null) assetLoader.destroyAsset(asset);
        if (resourceLoader != null) resourceLoader.destroy();
        if (assetLoader != null) assetLoader.destroy();
        if (materialProvider != null) { materialProvider.destroyMaterials(); materialProvider.destroy(); }
        if (engine != null) {
            engine.destroyView(filamentView);
            engine.destroyRenderer(renderer);
            engine.destroyScene(scene);
            engine.destroyCameraComponent(camera.getEntity());
            EntityManager.get().destroy(camera.getEntity());
            engine.destroy();
        }
    }
}

package com.studio.m0.render;

import android.app.Activity;
import android.content.res.AssetManager;
import android.os.Handler;
import android.os.Looper;
import android.view.Choreographer;
import android.view.Surface;
import android.view.SurfaceView;
import android.view.TextureView;
import android.view.View;
import android.widget.FrameLayout;

import com.google.android.filament.Camera;
import com.google.android.filament.Engine;
import com.google.android.filament.EntityManager;
import com.google.android.filament.Filament;
import com.google.android.filament.IndirectLight;
import com.google.android.filament.LightManager;
import com.google.android.filament.Renderer;
import com.google.android.filament.Scene;
import com.google.android.filament.Skybox;
import com.google.android.filament.SwapChain;
import com.google.android.filament.Texture;
import com.google.android.filament.TransformManager;
import com.google.android.filament.Viewport;
import com.google.android.filament.android.UiHelper;
import com.google.android.filament.gltfio.AssetLoader;
import com.google.android.filament.gltfio.FilamentAsset;
import com.google.android.filament.gltfio.Gltfio;
import com.google.android.filament.gltfio.MaterialProvider;
import com.google.android.filament.gltfio.ResourceLoader;
import com.google.android.filament.gltfio.UbershaderProvider;

import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.HashMap;
import java.util.Map;
import java.util.function.Consumer;

/**
 * Isolated native Filament surface. All Filament calls are confined to the UI/render thread.
 * The WebView remains the authoring source; this renderer displays GLB snapshots and then follows
 * the editor live: node transforms stream in every frame, light, camera and HDRI follow the editor.
 */
public final class FilamentRenderer implements Choreographer.FrameCallback {
    private final Activity activity;
    private final View surfaceView;
    private final boolean usesSurfaceView;
    private final UiHelper uiHelper;
    private final Handler main = new Handler(Looper.getMainLooper());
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
    private FilamentAsset loading;
    private Runnable loadDone;
    private Consumer<String> loadFailed;
    private final Map<String, Integer> entityByName = new HashMap<>();
    private int sunEntity;
    private IndirectLight ambient;
    private Texture iblTexture;
    private Skybox skybox;
    private Texture skyTexture;
    private boolean running;
    private boolean disposed;
    private int surfaceWidth;
    private int surfaceHeight;
    private double fov = 45, near = 0.05, far = 500;
    private int lastLeft = Integer.MIN_VALUE, lastTop, lastW, lastH;
    private float iblIntensity = 1f;
    private float iblYaw;
    private String envName = "";
    private boolean showSky;
    private int envRequest;
    private String quality = "";
    private String envStatus = "flat ambient";
    private long fpsStart;
    private int fpsFrames;
    private volatile int fps;

    public FilamentRenderer(Activity activity, FrameLayout host, boolean useSurfaceView) {
        this.activity = activity;
        this.usesSurfaceView = useSurfaceView;
        // Load the core Filament JNI library before the glTF JNI library.
        // UbershaderProvider native methods are implemented by gltfio-android.
        Filament.init();
        Gltfio.init();
        uiHelper = new UiHelper(UiHelper.ContextErrorPolicy.DONT_CHECK);
        uiHelper.setOpaque(true);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT);
        // SurfaceView is what Filament's own glTF viewer uses: the frame goes straight to the
        // compositor with no extra GPU copy. TextureView stays available as a compatibility mode.
        if (useSurfaceView) {
            SurfaceView sv = new SurfaceView(activity);
            sv.setVisibility(View.GONE);
            surfaceView = sv;
            // Index 0 keeps the 3D surface behind the transparent WebView, so menus stay usable.
            host.addView(sv, 0, lp);
        } else {
            TextureView tv = new TextureView(activity);
            tv.setOpaque(true);
            tv.setVisibility(View.GONE);
            surfaceView = tv;
            host.addView(tv, 0, lp);
        }
        uiHelper.setRenderCallback(new UiHelper.RendererCallback() {
            @Override public void onNativeWindowChanged(Surface surface) {
                if (swapChain != null) engine.destroySwapChain(swapChain);
                // 0x2 is CONFIG_READABLE, required before readPixels can be used for export.
                swapChain = engine.createSwapChain(surface, uiHelper.getSwapChainFlags() | 0x2L);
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
                    camera.setProjection(fov, (double) width / height, near, far, Camera.Fov.VERTICAL);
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
        sunEntity = EntityManager.get().create();
        new LightManager.Builder(LightManager.Type.DIRECTIONAL)
                .color(1.0f, 0.96f, 0.85f)
                .intensity(2.0f)
                .direction(0.5f, -0.7f, -0.5f)
                .castShadows(true)
                .build(engine, sunEntity);
        scene.addEntity(sunEntity);
        Renderer.ClearOptions clear = renderer.getClearOptions();
        clear.clear = true;
        clear.clearColor = new float[]{0.023f, 0.026f, 0.033f, 1.0f};
        renderer.setClearOptions(clear);
        setQuality("balanced", false, 1.0);
        setLighting(0.5, -0.7, -0.5, 1.0, 0.96, 0.85, 2.0, 1.0, 1.0);
        if (surfaceView instanceof SurfaceView) uiHelper.attachTo((SurfaceView) surfaceView);
        else uiHelper.attachTo((TextureView) surfaceView);
    }

    public View getSurfaceView() { return surfaceView; }

    public String describe() {
        return (usesSurfaceView ? "SurfaceView" : "TextureView") + " · " + quality + " · " + envStatus + " · " + fps + " fps";
    }

    public void setViewportBounds(int left, int top, int width, int height) {
        if (disposed || width <= 0 || height <= 0) return;
        // Re-laying out an unchanged surface makes it flicker, so skip no-op updates.
        if (left == lastLeft && top == lastTop && width == lastW && height == lastH) return;
        lastLeft = left; lastTop = top; lastW = width; lastH = height;
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(width, height);
        lp.leftMargin = left;
        lp.topMargin = top;
        surfaceView.setLayoutParams(lp);
    }

    public void setCamera(double ex, double ey, double ez, double tx, double ty, double tz,
                          double ux, double uy, double uz, double fovDeg, double aspect,
                          double nearPlane, double farPlane) {
        if (disposed || camera == null) return;
        near = Math.max(0.001, nearPlane);
        far = Math.max(near + 0.01, farPlane);
        double safeAspect = Math.max(0.1, aspect);
        fov = Math.max(1.0, Math.min(179.0, fovDeg));
        camera.lookAt(ex, ey, ez, tx, ty, tz, ux, uy, uz);
        camera.setProjection(fov, safeAspect, near, far, Camera.Fov.VERTICAL);
    }

    /** Quality tiers mirror the editor's viewport quality setting. */
    public void setQuality(String level, boolean ao, double aoIntensity) {
        if (disposed || filamentView == null) return;
        quality = level;
        boolean high = "high".equals(level), battery = "low".equals(level) || "battery".equals(level);
        com.google.android.filament.View.MultiSampleAntiAliasingOptions msaa =
                new com.google.android.filament.View.MultiSampleAntiAliasingOptions();
        msaa.enabled = !battery;
        msaa.sampleCount = high ? 4 : 2;
        filamentView.setMultiSampleAntiAliasingOptions(msaa);
        filamentView.setAntiAliasing(battery ? com.google.android.filament.View.AntiAliasing.FXAA
                : com.google.android.filament.View.AntiAliasing.NONE);
        com.google.android.filament.View.RenderQuality rq = new com.google.android.filament.View.RenderQuality();
        rq.hdrColorBuffer = high ? com.google.android.filament.View.QualityLevel.HIGH
                : com.google.android.filament.View.QualityLevel.MEDIUM;
        filamentView.setRenderQuality(rq);
        com.google.android.filament.View.AmbientOcclusionOptions occ =
                new com.google.android.filament.View.AmbientOcclusionOptions();
        occ.enabled = ao;
        occ.intensity = (float) Math.max(0.0, aoIntensity);
        filamentView.setAmbientOcclusionOptions(occ);
        LightManager lights = engine.getLightManager();
        int sun = lights.getInstance(sunEntity);
        LightManager.ShadowOptions shadows = new LightManager.ShadowOptions();
        shadows.mapSize = high ? 2048 : battery ? 512 : 1024;
        shadows.shadowCascades = 1;
        shadows.shadowFar = 60f;
        lights.setShadowOptions(sun, shadows);
    }

    public void setBackground(double r, double g, double b) {
        if (disposed || renderer == null) return;
        Renderer.ClearOptions clear = renderer.getClearOptions();
        clear.clear = true;
        clear.clearColor = new float[]{(float) r, (float) g, (float) b, 1.0f};
        renderer.setClearOptions(clear);
    }

    /**
     * Anora's light values are the same small numbers the WebGL renderer uses, not real-world lux,
     * so the camera exposure is set relative to 1.0 instead of Filament's bright-sunlight default.
     */
    public void setLighting(double dx, double dy, double dz, double r, double g, double b,
                            double power, double ambientPower, double exposure) {
        if (disposed || camera == null) return;
        // aperture 1, shutter 1.2 s, ISO 100 gives an exposure multiplier of exactly 1.
        camera.setExposure(1.0f, 1.2f, (float) (100.0 * Math.max(0.1, exposure)));
        LightManager lights = engine.getLightManager();
        int sun = lights.getInstance(sunEntity);
        lights.setDirection(sun, (float) dx, (float) dy, (float) dz);
        lights.setColor(sun, (float) r, (float) g, (float) b);
        lights.setIntensity(sun, (float) power);
        iblIntensity = (float) Math.max(0.0, ambientPower);
        if (ambient == null) installFlatAmbient();
        else ambient.setIntensity(iblIntensity);
    }

    private void installFlatAmbient() {
        IndirectLight flat = new IndirectLight.Builder()
                .irradiance(1, new float[]{0.65f, 0.68f, 0.72f})
                .intensity(iblIntensity)
                .build(engine);
        replaceAmbient(flat, null);
        envStatus = "flat ambient";
    }

    private void replaceAmbient(IndirectLight next, Texture nextTexture) {
        IndirectLight previous = ambient;
        Texture previousTexture = iblTexture;
        ambient = next;
        iblTexture = nextTexture;
        scene.setIndirectLight(next);
        if (previous != null) engine.destroyIndirectLight(previous);
        if (previousTexture != null) engine.destroyTexture(previousTexture);
    }

    /**
     * Loads one of the bundled HDRIs (www/hdri/NAME.hdr) as real image-based lighting, the same
     * picture the three.js viewport uses. The heavy filtering runs on a worker thread.
     */
    public void setEnvironment(String name, double yawDegrees, boolean showBackground) {
        if (disposed) return;
        iblYaw = (float) Math.toRadians(yawDegrees);
        showSky = showBackground;
        if (name == null || name.isEmpty() || name.contains("/") || name.contains("..")) return;
        if (name.equals(envName)) { applyEnvironmentRotation(); updateSky(); return; }
        envName = name;
        final int request = ++envRequest;
        final AssetManager assets = activity.getAssets();
        envStatus = "loading " + name;
        new Thread(() -> {
            IblBuilder.Ibl ibl = null;
            IblBuilder.Image source = null;
            String failure = null;
            try (InputStream in = assets.open("www/hdri/" + name + ".hdr")) {
                source = IblBuilder.decodeHdr(in);
                ibl = IblBuilder.build(source, 128, 48);
            } catch (Throwable error) {
                failure = String.valueOf(error.getMessage());
            }
            final IblBuilder.Ibl built = ibl;
            final IblBuilder.Image src = source;
            final String err = failure;
            main.post(() -> {
                if (disposed || request != envRequest) return;
                if (built == null) { envStatus = "HDRI failed: " + err; return; }
                try {
                    installIbl(built, src);
                    envStatus = "IBL " + name;
                } catch (Throwable error) {
                    envStatus = "IBL failed: " + error.getMessage();
                }
            });
        }, "anora-ibl").start();
    }

    private IblBuilder.Image skySource;

    private void installIbl(IblBuilder.Ibl ibl, IblBuilder.Image source) {
        int levels = ibl.levels.length;
        Texture texture = new Texture.Builder()
                .width(ibl.size).height(ibl.size).levels(levels)
                .format(Texture.InternalFormat.R11F_G11F_B10F)
                .sampler(Texture.Sampler.SAMPLER_CUBEMAP)
                .build(engine);
        for (int level = 0; level < levels; level++) {
            float[] data = ibl.levels[level];
            ByteBuffer buffer = ByteBuffer.allocateDirect(data.length * 4).order(ByteOrder.nativeOrder());
            buffer.asFloatBuffer().put(data);
            int faceBytes = data.length / 6 * 4;
            int[] offsets = {0, faceBytes, faceBytes * 2, faceBytes * 3, faceBytes * 4, faceBytes * 5};
            texture.setImage(engine, level, new Texture.PixelBufferDescriptor(
                    buffer, Texture.Format.RGB, Texture.Type.FLOAT), offsets);
        }
        IndirectLight light = new IndirectLight.Builder()
                .reflections(texture)
                .irradiance(3, ibl.sh)
                .intensity(iblIntensity)
                .build(engine);
        replaceAmbient(light, texture);
        skySource = source;
        applyEnvironmentRotation();
        updateSky();
    }

    private void applyEnvironmentRotation() {
        if (ambient == null) return;
        float c = (float) Math.cos(iblYaw), s = (float) Math.sin(iblYaw);
        // three.js rotates the environment about +Y.
        ambient.setRotation(new float[]{c, 0, -s, 0, 1, 0, s, 0, c});
    }

    private void updateSky() {
        if (disposed) return;
        if (!showSky || skySource == null) {
            if (skybox != null) { scene.setSkybox(null); engine.destroySkybox(skybox); skybox = null; }
            if (skyTexture != null) { engine.destroyTexture(skyTexture); skyTexture = null; }
            return;
        }
        if (skybox != null) return;
        int size = 256;
        float[] faces = IblBuilder.buildSkyFaces(skySource, size);
        skyTexture = new Texture.Builder().width(size).height(size).levels(1)
                .format(Texture.InternalFormat.R11F_G11F_B10F)
                .sampler(Texture.Sampler.SAMPLER_CUBEMAP).build(engine);
        ByteBuffer buffer = ByteBuffer.allocateDirect(faces.length * 4).order(ByteOrder.nativeOrder());
        buffer.asFloatBuffer().put(faces);
        int faceBytes = faces.length / 6 * 4;
        skyTexture.setImage(engine, 0, new Texture.PixelBufferDescriptor(
                buffer, Texture.Format.RGB, Texture.Type.FLOAT),
                new int[]{0, faceBytes, faceBytes * 2, faceBytes * 3, faceBytes * 4, faceBytes * 5});
        skybox = new Skybox.Builder().environment(skyTexture).intensity(1f).build(engine);
        scene.setSkybox(skybox);
    }

    public int getSurfaceWidth() { return surfaceWidth; }

    public int getSurfaceHeight() { return surfaceHeight; }

    public void setVisible(boolean visible) {
        if (disposed) return;
        surfaceView.setVisibility(visible ? View.VISIBLE : View.GONE);
        if (visible) schedule(); else stopFrames();
    }

    /**
     * Parses a GLB and loads its buffers and textures in small slices between frames, so swapping
     * the scene never freezes the viewport. The previous asset stays on screen until the new one is ready.
     */
    public void loadGlb(byte[] bytes, Runnable done, Consumer<String> failed) {
        if (disposed || bytes == null || bytes.length < 20) { failed.accept("Empty scene snapshot"); return; }
        if (loading != null) { assetLoader.destroyAsset(loading); loading = null; }
        ByteBuffer data = ByteBuffer.allocateDirect(bytes.length);
        data.put(bytes).flip();
        FilamentAsset created = assetLoader.createAsset(data);
        if (created == null) { failed.accept("Filament could not parse the GLB snapshot"); return; }
        loading = created;
        loadDone = done;
        loadFailed = failed;
        resourceLoader.asyncBeginLoad(created);
        main.post(loadPump);
    }

    private final Runnable loadPump = new Runnable() {
        @Override public void run() {
            if (disposed || loading == null) return;
            try {
                resourceLoader.asyncUpdateLoad();
                if (resourceLoader.asyncGetLoadProgress() < 1.0f) { main.postDelayed(this, 4); return; }
                FilamentAsset ready = loading;
                loading = null;
                ready.releaseSourceData();
                if (asset != null) {
                    scene.removeEntities(asset.getEntities());
                    assetLoader.destroyAsset(asset);
                }
                asset = ready;
                entityByName.clear();
                scene.addEntities(asset.getEntities());
                Runnable done = loadDone;
                loadDone = null;
                if (done != null) done.run();
                schedule();
            } catch (RuntimeException error) {
                Consumer<String> failed = loadFailed;
                loadFailed = null;
                if (failed != null) failed.accept(String.valueOf(error.getMessage()));
            }
        }
    };

    /** Applies local node transforms (column-major 4x4) by glTF node name. Returns how many were applied. */
    public int setNodeTransforms(String[] names, float[][] matrices) {
        if (disposed || asset == null) return 0;
        TransformManager tm = engine.getTransformManager();
        int applied = 0;
        for (int i = 0; i < names.length; i++) {
            Integer cached = entityByName.get(names[i]);
            if (cached == null) {
                int entity = asset.getFirstEntityByName(names[i]);
                cached = entity;
                entityByName.put(names[i], cached);
            }
            if (cached == 0) continue;
            int instance = tm.getInstance(cached);
            if (instance == 0) continue;
            tm.setTransform(instance, matrices[i]);
            applied++;
        }
        return applied;
    }

    /**
     * Renders the currently loaded Filament scene and asynchronously reads back RGBA pixels.
     * Must be invoked on the Android UI/render thread. The callback is dispatched on that thread.
     */
    public void captureFrame(Consumer<byte[]> callback) {
        captureFrame(callback, 60);
    }

    private void captureFrame(Consumer<byte[]> callback, int attempts) {
        if (disposed || !uiHelper.isReadyToRender() || swapChain == null ||
                surfaceWidth <= 0 || surfaceHeight <= 0) {
            callback.accept(null);
            return;
        }
        final int width = surfaceWidth;
        final int height = surfaceHeight;
        final ByteBuffer pixels = ByteBuffer.allocateDirect(width * height * 4);
        if (!renderer.beginFrame(swapChain, System.nanoTime())) {
            // Frame pacing: the GPU is still busy. Try again shortly instead of failing the export.
            if (attempts > 0) surfaceView.postDelayed(() -> captureFrame(callback, attempts - 1), 16);
            else callback.accept(null);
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
        // Push the readback through the GPU so its callback is delivered.
        engine.flushAndWait();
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
        fpsFrames++;
        long now = System.nanoTime();
        if (fpsStart == 0) fpsStart = now;
        if (now - fpsStart >= 1_000_000_000L) {
            fps = Math.round(fpsFrames * 1e9f / (now - fpsStart));
            fpsFrames = 0;
            fpsStart = now;
        }
        schedule();
    }

    public void pause() { stopFrames(); }

    public void resume() { schedule(); }

    public void dispose() {
        if (disposed) return;
        disposed = true;
        stopFrames();
        main.removeCallbacksAndMessages(null);
        uiHelper.detach();
        if (loading != null) assetLoader.destroyAsset(loading);
        if (asset != null) assetLoader.destroyAsset(asset);
        if (resourceLoader != null) resourceLoader.destroy();
        if (assetLoader != null) assetLoader.destroy();
        if (materialProvider != null) { materialProvider.destroyMaterials(); materialProvider.destroy(); }
        if (engine != null) {
            if (skybox != null) engine.destroySkybox(skybox);
            if (skyTexture != null) engine.destroyTexture(skyTexture);
            if (ambient != null) engine.destroyIndirectLight(ambient);
            if (iblTexture != null) engine.destroyTexture(iblTexture);
            engine.destroyEntity(sunEntity);
            EntityManager.get().destroy(sunEntity);
            engine.destroyView(filamentView);
            engine.destroyRenderer(renderer);
            engine.destroyScene(scene);
            engine.destroyCameraComponent(camera.getEntity());
            EntityManager.get().destroy(camera.getEntity());
            engine.destroy();
        }
    }
}

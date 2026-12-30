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
import org.json.JSONArray;
import org.json.JSONObject;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Consumer;

/**
 * Isolated native Filament surface. All Filament calls are confined to the UI/render thread.
 * The WebView remains the authoring source. Every editor object is its own small glTF asset, so a
 * change to one object only reloads that object; node transforms stream in every frame, and the
 * light, camera, HDRI, ambient occlusion and quality follow the editor live.
 */
public final class FilamentRenderer implements Choreographer.FrameCallback {
    /** glTF node name prefix the page gives every object (modules/filament-live.js liveName). */
    private static final String NODE_PREFIX = "anora_";
    private static final int SKY_SIZE = 256;

    /** One editor object that is currently loaded in the Filament scene. */
    private static final class Obj {
        final FilamentAsset asset;
        final Map<String, Integer> entityByName = new HashMap<>();
        boolean inScene;
        Obj(FilamentAsset asset) { this.asset = asset; }
    }

    /** One queued GLB upload. Uploads are loaded one at a time, in small slices between frames. */
    private static final class Job {
        final String id;
        final byte[] bytes;
        final Runnable done;
        final Consumer<String> failed;
        Job(String id, byte[] bytes, Runnable done, Consumer<String> failed) {
            this.id = id; this.bytes = bytes; this.done = done; this.failed = failed;
        }
    }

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

    // Per-object assets and the upload queue.
    private final Map<String, Obj> objects = new HashMap<>();
    private final Set<String> hidden = new HashSet<>();
    private final Set<String> cancelled = new HashSet<>();
    private final ArrayDeque<Job> queue = new ArrayDeque<>();
    private Job current;
    private FilamentAsset loading;

    // Latest transform of every node, written from the WebView thread and applied right before each frame.
    private final Map<String, float[]> latestTransforms = new ConcurrentHashMap<>();
    private final Set<String> dirtyTransforms = ConcurrentHashMap.newKeySet();

    // Sun light. It is rebuilt (not edited) when shadow settings change, because the light builder is
    // the only place Filament 1.56 accepts shadow options.
    private int sunEntity;
    private float[] sunDir = {0.5f, -0.7f, -0.5f};
    private float[] sunColor = {1.0f, 0.96f, 0.85f};
    private float sunPower = 2.0f;
    private int shadowMapSize = 1024;
    private boolean shadowsOn = true;
    private boolean contactShadows;

    private IndirectLight ambient;
    private Texture iblTexture;
    private Skybox skybox;
    private Texture skyTexture;
    private IblBuilder.Image skySource;
    private IblBuilder.Image skyBuiltSource;
    private float skyBuiltYaw;
    private float skyBoxIntensity = -1f;
    private final Object skyLock = new Object();
    private IblBuilder.Image pendingSkySource;
    private float pendingSkyYaw;
    private boolean skyWorkerRunning;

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
    private boolean aoEnabled;
    private float aoIntensity = 1f;
    private float aoRadius = 0.3f;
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
        buildSun();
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
        return (usesSurfaceView ? "SurfaceView" : "TextureView") + " · " + quality + " · " + envStatus
                + " · " + objects.size() + " obj" + (queue.size() + (current != null ? 1 : 0) > 0 ? " (loading)" : "")
                + " · " + fps + " fps";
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

    // ---------------------------------------------------------------- quality, shadows, ambient occlusion

    /** Quality tiers mirror the editor's viewport quality setting. */
    public void setQuality(String level, boolean ao, double aoStrength) {
        if (disposed || filamentView == null) return;
        quality = level;
        boolean high = "high".equals(level), battery = "low".equals(level) || "battery".equals(level);
        applyAa();
        // MEDIUM and LOW use an R11G11B10 colour buffer with only 6 to 7 bits per channel for normal
        // brightness. Smooth shading then shows as hard contour bands. HIGH is a 16-bit float buffer.
        com.google.android.filament.View.RenderQuality rq = new com.google.android.filament.View.RenderQuality();
        rq.hdrColorBuffer = battery ? com.google.android.filament.View.QualityLevel.MEDIUM
                : com.google.android.filament.View.QualityLevel.HIGH;
        filamentView.setRenderQuality(rq);
        int wanted = high ? 2048 : battery ? 512 : 1024;
        if (wanted != shadowMapSize) { shadowMapSize = wanted; buildSun(); }
        setAmbientOcclusion(ao, aoStrength, aoRadius);
    }

    // ---------------------------------------------------------------- look presets (realism)

    private boolean lookSet;
    private int lookMsaa = 4;
    private boolean lookFxaa;
    private com.google.android.filament.View.QualityLevel aoQualityLevel = com.google.android.filament.View.QualityLevel.MEDIUM;
    private com.google.android.filament.ColorGrading grading;
    private boolean hdriOn = true;
    private float fallbackAmbient = 0.08f;

    /** Anti-aliasing: the manual look wins when one was sent, otherwise the viewport quality tier decides. */
    private void applyAa() {
        boolean battery = "low".equals(quality) || "battery".equals(quality);
        int samples = lookSet ? lookMsaa : (battery ? 0 : 4);
        boolean fxaa = lookSet ? lookFxaa : battery;
        com.google.android.filament.View.MultiSampleAntiAliasingOptions msaa =
                new com.google.android.filament.View.MultiSampleAntiAliasingOptions();
        msaa.enabled = samples > 1;
        msaa.sampleCount = Math.max(2, samples);
        filamentView.setMultiSampleAntiAliasingOptions(msaa);
        filamentView.setAntiAliasing(fxaa ? com.google.android.filament.View.AntiAliasing.FXAA
                : com.google.android.filament.View.AntiAliasing.NONE);
    }

    /**
     * Realism look: tone mapper ("aces", "filmic", "neutral" or "linear"), bloom strength (0 = off),
     * MSAA samples (0, 2 or 4), FXAA, ambient occlusion quality ("low" to "ultra"), soft shadows and
     * dynamic resolution. Every value is manual; the page's presets only fill them in.
     */
    public void setLook(String tone, double bloom, int msaaSamples, boolean fxaa, String aoQuality,
                        boolean softShadows, boolean dynamicResolution) {
        if (disposed || filamentView == null) return;
        lookSet = true;
        lookMsaa = msaaSamples >= 4 ? 4 : msaaSamples >= 2 ? 2 : 0;
        lookFxaa = fxaa;
        applyAa();

        com.google.android.filament.ColorGrading.Builder cg = new com.google.android.filament.ColorGrading.Builder();
        if ("linear".equals(tone)) cg.toneMapper(new com.google.android.filament.ToneMapper.Linear());
        else if ("filmic".equals(tone)) cg.toneMapper(new com.google.android.filament.ToneMapper.Filmic());
        else if ("neutral".equals(tone)) cg.toneMapper(new com.google.android.filament.ToneMapper.Generic());
        else cg.toneMapper(new com.google.android.filament.ToneMapper.ACESLegacy());
        com.google.android.filament.ColorGrading next = cg.build(engine);
        filamentView.setColorGrading(next);
        if (grading != null) engine.destroyColorGrading(grading);
        grading = next;

        com.google.android.filament.View.BloomOptions bloomOptions = new com.google.android.filament.View.BloomOptions();
        bloomOptions.enabled = bloom > 0.001;
        bloomOptions.strength = (float) Math.max(0.0, Math.min(1.0, bloom));
        filamentView.setBloomOptions(bloomOptions);

        com.google.android.filament.View.QualityLevel level = com.google.android.filament.View.QualityLevel.MEDIUM;
        if ("low".equals(aoQuality)) level = com.google.android.filament.View.QualityLevel.LOW;
        else if ("high".equals(aoQuality)) level = com.google.android.filament.View.QualityLevel.HIGH;
        else if ("ultra".equals(aoQuality)) level = com.google.android.filament.View.QualityLevel.ULTRA;
        aoQualityLevel = level;
        setAmbientOcclusion(aoEnabled, aoIntensity, aoRadius);

        // Ultra (the Max preset) also gets screen-space reflections of nearby objects.
        com.google.android.filament.View.ScreenSpaceReflectionsOptions ssr =
                new com.google.android.filament.View.ScreenSpaceReflectionsOptions();
        ssr.enabled = level == com.google.android.filament.View.QualityLevel.ULTRA;
        filamentView.setScreenSpaceReflectionsOptions(ssr);
        boolean contact = level == com.google.android.filament.View.QualityLevel.HIGH
                || level == com.google.android.filament.View.QualityLevel.ULTRA;
        if (contact != contactShadows) { contactShadows = contact; buildSun(); }

        filamentView.setShadowType(softShadows ? com.google.android.filament.View.ShadowType.DPCF
                : com.google.android.filament.View.ShadowType.PCF);

        com.google.android.filament.View.DynamicResolutionOptions dyn = new com.google.android.filament.View.DynamicResolutionOptions();
        dyn.enabled = dynamicResolution;
        dyn.minScale = 0.6f;
        dyn.homogeneousScaling = true;
        filamentView.setDynamicResolutionOptions(dyn);
    }

    /** HDRI lighting on or off. Off keeps a small flat fallback so the scene never goes fully black. */
    public void setHdriLighting(boolean on, double fallback) {
        if (disposed) return;
        hdriOn = on;
        fallbackAmbient = (float) Math.max(0.0, Math.min(1.0, fallback));
        if (ambient != null) ambient.setIntensity(effectiveIbl());
    }

    private float effectiveIbl() { return hdriOn ? iblIntensity : fallbackAmbient; }

    /** Ambient occlusion on or off, strength (0 to 4) and radius in scene units. Cheap enough to call while dragging a slider. */
    public void setAmbientOcclusion(boolean enabled, double strength, double radius) {
        if (disposed || filamentView == null) return;
        aoEnabled = enabled;
        aoIntensity = (float) Math.max(0.0, Math.min(4.0, strength));
        aoRadius = (float) Math.max(0.05, Math.min(2.0, radius));
        com.google.android.filament.View.AmbientOcclusionOptions occ =
                new com.google.android.filament.View.AmbientOcclusionOptions();
        occ.enabled = aoEnabled;
        occ.intensity = aoIntensity;
        occ.radius = aoRadius;
        occ.quality = aoQualityLevel;
        // Half-resolution AO leaves grain and dark speckles around silhouettes; High and Ultra use full resolution.
        boolean fine = aoQualityLevel == com.google.android.filament.View.QualityLevel.HIGH
                || aoQualityLevel == com.google.android.filament.View.QualityLevel.ULTRA;
        occ.resolution = fine ? 1.0f : 0.5f;
        occ.upsampling = fine ? com.google.android.filament.View.QualityLevel.HIGH : com.google.android.filament.View.QualityLevel.LOW;
        occ.lowPassFilter = fine ? com.google.android.filament.View.QualityLevel.HIGH : com.google.android.filament.View.QualityLevel.MEDIUM;
        filamentView.setAmbientOcclusionOptions(occ);
    }

    /** Shadows follow the editor's Shadows preference. */
    public void setShadows(boolean enabled) {
        if (disposed || enabled == shadowsOn) return;
        shadowsOn = enabled;
        buildSun();
    }

    private void buildSun() {
        LightManager lights = engine.getLightManager();
        if (lights.hasComponent(sunEntity)) lights.destroy(sunEntity);
        LightManager.ShadowOptions shadows = new LightManager.ShadowOptions();
        shadows.mapSize = shadowMapSize;
        shadows.shadowCascades = 1;
        // The editor scene is small, so a short shadow range keeps every texel of the map on screen.
        shadows.shadowFar = 40f;
        // A larger bias than the default stops curved surfaces shadowing themselves (speckled edges).
        shadows.constantBias = 0.002f;
        shadows.normalBias = 2.0f;
        shadows.screenSpaceContactShadows = contactShadows;
        new LightManager.Builder(LightManager.Type.DIRECTIONAL)
                .shadowOptions(shadows)
                .color(sunColor[0], sunColor[1], sunColor[2])
                .intensity(sunPower)
                .direction(sunDir[0], sunDir[1], sunDir[2])
                .castShadows(shadowsOn)
                .build(engine, sunEntity);
    }


    // ---- Scene lamps (point, spot, sun objects from the editor) -----------------------------------
    private final ArrayList<Integer> lampEntities = new ArrayList<>();
    private static final int MAX_LAMPS = 8, MAX_LAMP_SHADOWS = 2;

    private void clearLamps() {
        LightManager lights = engine.getLightManager();
        for (int entity : lampEntities) {
            scene.removeEntity(entity);
            if (lights.hasComponent(entity)) lights.destroy(entity);
            EntityManager.get().destroy(entity);
        }
        lampEntities.clear();
    }

    /**
     * Replaces the editor's lamps. JSON: [{t:"point|spot|sun", p:[x,y,z], d:[x,y,z], c:[r,g,b], i:intensity,
     * r:range, a:coneDegrees}]. Intensities are the same numbers the WebGL viewport uses (candela for point and
     * spot, lux for sun) and the camera exposure is calibrated to 1, so the two engines match.
     */
    public void setLamps(String json) {
        if (disposed || engine == null || scene == null) return;
        clearLamps();
        if (json == null || json.length() < 3) return;
        try {
            JSONArray list = new JSONArray(json);
            LightManager.ShadowOptions shadows = new LightManager.ShadowOptions();
            shadows.mapSize = Math.min(shadowMapSize, 1024);
            shadows.shadowCascades = 1;
            shadows.shadowFar = 40f;
            int casters = 0;
            for (int n = 0; n < list.length() && n < MAX_LAMPS; n++) {
                JSONObject o = list.getJSONObject(n);
                String type = o.optString("t", "point");
                JSONArray p = o.getJSONArray("p"), d = o.getJSONArray("d"), c = o.getJSONArray("c");
                float range = (float) o.optDouble("r", 0);
                if (range <= 0) range = 500f;                                  // Three's "0 = unlimited"
                boolean sun = type.equals("sun"), spot = type.equals("spot");
                boolean shadow = shadowsOn && !type.equals("point") && casters < MAX_LAMP_SHADOWS;
                if (shadow) casters++;
                int entity = EntityManager.get().create();
                LightManager.Builder b = new LightManager.Builder(
                        sun ? LightManager.Type.DIRECTIONAL : spot ? LightManager.Type.SPOT : LightManager.Type.POINT)
                        .color((float) c.getDouble(0), (float) c.getDouble(1), (float) c.getDouble(2))
                        .position((float) p.getDouble(0), (float) p.getDouble(1), (float) p.getDouble(2))
                        .direction((float) d.getDouble(0), (float) d.getDouble(1), (float) d.getDouble(2))
                        .falloff(range)
                        .castShadows(shadow);
                if (shadow) b.shadowOptions(shadows);
                float intensity = (float) Math.max(0, o.optDouble("i", 1));
                if (sun) b.intensity(intensity); else b.intensityCandela(intensity);
                if (spot) {
                    float outer = (float) Math.toRadians(Math.min(89, Math.max(1, o.optDouble("a", 35))));
                    b.spotLightCone(outer * 0.7f, outer);                      // 0.3 penumbra, like the viewport
                }
                b.build(engine, entity);
                scene.addEntity(entity);
                lampEntities.add(entity);
            }
        } catch (Throwable error) {
            clearLamps();
        }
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
        sunDir = new float[]{(float) dx, (float) dy, (float) dz};
        sunColor = new float[]{(float) r, (float) g, (float) b};
        sunPower = (float) power;
        LightManager lights = engine.getLightManager();
        int sun = lights.getInstance(sunEntity);
        lights.setDirection(sun, sunDir[0], sunDir[1], sunDir[2]);
        lights.setColor(sun, sunColor[0], sunColor[1], sunColor[2]);
        lights.setIntensity(sun, sunPower);
        iblIntensity = (float) Math.max(0.0, ambientPower);
        if (ambient == null) installFlatAmbient();
        else ambient.setIntensity(effectiveIbl());
        // The background picture is as bright as the HDRI lighting, like the editor's background intensity.
        if (skybox != null && Math.abs(skyBoxIntensity - iblIntensity) > 1e-3f) rebuildSkybox();
    }

    private void installFlatAmbient() {
        IndirectLight flat = new IndirectLight.Builder()
                .irradiance(1, new float[]{0.65f, 0.68f, 0.72f})
                .intensity(effectiveIbl())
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

    // ---------------------------------------------------------------- HDRI environment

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
        // Sharper HDRI reflections on the high viewport tier.
        final int iblSize = "high".equals(quality) ? 256 : 128;
        envStatus = "loading " + name;
        new Thread(() -> {
            IblBuilder.Ibl ibl = null;
            IblBuilder.Image source = null;
            String failure = null;
            try (InputStream in = assets.open("www/hdri/" + name + ".hdr")) {
                source = IblBuilder.decodeHdr(in);
                ibl = IblBuilder.build(source, iblSize, 64);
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
                .intensity(effectiveIbl())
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

    /**
     * Shows or hides the HDRI as the background. Filament's Skybox cannot be rotated, so the picture is
     * re-sampled with the current yaw on a worker thread (newest request wins) and swapped in when ready.
     * The previous background stays visible meanwhile, so turning the HDRI never flashes or stalls a frame.
     */
    private void updateSky() {
        if (disposed) return;
        if (!showSky || skySource == null) {
            if (skybox != null) {
                scene.setSkybox(null);
                engine.destroySkybox(skybox);
                skybox = null;
            }
            return;
        }
        boolean upToDate = skyTexture != null && skyBuiltSource == skySource && Math.abs(skyBuiltYaw - iblYaw) < 1e-4f;
        if (upToDate) {
            if (skybox == null || Math.abs(skyBoxIntensity - iblIntensity) > 1e-3f) rebuildSkybox();
            return;
        }
        // Show the old picture straight away if there is one, then replace it when the new one is ready.
        if (skybox == null && skyTexture != null) rebuildSkybox();
        requestSkyBuild(skySource, iblYaw);
    }

    private void requestSkyBuild(IblBuilder.Image source, float yaw) {
        synchronized (skyLock) {
            pendingSkySource = source;
            pendingSkyYaw = yaw;
            if (skyWorkerRunning) return;
            skyWorkerRunning = true;
        }
        new Thread(this::skyWorker, "anora-sky").start();
    }

    private void skyWorker() {
        while (true) {
            final IblBuilder.Image source;
            final float yaw;
            synchronized (skyLock) {
                if (pendingSkySource == null) { skyWorkerRunning = false; return; }
                source = pendingSkySource;
                yaw = pendingSkyYaw;
                pendingSkySource = null;
            }
            float[] faces = null;
            try { faces = IblBuilder.buildSkyFaces(source, SKY_SIZE, yaw); } catch (Throwable ignored) { }
            final float[] result = faces;
            main.post(() -> installSky(source, yaw, result));
        }
    }

    private void installSky(IblBuilder.Image source, float yaw, float[] faces) {
        if (disposed || faces == null || source != skySource || !showSky) return;
        Texture texture = new Texture.Builder().width(SKY_SIZE).height(SKY_SIZE).levels(1)
                .format(Texture.InternalFormat.R11F_G11F_B10F)
                .sampler(Texture.Sampler.SAMPLER_CUBEMAP).build(engine);
        ByteBuffer buffer = ByteBuffer.allocateDirect(faces.length * 4).order(ByteOrder.nativeOrder());
        buffer.asFloatBuffer().put(faces);
        int faceBytes = faces.length / 6 * 4;
        texture.setImage(engine, 0, new Texture.PixelBufferDescriptor(
                buffer, Texture.Format.RGB, Texture.Type.FLOAT),
                new int[]{0, faceBytes, faceBytes * 2, faceBytes * 3, faceBytes * 4, faceBytes * 5});
        Texture previous = skyTexture;
        skyTexture = texture;
        skyBuiltSource = source;
        skyBuiltYaw = yaw;
        rebuildSkybox();
        if (previous != null) engine.destroyTexture(previous);
        // A newer yaw may have arrived while this one was building.
        if (Math.abs(skyBuiltYaw - iblYaw) >= 1e-4f) updateSky();
    }

    private void rebuildSkybox() {
        if (skyTexture == null) return;
        Skybox next = new Skybox.Builder().environment(skyTexture).intensity(iblIntensity).build(engine);
        scene.setSkybox(next);
        if (skybox != null) engine.destroySkybox(skybox);
        skybox = next;
        skyBoxIntensity = iblIntensity;
    }

    public int getSurfaceWidth() { return surfaceWidth; }

    public int getSurfaceHeight() { return surfaceHeight; }

    public void setVisible(boolean visible) {
        if (disposed) return;
        surfaceView.setVisibility(visible ? View.VISIBLE : View.GONE);
        if (visible) schedule(); else stopFrames();
    }

    // ---------------------------------------------------------------- objects

    /**
     * Queues one object's GLB. It is parsed and its buffers and textures are loaded in small slices between
     * frames, so an update never freezes the viewport. The previous version of the same object stays on
     * screen until the new one is ready; every other object is untouched.
     */
    public void loadObject(String id, byte[] bytes, Runnable done, Consumer<String> failed) {
        if (disposed) { failed.accept("Filament was closed"); return; }
        if (bytes == null || bytes.length < 20) { failed.accept("Empty object upload for '" + id + "'"); return; }
        cancelled.remove(id);
        queue.add(new Job(id, bytes, done, failed));
        startNext();
    }

    private void startNext() {
        if (current != null || disposed) return;
        Job job = queue.poll();
        if (job == null) return;
        current = job;
        try {
            ByteBuffer data = ByteBuffer.allocateDirect(job.bytes.length);
            data.put(job.bytes).flip();
            FilamentAsset created = assetLoader.createAsset(data);
            if (created == null) { failCurrent("Filament could not parse the GLB for '" + job.id + "'"); return; }
            loading = created;
            resourceLoader.asyncBeginLoad(created);
            main.post(loadPump);
        } catch (RuntimeException error) {
            failCurrent(String.valueOf(error.getMessage()));
        }
    }

    private void failCurrent(String message) {
        Job job = current;
        current = null;
        if (loading != null) { assetLoader.destroyAsset(loading); loading = null; }
        if (job != null) job.failed.accept(message);
        startNext();
    }

    private final Runnable loadPump = new Runnable() {
        @Override public void run() {
            if (disposed || current == null || loading == null) return;
            try {
                resourceLoader.asyncUpdateLoad();
                if (resourceLoader.asyncGetLoadProgress() < 1.0f) { main.postDelayed(this, 4); return; }
                FilamentAsset ready = loading;
                Job job = current;
                loading = null;
                current = null;
                ready.releaseSourceData();
                Obj old = objects.remove(job.id);
                if (old != null) removeFromScene(old);
                if (old != null) assetLoader.destroyAsset(old.asset);
                if (cancelled.remove(job.id)) {
                    assetLoader.destroyAsset(ready);
                } else {
                    Obj obj = new Obj(ready);
                    objects.put(job.id, obj);
                    if (!hidden.contains(job.id)) addToScene(obj);
                    // The object may have moved while it was loading: apply its newest transform now.
                    applyTransform(engine.getTransformManager(), NODE_PREFIX + job.id);
                }
                job.done.run();
                schedule();
                startNext();
            } catch (RuntimeException error) {
                failCurrent(String.valueOf(error.getMessage()));
            }
        }
    };

    private void addToScene(Obj obj) {
        if (obj.inScene) return;
        scene.addEntities(obj.asset.getEntities());
        obj.inScene = true;
    }

    private void removeFromScene(Obj obj) {
        if (!obj.inScene) return;
        scene.removeEntities(obj.asset.getEntities());
        obj.inScene = false;
    }

    /** Shows or hides an object without reloading it. */
    public void setObjectVisible(String id, boolean visible) {
        if (disposed) return;
        if (visible) hidden.remove(id); else hidden.add(id);
        Obj obj = objects.get(id);
        if (obj == null) return;
        if (visible) addToScene(obj); else removeFromScene(obj);
    }

    public void removeObject(String id) {
        if (disposed) return;
        hidden.remove(id);
        latestTransforms.remove(NODE_PREFIX + id);
        dirtyTransforms.remove(NODE_PREFIX + id);
        for (java.util.Iterator<Job> it = queue.iterator(); it.hasNext(); ) {
            Job job = it.next();
            if (job.id.equals(id)) { it.remove(); job.failed.accept("Removed before it finished loading"); }
        }
        if (current != null && current.id.equals(id)) cancelled.add(id);
        Obj obj = objects.remove(id);
        if (obj != null) { removeFromScene(obj); assetLoader.destroyAsset(obj.asset); }
    }

    public void clearObjects() {
        if (disposed) return;
        for (String id : new ArrayList<>(objects.keySet())) removeObject(id);
        if (current != null) cancelled.add(current.id);
        for (Job job : new ArrayList<>(queue)) removeObject(job.id);
    }

    /**
     * Stores node transforms (column-major 4x4, by glTF node name). Safe to call from any thread and never
     * waits: the matrices are applied on the render thread right before the next frame, newest value wins.
     */
    public void queueTransforms(String[] names, float[][] matrices) {
        for (int i = 0; i < names.length; i++) {
            latestTransforms.put(names[i], matrices[i]);
            dirtyTransforms.add(names[i]);
        }
    }

    private void applyPendingTransforms() {
        if (dirtyTransforms.isEmpty()) return;
        TransformManager tm = engine.getTransformManager();
        for (String name : new ArrayList<>(dirtyTransforms)) {
            dirtyTransforms.remove(name);
            applyTransform(tm, name);
        }
    }

    /** Applies the newest stored transform of a node. Returns false when the object is not loaded (yet). */
    private boolean applyTransform(TransformManager tm, String name) {
        float[] matrix = latestTransforms.get(name);
        if (matrix == null) return false;
        String id = name.startsWith(NODE_PREFIX) ? name.substring(NODE_PREFIX.length()) : name;
        Obj obj = objects.get(id);
        if (obj == null) return false;
        Integer cached = obj.entityByName.get(name);
        if (cached == null) {
            cached = obj.asset.getFirstEntityByName(name);
            obj.entityByName.put(name, cached);
        }
        if (cached == 0) return false;
        int instance = tm.getInstance(cached);
        if (instance == 0) return false;
        tm.setTransform(instance, matrix);
        return true;
    }

    // ---------------------------------------------------------------- readback and frame loop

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
        applyPendingTransforms();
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
        applyPendingTransforms();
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
        try { clearLamps(); } catch (Throwable ignored) { /* engine already gone */ }
        stopFrames();
        main.removeCallbacksAndMessages(null);
        uiHelper.detach();
        synchronized (skyLock) { pendingSkySource = null; }
        if (loading != null) assetLoader.destroyAsset(loading);
        for (Obj obj : objects.values()) assetLoader.destroyAsset(obj.asset);
        objects.clear();
        queue.clear();
        if (resourceLoader != null) resourceLoader.destroy();
        if (assetLoader != null) assetLoader.destroy();
        if (materialProvider != null) { materialProvider.destroyMaterials(); materialProvider.destroy(); }
        if (engine != null) {
            if (skybox != null) engine.destroySkybox(skybox);
            if (skyTexture != null) engine.destroyTexture(skyTexture);
            if (grading != null) engine.destroyColorGrading(grading);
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

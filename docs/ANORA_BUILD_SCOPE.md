# Anora incremental build scope policy

## Current approved task
MP4 video rendering: Android MediaCodec AVC encoding and MP4 muxing, render settings UI, and JavaScript frame rendering. The user explicitly approved the native bridge and the scope-checker update.

## Allowed changed paths
- app/src/main/assets/www/app.js
- app/src/main/assets/www/index.html
- app/src/main/java/com/studio/m0/MainActivity.java
- scripts/check-build-scope.mjs
- docs/ANORA_BUILD_SCOPE.md

## Protected compartments
Do not modify:
- app/src/main/res/**
- app/build.gradle, settings.gradle, Gradle wrapper and dependency files
- Android manifest, signing, SDK, release configuration
- styles.css
- mesh.js, editor.js, animation engine, project/import/export modules

## Required build process
1. Read this policy and the current task request.
2. Inspect the relevant module and direct interfaces only.
3. Make the smallest possible changes inside the approved paths.
4. Run animation regression tests and JavaScript syntax checks.
5. Run the changed-file allowlist check against exact base and head commits.
6. Build with the existing Gradle configuration only after both checks pass.
7. Review the diff and reject unrelated changes.
8. Publish an APK only after a successful build; report tests and compilation separately.

## Implementation boundaries
- Use Android MediaCodec AVC and MediaMuxer; no external dependencies.
- Encode frames rendered by the existing Three.js scene from the single active render camera.
- Keep video export bounded by device memory and provide progress/cancel feedback.
- FPS, output dimensions/aspect ratio, motion blur and catcher options must be exposed in the Render panel.
- Do not modify Gradle, manifest, resources, signing, SDK, mesh editor, animation engine or unrelated modules.
- Light catcher output must not be presented as implemented unless the render pipeline actually produces it. If unsupported, label it clearly rather than showing a nonfunctional option.

## Explicit exclusions
- No new Gradle dependencies or SDK changes.
- No changes to the original camera/UI branches or previously published APKs.

# Anora incremental build scope policy

## Current approved task
Build 60: multiple non-rendering camera gizmos, independent camera views and one active render camera..

## Allowed changed paths
- app/src/main/assets/www/app.js
- app/src/main/assets/www/index.html
- docs/ANORA_BUILD_SCOPE.md

## Protected compartments
Do not modify unless a future task explicitly approves the exact paths:
- app/src/main/java/**
- app/src/main/res/**
- app/build.gradle, settings.gradle, Gradle wrapper and dependency files
- styles.css
- mesh.js, editor.js, project/import/export modules
- Android manifest, signing, SDK, native bridges or release configuration

## Required build process
1. Read this policy and the current task request.
2. Inspect the relevant module and its direct interfaces only.
3. Make the smallest possible changes inside the approved paths.
4. Run animation regression tests.
5. Run the changed-file allowlist check against exact base and head commits.
6. Build with the existing Gradle configuration only after both checks pass.
7. Review the diff and reject unrelated changes.
8. Publish an APK only after a successful build; report tests and compilation separately.

## Explicit exclusions for this task
- No Android Java/Kotlin bridge, manifest, Gradle, native encoder or release configuration changes.
- MP4 encoding, motion blur, aspect-ratio controls and advanced catcher passes are not included in this camera-only increment.

## Future tasks
A future task must define and approve its own exact path allowlist. Never silently broaden this list. If another compartment is required, explain why before editing it. Never regenerate the Android project or replace the application from scratch to fix a contained defect.

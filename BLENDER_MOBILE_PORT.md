# Blender Mobile

A separate Android porting project targeting the Samsung Galaxy S8 (ARM64) on Android 9 (API 28).

## Non-negotiable scope

- Use the real Blender source code and Blender's native C/C++ engine.
- Do not use Three.js, a WebView mock-up, or the existing Anora 3D application as the 3D engine.
- Keep the existing Anora 3D and Studio M0 branches unchanged.
- Package identity and app branding must be separate from Anora 3D.

## Current status

This branch is the project starting point only. It is **not yet an installable app** and contains no APK. The Android port, native engine build, UI adaptation, and device testing have not been completed.

## Target device

- Android: 9 (API 28)
- CPU ABI: arm64-v8a
- Device class: Samsung Galaxy S8
- Rendering: native Android graphics integration; validate the available graphics backend on-device before choosing the final path.

## Engineering gates

1. Pin a Blender source revision and audit its platform/build dependencies.
2. Establish whether the required Blender libraries can be built for Android arm64 with the selected NDK/toolchain. Do not substitute a different 3D engine if this fails.
3. Build a minimal native Android host that loads the compiled Blender components.
4. Verify launch, viewport rendering, input, and memory behaviour on Android 9.
5. Add modelling workflows incrementally and publish an APK only after a successful CI build and installation test.

## Release rule

A release must be labelled as a prototype unless Blender-native functionality has actually been integrated. Never label a shell, mock-up, or unrelated app as Blender Mobile.

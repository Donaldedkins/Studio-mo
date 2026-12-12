package com.studio.m0.render;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;

/**
 * Builds Filament image-based lighting (IBL) from an equirectangular Radiance .hdr image.
 * Pure Java on purpose (no Android or Filament imports) so it can be unit tested on a normal JVM.
 *
 * Orientation matches three.js: an equirect pixel is looked up with
 *   u = atan2(z, x) / 2pi + 0.5,   v = 0.5 - asin(y) / pi   (row 0 is straight up)
 * so the HDRI sits in Filament exactly where the three.js viewport puts it.
 */
public final class IblBuilder {
    private IblBuilder() {}

    /** Linear RGB float image. */
    public static final class Image {
        public final int width, height;
        public final float[] rgb;
        public Image(int width, int height, float[] rgb) { this.width = width; this.height = height; this.rgb = rgb; }
    }

    /** Result of {@link #build}: spherical harmonics plus a prefiltered reflection cubemap. */
    public static final class Ibl {
        /** 9 RGB coefficients (27 floats) already scaled the way Filament's IndirectLight expects. */
        public final float[] sh;
        /** Cubemap edge length of mip level 0. */
        public final int size;
        /** Per mip level: 6 faces (+X,-X,+Y,-Y,+Z,-Z), each size*size texels, RGB floats, row 0 on top. */
        public final float[][] levels;
        Ibl(float[] sh, int size, float[][] levels) { this.sh = sh; this.size = size; this.levels = levels; }
    }

    // ---------------------------------------------------------------- Radiance .hdr decoding

    /** Decodes a Radiance RGBE file, flat or run-length encoded. */
    public static Image decodeHdr(InputStream in) throws IOException {
        byte[] data = readAll(in);
        int pos = 0;
        int width = -1, height = -1;
        boolean flipY = false;
        boolean flipX = false;
        // Header lines end with an empty line, then the resolution line.
        String line;
        boolean sawSignature = false;
        while (true) {
            int end = pos;
            while (end < data.length && data[end] != '\n') end++;
            if (end >= data.length) throw new IOException("Truncated HDR header");
            line = new String(data, pos, end - pos, "US-ASCII").trim();
            pos = end + 1;
            if (!sawSignature) {
                if (!line.startsWith("#?")) throw new IOException("Not a Radiance HDR file");
                sawSignature = true;
                continue;
            }
            if (line.startsWith("-Y") || line.startsWith("+Y")) {
                String[] p = line.split("\\s+");
                if (p.length != 4) throw new IOException("Bad HDR resolution line");
                height = Integer.parseInt(p[1]);
                width = Integer.parseInt(p[3]);
                flipY = p[0].equals("+Y");
                flipX = p[2].equals("-X");
                break;
            }
        }
        if (width < 8 || height < 4 || width > 8192 || height > 4096) throw new IOException("Unsupported HDR size " + width + "x" + height);
        float[] rgb = new float[width * height * 3];
        byte[] scan = new byte[width * 4];
        for (int y = 0; y < height; y++) {
            pos = readScanline(data, pos, scan, width);
            int row = flipY ? height - 1 - y : y;
            for (int x = 0; x < width; x++) {
                int src = x * 4;
                int e = scan[src + 3] & 0xff;
                int dstX = flipX ? width - 1 - x : x;
                int dst = (row * width + dstX) * 3;
                if (e == 0) { rgb[dst] = rgb[dst + 1] = rgb[dst + 2] = 0f; continue; }
                float f = (float) Math.scalb(1.0, e - 136);
                rgb[dst] = (scan[src] & 0xff) * f;
                rgb[dst + 1] = (scan[src + 1] & 0xff) * f;
                rgb[dst + 2] = (scan[src + 2] & 0xff) * f;
            }
        }
        return new Image(width, height, rgb);
    }

    private static int readScanline(byte[] d, int pos, byte[] out, int width) throws IOException {
        if (pos + 4 > d.length) throw new IOException("Truncated HDR data");
        boolean rle = width >= 8 && width < 32768 && (d[pos] & 0xff) == 2 && (d[pos + 1] & 0xff) == 2 && (d[pos + 2] & 0x80) == 0;
        if (!rle) {
            // Flat RGBE (old-style RLE with repeated 1,1,1 markers is not used by the bundled files).
            int need = width * 4;
            if (pos + need > d.length) throw new IOException("Truncated HDR data");
            System.arraycopy(d, pos, out, 0, need);
            return pos + need;
        }
        int w = ((d[pos + 2] & 0xff) << 8) | (d[pos + 3] & 0xff);
        if (w != width) throw new IOException("HDR scanline width mismatch");
        pos += 4;
        for (int c = 0; c < 4; c++) {
            int x = 0;
            while (x < width) {
                if (pos >= d.length) throw new IOException("Truncated HDR data");
                int count = d[pos++] & 0xff;
                if (count > 128) {
                    count -= 128;
                    if (x + count > width || pos >= d.length) throw new IOException("Bad HDR run");
                    byte v = d[pos++];
                    for (int i = 0; i < count; i++) out[(x++) * 4 + c] = v;
                } else {
                    if (count == 0 || x + count > width || pos + count > d.length) throw new IOException("Bad HDR literal run");
                    for (int i = 0; i < count; i++) out[(x++) * 4 + c] = d[pos++];
                }
            }
        }
        return pos;
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream(1 << 20);
        byte[] buf = new byte[1 << 16];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        return out.toByteArray();
    }

    // ---------------------------------------------------------------- equirect helpers

    /** Halves the image (box filter) until it is at most maxWidth wide. */
    public static Image shrinkTo(Image src, int maxWidth) {
        Image cur = src;
        while (cur.width > maxWidth && cur.width >= 2 && cur.height >= 2) cur = halve(cur);
        return cur;
    }

    private static Image halve(Image s) {
        int w = s.width / 2, h = s.height / 2;
        float[] o = new float[w * h * 3];
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) for (int c = 0; c < 3; c++) {
            float a = s.rgb[((2 * y) * s.width + 2 * x) * 3 + c];
            float b = s.rgb[((2 * y) * s.width + 2 * x + 1) * 3 + c];
            float d = s.rgb[((2 * y + 1) * s.width + 2 * x) * 3 + c];
            float e = s.rgb[((2 * y + 1) * s.width + 2 * x + 1) * 3 + c];
            o[(y * w + x) * 3 + c] = (a + b + d + e) * 0.25f;
        }
        return new Image(w, h, o);
    }

    /** Bilinear lookup of the equirect image along a (not necessarily unit) direction. */
    public static void sampleEquirect(Image img, double dx, double dy, double dz, float[] out) {
        double len = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (len == 0) { out[0] = out[1] = out[2] = 0; return; }
        dx /= len; dy /= len; dz /= len;
        double u = Math.atan2(dz, dx) / (2 * Math.PI) + 0.5;
        double v = 0.5 - Math.asin(Math.max(-1, Math.min(1, dy))) / Math.PI;
        double fx = u * img.width - 0.5, fy = v * img.height - 0.5;
        int x0 = (int) Math.floor(fx), y0 = (int) Math.floor(fy);
        double tx = fx - x0, ty = fy - y0;
        int x1 = x0 + 1, y1 = y0 + 1;
        x0 = Math.floorMod(x0, img.width); x1 = Math.floorMod(x1, img.width);
        y0 = Math.max(0, Math.min(img.height - 1, y0)); y1 = Math.max(0, Math.min(img.height - 1, y1));
        for (int c = 0; c < 3; c++) {
            double a = img.rgb[(y0 * img.width + x0) * 3 + c], b = img.rgb[(y0 * img.width + x1) * 3 + c];
            double d = img.rgb[(y1 * img.width + x0) * 3 + c], e = img.rgb[(y1 * img.width + x1) * 3 + c];
            out[c] = (float) ((a * (1 - tx) + b * tx) * (1 - ty) + (d * (1 - tx) + e * tx) * ty);
        }
    }

    // ---------------------------------------------------------------- spherical harmonics

    /**
     * Irradiance spherical harmonics in the form Filament's IndirectLight.Builder.irradiance(3, ...) expects:
     * radiance projected on the real SH basis, convolved with the cosine lobe, divided by pi.
     * (Filament's shader evaluates sh[0] + sh[1]*y + sh[2]*z + sh[3]*x + sh[4]*y*x + sh[5]*y*z
     *  + sh[6]*(3z^2-1) + sh[7]*z*x + sh[8]*(x^2-y^2).)
     */
    public static float[] computeSh(Image small) {
        double[][] sh = new double[9][3];
        double dTheta = Math.PI / small.height, dPhi = 2 * Math.PI / small.width;
        float[] px = new float[3];
        for (int y = 0; y < small.height; y++) {
            double lat = Math.PI / 2 - (y + 0.5) * dTheta;      // +pi/2 straight up
            double cosLat = Math.cos(lat);
            double dOmega = cosLat * dTheta * dPhi;
            double dyv = Math.sin(lat);
            for (int x = 0; x < small.width; x++) {
                double phi = ((x + 0.5) / small.width - 0.5) * 2 * Math.PI;   // atan2(z, x)
                double dxv = cosLat * Math.cos(phi), dzv = cosLat * Math.sin(phi);
                int i = (y * small.width + x) * 3;
                double[] basis = {
                    0.282095,
                    0.488603 * dyv, 0.488603 * dzv, 0.488603 * dxv,
                    1.092548 * dxv * dyv, 1.092548 * dyv * dzv,
                    0.315392 * (3 * dzv * dzv - 1),
                    1.092548 * dxv * dzv,
                    0.546274 * (dxv * dxv - dyv * dyv)
                };
                for (int k = 0; k < 9; k++) for (int c = 0; c < 3; c++) sh[k][c] += small.rgb[i + c] * basis[k] * dOmega;
            }
        }
        final double sqrtPi = 1.7724538509055159, s3 = 1.7320508075688772, s5 = 2.23606797749979, s15 = 3.872983346207417;
        double[] a = {
            1.0 / (2.0 * sqrtPi),
            s3 / (3.0 * sqrtPi), s3 / (3.0 * sqrtPi), s3 / (3.0 * sqrtPi),
            s15 / (8.0 * sqrtPi), s15 / (3.0 * sqrtPi), s5 / (16.0 * sqrtPi), s15 / (3.0 * sqrtPi), s15 / (16.0 * sqrtPi)
        };
        float[] out = new float[27];
        for (int k = 0; k < 9; k++) for (int c = 0; c < 3; c++) out[k * 3 + c] = (float) (sh[k][c] * a[k]);
        return out;
    }

    /** Evaluates the Filament SH form for a direction; used by tests. */
    public static void evalSh(float[] sh, double x, double y, double z, float[] out) {
        double[] f = { 1, y, z, x, y * x, y * z, 3 * z * z - 1, z * x, x * x - y * y };
        for (int c = 0; c < 3; c++) {
            double s = 0;
            for (int k = 0; k < 9; k++) s += sh[k * 3 + c] * f[k];
            out[c] = (float) s;
        }
    }

    // ---------------------------------------------------------------- cubemap

    /** World direction of a cubemap texel, OpenGL cube face convention (face order +X,-X,+Y,-Y,+Z,-Z). */
    public static void faceDirection(int face, int px, int py, int size, double[] out) {
        double sc = 2.0 * (px + 0.5) / size - 1.0, tc = 2.0 * (py + 0.5) / size - 1.0;
        double x, y, z;
        switch (face) {
            case 0: x = 1; y = -tc; z = -sc; break;
            case 1: x = -1; y = -tc; z = sc; break;
            case 2: x = sc; y = 1; z = tc; break;
            case 3: x = sc; y = -1; z = -tc; break;
            case 4: x = sc; y = -tc; z = 1; break;
            default: x = -sc; y = -tc; z = -1; break;
        }
        double l = Math.sqrt(x * x + y * y + z * z);
        out[0] = x / l; out[1] = y / l; out[2] = z / l;
    }

    /** Number of mip levels of a full chain down to 1x1. */
    public static int levelCount(int size) { return 32 - Integer.numberOfLeadingZeros(size); }

    /** Single-level cubemap (no prefiltering) used for showing the HDRI as the background. */
    public static float[] buildSkyFaces(Image src, int size) {
        return buildSkyFaces(src, size, 0.0);
    }

    /**
     * Same as {@link #buildSkyFaces(Image, int)} with the environment turned by yawRadians about +Y.
     * Filament's Skybox has no rotation of its own, so the background is re-sampled instead. The turn
     * uses the same matrix as IndirectLight.setRotation in FilamentRenderer, so the background and the
     * reflections always agree: a world direction w looks up the picture at R^T * w.
     */
    public static float[] buildSkyFaces(Image src, int size, double yawRadians) {
        float[] out = new float[6 * size * size * 3];
        double[] d = new double[3];
        float[] c = new float[3];
        double cs = Math.cos(yawRadians), sn = Math.sin(yawRadians);
        for (int f = 0; f < 6; f++) for (int y = 0; y < size; y++) for (int x = 0; x < size; x++) {
            faceDirection(f, x, y, size, d);
            double rx = cs * d[0] - sn * d[2], rz = sn * d[0] + cs * d[2];
            sampleEquirect(src, rx, d[1], rz, c);
            int i = ((f * size + y) * size + x) * 3;
            out[i] = c[0]; out[i + 1] = c[1]; out[i + 2] = c[2];
        }
        return out;
    }

    /**
     * Full build: SH plus a GGX-prefiltered reflection cubemap (mip i has perceptual roughness i/(levels-1)).
     * @param hdr full resolution image
     * @param size cubemap edge for level 0 (power of two, 64..256)
     * @param samples importance samples per texel for rough levels
     */
    public static Ibl build(Image hdr, int size, int samples) {
        Image base = shrinkTo(hdr, 512);
        Image tiny = shrinkTo(base, 64);
        float[] sh = computeSh(tiny);
        // Source mip pyramid used to pick a blur level per importance sample (reduces noise).
        java.util.ArrayList<Image> pyramid = new java.util.ArrayList<>();
        Image cur = base;
        pyramid.add(cur);
        while (cur.width > 16) { cur = halve(cur); pyramid.add(cur); }

        int n = levelCount(size);
        float[][] levels = new float[n][];
        double[] d = new double[3];
        float[] c = new float[3];
        // Level 0 is a mirror: straight lookups.
        for (int lvl = 0; lvl < n; lvl++) {
            int s = Math.max(1, size >> lvl);
            float[] data = new float[6 * s * s * 3];
            double rough = n > 1 ? (double) lvl / (n - 1) : 0;
            double alpha = Math.max(rough * rough, 1e-4);
            for (int f = 0; f < 6; f++) for (int y = 0; y < s; y++) for (int x = 0; x < s; x++) {
                faceDirection(f, x, y, s, d);
                int o = ((f * s + y) * s + x) * 3;
                if (lvl == 0) {
                    sampleEquirect(pyramid.get(0), d[0], d[1], d[2], c);
                    data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2];
                } else {
                    prefilter(pyramid, base, d[0], d[1], d[2], alpha, samples, c);
                    data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2];
                }
            }
            levels[lvl] = data;
        }
        return new Ibl(sh, size, levels);
    }

    private static void prefilter(java.util.List<Image> pyramid, Image base, double nx, double ny, double nz,
                                  double alpha, int samples, float[] out) {
        // Orthonormal basis around the reflection direction (N = V = R).
        double ux, uy, uz;
        if (Math.abs(ny) < 0.999) { ux = nz; uy = 0; uz = -nx; } else { ux = 1; uy = 0; uz = 0; }
        double ul = Math.sqrt(ux * ux + uy * uy + uz * uz); ux /= ul; uy /= ul; uz /= ul;
        double vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux;
        double a2 = alpha * alpha;
        double texelSolidAngle = 4 * Math.PI / (base.width * (double) base.height);
        double sr = 0, sg = 0, sb = 0, sw = 0;
        float[] s = new float[3];
        for (int i = 0; i < samples; i++) {
            double u1 = (i + 0.5) / samples;
            double u2 = radicalInverse(i);
            double cosT = Math.sqrt((1 - u1) / (1 + (a2 - 1) * u1));
            double sinT = Math.sqrt(Math.max(0, 1 - cosT * cosT));
            double phi = 2 * Math.PI * u2;
            double hx = sinT * Math.cos(phi), hy = sinT * Math.sin(phi), hz = cosT;
            // L = 2 (V.H) H - V with V = N (tangent-space z).
            double lz = 2 * hz * hz - 1;
            if (lz <= 0) continue;
            double lx = 2 * hz * hx, ly = 2 * hz * hy;
            double wx = ux * lx + vx * ly + nx * lz, wy = uy * lx + vy * ly + ny * lz, wz = uz * lx + vz * ly + nz * lz;
            double denom = cosT * cosT * (a2 - 1) + 1;
            double dTerm = a2 / (Math.PI * denom * denom);
            double pdf = dTerm / 4;           // D * NdotH / (4 * VdotH) with N = V
            double sampleSolidAngle = 1.0 / (samples * pdf + 1e-6);
            // The +1 is the usual one-level blur bias: with few samples it stops a bright sun from showing
            // up as a ring of separate copies (what looked like hard polygons on glossy surfaces).
            double lod = Math.max(0, 0.5 * Math.log(sampleSolidAngle / texelSolidAngle) / Math.log(2) + 1.0);
            int li = Math.min(pyramid.size() - 1, (int) Math.round(lod));
            sampleEquirect(pyramid.get(li), wx, wy, wz, s);
            sr += s[0] * lz; sg += s[1] * lz; sb += s[2] * lz; sw += lz;
        }
        if (sw <= 0) { sampleEquirect(pyramid.get(0), nx, ny, nz, out); return; }
        out[0] = (float) (sr / sw); out[1] = (float) (sg / sw); out[2] = (float) (sb / sw);
    }

    private static double radicalInverse(int bits) {
        long b = bits & 0xffffffffL;
        b = ((b << 16) | (b >>> 16)) & 0xffffffffL;
        b = (((b & 0x55555555L) << 1) | ((b & 0xAAAAAAAAL) >>> 1));
        b = (((b & 0x33333333L) << 2) | ((b & 0xCCCCCCCCL) >>> 2));
        b = (((b & 0x0F0F0F0FL) << 4) | ((b & 0xF0F0F0F0L) >>> 4));
        b = (((b & 0x00FF00FFL) << 8) | ((b & 0xFF00FF00L) >>> 8));
        return b * 2.3283064365386963e-10;
    }
}

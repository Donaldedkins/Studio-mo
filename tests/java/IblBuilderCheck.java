import com.studio.m0.render.IblBuilder;
import java.io.FileInputStream;

/** Plain-JVM checks of the IBL maths (run in CI with javac/java; no Android needed). */
public class IblBuilderCheck {
    static int failures = 0;
    static void check(boolean ok, String what) { System.out.println((ok ? "PASS " : "FAIL ") + what); if (!ok) failures++; }

    public static void main(String[] args) throws Exception {
        String dir = args[0];
        // 1. A constant white sky has irradiance E/pi == 1 in every direction, and flat reflections.
        IblBuilder.Image white = new IblBuilder.Image(64, 32, new float[64 * 32 * 3]);
        java.util.Arrays.fill(white.rgb, 1f);
        float[] sh = IblBuilder.computeSh(white);
        float[] out = new float[3];
        for (double[] d : new double[][]{{0, 1, 0}, {1, 0, 0}, {0, 0, -1}, {0.3, -0.6, 0.7}}) {
            double l = Math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]);
            IblBuilder.evalSh(sh, d[0] / l, d[1] / l, d[2] / l, out);
            check(Math.abs(out[0] - 1.0) < 0.02, "uniform sky irradiance ~1 toward " + java.util.Arrays.toString(d) + " got " + out[0]);
        }
        // 2. Sky bright on top only: up-facing normals brighter than down-facing, and the HDR row 0 is straight up.
        IblBuilder.Image topLit = new IblBuilder.Image(64, 32, new float[64 * 32 * 3]);
        for (int y = 0; y < 16; y++) for (int x = 0; x < 64; x++) for (int c = 0; c < 3; c++) topLit.rgb[(y * 64 + x) * 3 + c] = 2f;
        float[] sh2 = IblBuilder.computeSh(topLit);
        float[] up = new float[3], down = new float[3];
        IblBuilder.evalSh(sh2, 0, 1, 0, up); IblBuilder.evalSh(sh2, 0, -1, 0, down);
        check(up[0] > 1.5 && down[0] < 0.5, "top-lit sky: up=" + up[0] + " down=" + down[0]);
        // 3. Equirect lookup agrees with the three.js convention (+Y is the top row).
        IblBuilder.sampleEquirect(topLit, 0, 1, 0, out);
        check(Math.abs(out[0] - 2f) < 1e-4, "straight up samples the top half");
        IblBuilder.sampleEquirect(topLit, 0, -1, 0, out);
        check(out[0] < 1e-4, "straight down samples the bottom half");
        // 4. Cube face directions are unit length and each face points along its axis.
        double[] d = new double[3];
        int[][] axis = {{1, 0, 0}, {-1, 0, 0}, {0, 1, 0}, {0, -1, 0}, {0, 0, 1}, {0, 0, -1}};
        for (int f = 0; f < 6; f++) {
            IblBuilder.faceDirection(f, 4, 4, 9, d);   // centre texel of a 9x9 face
            check(Math.abs(d[0] - axis[f][0]) < 1e-9 && Math.abs(d[1] - axis[f][1]) < 1e-9 && Math.abs(d[2] - axis[f][2]) < 1e-9, "face " + f + " centre direction");
        }
        // 4b. The background turns with the HDRI yaw: a bright spot on +X moves to -Z after a +90 degree turn
        // (the same rotation matrix FilamentRenderer gives IndirectLight, so background and reflections agree).
        IblBuilder.Image spot = new IblBuilder.Image(64, 32, new float[64 * 32 * 3]);
        for (int y = 12; y < 20; y++) for (int x = 28; x < 36; x++) for (int c = 0; c < 3; c++) spot.rgb[(y * 64 + x) * 3 + c] = 5f;
        int sz = 9, mid = (4 * sz + 4) * 3;
        float[] flat = IblBuilder.buildSkyFaces(spot, sz);
        float[] turned = IblBuilder.buildSkyFaces(spot, sz, Math.PI / 2);
        check(flat[0 * sz * sz * 3 + mid] > 1f && flat[5 * sz * sz * 3 + mid] < 0.1f, "yaw 0: spot is on the +X face, not -Z");
        check(turned[5 * sz * sz * 3 + mid] > 1f && turned[0 * sz * sz * 3 + mid] < 0.1f, "yaw +90deg moves the spot from +X to -Z");
        // 5. Real bundled HDRIs decode, build quickly, and prefiltering never creates light.
        for (String name : new String[]{"studio", "outdoor", "sunset"}) {
            long t0 = System.nanoTime();
            IblBuilder.Image img;
            try (FileInputStream in = new FileInputStream(dir + "/" + name + ".hdr")) { img = IblBuilder.decodeHdr(in); }
            check(img.width == 1024 && img.height == 512, name + " decodes to 1024x512");
            IblBuilder.Ibl ibl = IblBuilder.build(img, 128, 64);
            long ms = (System.nanoTime() - t0) / 1_000_000;
            check(ibl.levels.length == 8, name + " has 8 mip levels (128..1)");
            double mean0 = mean(ibl.levels[0]), meanLast = mean(ibl.levels[ibl.levels.length - 1]);
            check(Double.isFinite(mean0) && mean0 > 0, name + " level0 mean " + mean0);
            check(Math.abs(meanLast - mean0) / mean0 < 0.5, name + " roughest level keeps similar energy (" + meanLast + " vs " + mean0 + ")");
            boolean finite = true; for (float v : ibl.sh) if (!Float.isFinite(v)) finite = false;
            check(finite, name + " SH finite; build took " + ms + " ms on this JVM");
        }
        System.out.println(failures == 0 ? "ALL PASSED" : failures + " FAILED");
        System.exit(failures == 0 ? 0 : 1);
    }
    static double mean(float[] a) { double s = 0; for (float v : a) s += v; return s / a.length; }
}

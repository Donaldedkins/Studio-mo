package com.studio.m0.storage;

import android.webkit.JavascriptInterface;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.Arrays;
import java.util.regex.Pattern;

/**
 * Saves Anora projects as files in the app's private storage.
 * Each project is {id}.json (the project) plus {id}.meta (one line: id, name, savedAt).
 * Writes go to a temporary file first and are renamed into place, so a crash or full disk
 * never leaves a half-written project behind.
 */
public final class ProjectStorage {
    private static final Pattern SAFE_ID = Pattern.compile("[a-z0-9][a-z0-9_-]{0,95}");
    private static final int MAX_BYTES = 256 * 1024 * 1024;
    private final File dir;

    public ProjectStorage(File filesDir) {
        dir = new File(filesDir, "projects");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
    }

    private File file(String id, String ext) {
        if (id == null || !SAFE_ID.matcher(id).matches()) throw new IllegalArgumentException("Bad project id");
        return new File(dir, id + ext);
    }

    private static void atomicWrite(File target, String text) throws IOException {
        byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_BYTES) throw new IOException("Project is too large");
        File temp = new File(target.getParentFile(), target.getName() + ".tmp");
        try (FileOutputStream out = new FileOutputStream(temp)) {
            out.write(bytes);
            out.getFD().sync();
        }
        Files.move(temp.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
    }

    /** One metadata line per project (newlines are stripped), in no particular order. */
    @JavascriptInterface
    public synchronized String list() {
        File[] metas = dir.listFiles((d, name) -> name.endsWith(".meta"));
        if (metas == null) return "";
        Arrays.sort(metas);
        StringBuilder out = new StringBuilder();
        for (File meta : metas) {
            try {
                String line = new String(Files.readAllBytes(meta.toPath()), StandardCharsets.UTF_8)
                        .replace('\n', ' ').replace('\r', ' ').trim();
                if (line.isEmpty()) continue;
                if (out.length() > 0) out.append('\n');
                out.append(line);
            } catch (IOException ignored) { /* skip unreadable entry */ }
        }
        return out.toString();
    }

    /** The project JSON, or an empty string if it does not exist. */
    @JavascriptInterface
    public synchronized String read(String id) {
        try {
            File f = file(id, ".json");
            return f.isFile() ? new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8) : "";
        } catch (IOException | IllegalArgumentException e) {
            return "";
        }
    }

    /** Project first, metadata last: a listed project is always complete. */
    @JavascriptInterface
    public synchronized boolean write(String id, String metaLine, String projectJson) {
        try {
            if (metaLine == null || projectJson == null) return false;
            atomicWrite(file(id, ".json"), projectJson);
            atomicWrite(file(id, ".meta"), metaLine);
            return true;
        } catch (IOException | IllegalArgumentException | UnsupportedOperationException e) {
            return false;
        }
    }

    @JavascriptInterface
    public synchronized boolean remove(String id) {
        try {
            File meta = file(id, ".meta"), json = file(id, ".json");
            boolean a = !meta.exists() || meta.delete();
            boolean b = !json.exists() || json.delete();
            return a && b;
        } catch (IllegalArgumentException e) {
            return false;
        }
    }
}

package com.studio.m0.storage;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Locale;

/** Read-only view of shared storage for Anora's own file browser. */
public final class FileBrowser {
    private final Activity activity;

    public FileBrowser(Activity activity) { this.activity = activity; }

    @JavascriptInterface
    public String home() { return Environment.getExternalStorageDirectory().getAbsolutePath(); }

    @JavascriptInterface
    public boolean hasAccess() {
        if (Build.VERSION.SDK_INT >= 30) return Environment.isExternalStorageManager();
        return activity.checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE)
                == PackageManager.PERMISSION_GRANTED;
    }

    @JavascriptInterface
    public void requestAccess() {
        activity.runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= 30) {
                try {
                    activity.startActivity(new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                            Uri.parse("package:" + activity.getPackageName())));
                } catch (RuntimeException error) {
                    activity.startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION));
                }
            } else {
                activity.requestPermissions(new String[]{Manifest.permission.READ_EXTERNAL_STORAGE}, 41);
            }
        });
    }

    @JavascriptInterface
    public String list(String path) {
        JSONArray out = new JSONArray();
        try {
            File folder = inside(path);
            File[] files = folder.listFiles();
            if (files != null) for (File file : files) {
                out.put(new JSONObject().put("name", file.getName()).put("dir", file.isDirectory())
                        .put("size", file.length()));
            }
        } catch (Exception ignored) {
            // An unreadable folder is shown as empty.
        }
        return out.toString();
    }

    public InputStream open(String path) throws IOException {
        return new FileInputStream(inside(path));
    }

    /** Video needs its real type to play. WebView itself handles byte ranges on the stream. */
    public static String mimeOf(String path) {
        String ext = path.substring(path.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        String type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        return type != null ? type : "application/octet-stream";
    }

    /** A JPEG no bigger than about `size` on its long side: the picture itself, or a frame of a video. */
    public InputStream thumbnail(String path, int size) throws IOException {
        File file = inside(path);
        int limit = Math.max(64, Math.min(size, 1600));
        Bitmap bitmap = null;
        try {
            if (mimeOf(file.getName()).startsWith("video/")) {
                MediaMetadataRetriever retriever = new MediaMetadataRetriever();
                try {
                    retriever.setDataSource(file.getPath());
                    bitmap = retriever.getFrameAtTime(0);
                } finally {
                    retriever.release();
                }
            } else {
                BitmapFactory.Options options = new BitmapFactory.Options();
                options.inJustDecodeBounds = true;
                BitmapFactory.decodeFile(file.getPath(), options);
                options.inSampleSize = 1;
                while (Math.max(options.outWidth, options.outHeight) / (options.inSampleSize * 2) >= limit) {
                    options.inSampleSize *= 2;
                }
                options.inJustDecodeBounds = false;
                bitmap = BitmapFactory.decodeFile(file.getPath(), options);
            }
            if (bitmap == null) throw new IOException("No preview");
            float scale = Math.min(1f, (float) limit / Math.max(bitmap.getWidth(), bitmap.getHeight()));
            if (scale < 1f) {
                bitmap = Bitmap.createScaledBitmap(bitmap, Math.max(1, Math.round(bitmap.getWidth() * scale)),
                        Math.max(1, Math.round(bitmap.getHeight() * scale)), true);
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            bitmap.compress(Bitmap.CompressFormat.JPEG, 85, out);
            return new ByteArrayInputStream(out.toByteArray());
        } catch (RuntimeException | OutOfMemoryError error) {
            throw new IOException("No preview", error);
        }
    }

    private File inside(String path) throws IOException {
        File file = new File(path).getCanonicalFile();
        String root = Environment.getExternalStorageDirectory().getCanonicalPath();
        if (!file.getPath().equals(root) && !file.getPath().startsWith(root + "/")) {
            throw new IOException("Outside shared storage");
        }
        return file;
    }
}

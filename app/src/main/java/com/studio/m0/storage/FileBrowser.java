package com.studio.m0.storage;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;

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

    private File inside(String path) throws IOException {
        File file = new File(path).getCanonicalFile();
        String root = Environment.getExternalStorageDirectory().getCanonicalPath();
        if (!file.getPath().equals(root) && !file.getPath().startsWith(root + "/")) {
            throw new IOException("Outside shared storage");
        }
        return file;
    }
}

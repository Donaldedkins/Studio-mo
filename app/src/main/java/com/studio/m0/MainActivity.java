package com.studio.m0;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

public class MainActivity extends Activity {
    private static final int PICK = 1, SAVE = 2;
    private WebView web;
    private ValueCallback<Uri[]> chooser;
    private FileOutputStream saveStream;
    private File saveFile;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        web.addJavascriptInterface(new Saver(), "AndroidSaver");

        // Serve the bundled files from a private https address so JavaScript modules load.
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (!"app.local".equals(u.getHost())) return null;
                String path = u.getPath().substring(1);
                String type = path.endsWith(".js") ? "text/javascript"
                        : path.endsWith(".html") ? "text/html" : "application/octet-stream";
                try {
                    return new WebResourceResponse(type, "UTF-8", getAssets().open("www/" + path));
                } catch (IOException e) {
                    return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found",
                            null, new ByteArrayInputStream(new byte[0]));
                }
            }

            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                Toast.makeText(MainActivity.this, "Ran out of memory. Restarting.",
                        Toast.LENGTH_LONG).show();
                recreate();
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = callback;
                // Show every file: Android has no file type for fbx, glb or hdr.
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,
                        params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                startActivityForResult(i, PICK);
                return true;
            }
        });
        setContentView(web);
        web.loadUrl("https://app.local/index.html");
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        boolean ok = result == RESULT_OK && data != null;
        if (request == PICK && chooser != null) {
            Uri[] uris = null;
            if (ok) {
                ClipData clip = data.getClipData();
                if (clip != null) {
                    uris = new Uri[clip.getItemCount()];
                    for (int i = 0; i < uris.length; i++) uris[i] = clip.getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    uris = new Uri[]{data.getData()};
                }
            }
            chooser.onReceiveValue(uris);
            chooser = null;
        } else if (request == SAVE && ok && saveFile != null) {
            try (InputStream in = new FileInputStream(saveFile);
                 OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                Toast.makeText(this, "Saved", Toast.LENGTH_SHORT).show();
            } catch (Exception e) {
                Toast.makeText(this, "Save failed: " + e.getMessage(), Toast.LENGTH_LONG).show();
            }
        }
    }

    /** The page sends a file in base64 pieces, then Android asks where to save it. */
    private class Saver {
        @JavascriptInterface
        public void begin() throws IOException {
            saveFile = new File(getCacheDir(), "export.tmp");
            saveStream = new FileOutputStream(saveFile);
        }

        @JavascriptInterface
        public void chunk(String base64) throws IOException {
            saveStream.write(Base64.decode(base64, Base64.DEFAULT));
        }

        @JavascriptInterface
        public void finish(String name, String mime) throws IOException {
            saveStream.close();
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(mime);
                i.putExtra(Intent.EXTRA_TITLE, name);
                startActivityForResult(i, SAVE);
            });
        }
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("(function(){return window.anoraHandleBack ? window.anoraHandleBack() : false})()", value -> {
            if (!"true".equals(value)) {
                new AlertDialog.Builder(MainActivity.this)
                        .setMessage("Close Anora 3D?")
                        .setPositiveButton("Close", (d, w) -> finish())
                        .setNegativeButton("Stay", null)
                        .show();
            }
        });
    }

    @Override protected void onPause() { super.onPause(); web.onPause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); }
}

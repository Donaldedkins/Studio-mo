package com.studio.m0;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Keeps a render alive while Anora is in the background: a foreground service with a progress notification, and
 * (when the user allows "display over other apps") a small draggable monitor with Cancel. Long-pressing the
 * monitor's X hides it; the render keeps going until Cancel is pressed.
 */
public class RenderService extends Service {
    static final String ACTION_CANCEL = "com.studio.m0.RENDER_CANCEL";
    private static final String CHANNEL = "anora_render", DONE_CHANNEL = "anora_render_done";
    private static final int ID = 4101, DONE_ID = 4102;

    private static volatile boolean cancelRequested, active, background, overlayHidden;
    private static volatile int done, total;
    private static volatile String left = "";
    private static RenderService instance;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    private WindowManager windowManager;
    private View overlay;
    private TextView overlayText;
    private WindowManager.LayoutParams overlayParams;
    private PowerManager.WakeLock wakeLock;

    static boolean isCancelRequested() { return cancelRequested; }
    static boolean isActive() { return active; }

    static void start(Context context, int totalFrames) {
        cancelRequested = false; active = true; overlayHidden = false; done = 0; total = totalFrames; left = "";
        Intent intent = new Intent(context, RenderService.class);
        if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent); else context.startService(intent);
    }

    static void progress(int doneFrames, int totalFrames, String remaining) {
        done = doneFrames; total = totalFrames; left = remaining == null ? "" : remaining;
        MAIN.post(() -> { if (instance != null) instance.refresh(); });
    }

    /** Called from the activity when it leaves or enters the foreground. */
    static void setBackground(boolean inBackground) {
        background = inBackground;
        MAIN.post(() -> { if (instance != null) instance.refresh(); });
    }

    static void finish(Context context, boolean ok, String message) {
        active = false;
        Context app = context.getApplicationContext();
        MAIN.post(() -> {
            if (instance != null) instance.stopSelf();
            NotificationManager nm = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            createChannels(app, nm);
            Intent open = new Intent(app, MainActivity.class)
                    .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP)
                    .putExtra("anora_render_done", true);
            PendingIntent tap = PendingIntent.getActivity(app, 1, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(app, DONE_CHANNEL) : new Notification.Builder(app);
            b.setSmallIcon(android.R.drawable.stat_sys_download_done)
                    .setContentTitle(ok ? "Render finished" : "Render stopped")
                    .setContentText(message == null || message.isEmpty() ? (ok ? "Tap to preview your render" : "Tap to open Anora") : message)
                    .setContentIntent(tap).setAutoCancel(true);
            nm.notify(DONE_ID, b.build());
        });
    }

    private static void createChannels(Context context, NotificationManager nm) {
        if (Build.VERSION.SDK_INT < 26) return;
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Render progress", NotificationManager.IMPORTANCE_LOW));
        nm.createNotificationChannel(new NotificationChannel(DONE_CHANNEL, "Render finished", NotificationManager.IMPORTANCE_DEFAULT));
    }

    @Override public void onCreate() {
        super.onCreate();
        instance = this;
        windowManager = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "anora:render");
            wakeLock.acquire(6 * 60 * 60 * 1000L);
        }
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_CANCEL.equals(intent.getAction())) cancelRequested = true;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) createChannels(this, nm);
        Notification n = build();
        if (Build.VERSION.SDK_INT >= 29) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        else startForeground(ID, n);
        refresh();
        return START_NOT_STICKY;
    }

    private Notification build() {
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent tap = PendingIntent.getActivity(this, 2, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Intent cancel = new Intent(this, RenderService.class).setAction(ACTION_CANCEL);
        PendingIntent stop = PendingIntent.getService(this, 3, cancel, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String text = cancelRequested ? "Cancelling…" : (total > 0 ? "Frame " + done + " of " + total + (left.isEmpty() ? "" : " · " + left + " left") : "Preparing…");
        b.setSmallIcon(android.R.drawable.stat_sys_download).setContentTitle("Anora is rendering").setContentText(text)
                .setOngoing(true).setOnlyAlertOnce(true).setContentIntent(tap).setProgress(Math.max(total, 1), Math.min(done, Math.max(total, 1)), total <= 0)
                .addAction(new Notification.Action.Builder(Icon.createWithResource(this, android.R.drawable.ic_menu_close_clear_cancel), "Cancel render", stop).build());
        return b.build();
    }

    private void refresh() {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null && active) nm.notify(ID, build());
        boolean wantOverlay = active && background && !overlayHidden && canOverlay(this);
        if (wantOverlay) showOverlay(); else hideOverlay();
        if (overlayText != null) overlayText.setText(cancelRequested ? "Cancelling…" : (done + "/" + total + (left.isEmpty() ? "" : " · " + left)));
    }

    static boolean canOverlay(Context context) {
        return Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(context);
    }

    private void showOverlay() {
        if (overlay != null || windowManager == null) return;
        try {
            LinearLayout box = new LinearLayout(this);
            box.setOrientation(LinearLayout.HORIZONTAL);
            box.setGravity(Gravity.CENTER_VERTICAL);
            int pad = (int) (8 * getResources().getDisplayMetrics().density);
            box.setPadding(pad, pad / 2, pad / 2, pad / 2);
            GradientDrawable bg = new GradientDrawable();
            bg.setColor(Color.parseColor("#E6141920")); bg.setCornerRadius(pad * 2); bg.setStroke(2, Color.parseColor("#B4F06A"));
            box.setBackground(bg);
            TextView title = new TextView(this);
            title.setText("Anora "); title.setTextColor(Color.parseColor("#B4F06A")); title.setTextSize(12);
            overlayText = new TextView(this);
            overlayText.setTextColor(Color.WHITE); overlayText.setTextSize(12);
            Button cancel = new Button(this);
            cancel.setText("Cancel"); cancel.setTextSize(10); cancel.setMinWidth(0); cancel.setMinimumWidth(0); cancel.setPadding(pad, 0, pad, 0);
            cancel.setOnClickListener(v -> { cancelRequested = true; refresh(); });
            TextView close = new TextView(this);
            close.setText("  ✕"); close.setTextColor(Color.parseColor("#8290A2")); close.setTextSize(14); close.setPadding(pad, 0, pad, 0);
            close.setOnLongClickListener(v -> { overlayHidden = true; hideOverlay(); return true; });   // hides the monitor only; the render keeps going
            box.addView(title); box.addView(overlayText); box.addView(cancel); box.addView(close);

            int type = Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE;
            overlayParams = new WindowManager.LayoutParams(WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT, type,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS, PixelFormat.TRANSLUCENT);
            overlayParams.gravity = Gravity.TOP | Gravity.START;
            overlayParams.x = pad * 2; overlayParams.y = pad * 6;
            box.setOnTouchListener(new View.OnTouchListener() {
                private float downX, downY; private int startX, startY;
                @Override public boolean onTouch(View v, MotionEvent e) {
                    switch (e.getActionMasked()) {
                        case MotionEvent.ACTION_DOWN: downX = e.getRawX(); downY = e.getRawY(); startX = overlayParams.x; startY = overlayParams.y; return true;
                        case MotionEvent.ACTION_MOVE:
                            overlayParams.x = startX + (int) (e.getRawX() - downX); overlayParams.y = startY + (int) (e.getRawY() - downY);
                            if (overlay != null) windowManager.updateViewLayout(overlay, overlayParams);
                            return true;
                        default: return false;
                    }
                }
            });
            overlay = box;
            windowManager.addView(overlay, overlayParams);
        } catch (RuntimeException e) {
            overlay = null; overlayText = null;   // no overlay permission or the window was refused; the notification still works
        }
    }

    private void hideOverlay() {
        if (overlay == null || windowManager == null) return;
        try { windowManager.removeView(overlay); } catch (RuntimeException ignored) { }
        overlay = null; overlayText = null;
    }

    @Override public void onDestroy() {
        hideOverlay();
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        instance = null;
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}

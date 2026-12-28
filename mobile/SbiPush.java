package dz.benouatas.sbi;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.net.Uri;
import android.content.Context;
import android.os.Build;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;

@CapacitorPlugin(name="SbiPush", permissions={
    @Permission(alias="alerts",strings={"android.permission.POST_NOTIFICATIONS"})
})
public class SbiPush extends Plugin {
    private static final int UPDATE_ID = 102;
    private static final String UPDATE_CHANNEL = "sbi_app_updates";

    // Independent from operations: Android can launch the download even if SBI has exited.
    @PluginMethod public void notifyUpdate(PluginCall call) {
        JSObject result = new JSObject();
        result.put("handled", false);
        Context ctx = getContext();
        NotificationManager manager = ctx.getSystemService(NotificationManager.class);
        String version = call.getString("version", "");
        if (version.isEmpty()) {
            manager.cancel(UPDATE_ID);
            call.resolve(result);
            return;
        }
        if (!version.matches("[0-9]{1,6}\\.[0-9]{1,6}\\.[0-9]{1,6}")) {
            call.reject("Invalid version");
            return;
        }
        // Never forward a caller-provided URL to Android.
        String url = "https://github.com/hichemdooor-dot/chariots-elevateurs/releases/download/android-v"
                + version + "/SBI-Android-" + version + "-preview.apk";
        android.content.SharedPreferences prefs = ctx.getSharedPreferences("sbi_push", 0);
        if (Build.VERSION.SDK_INT < 26 || !url.equals(call.getString("url", ""))
                || prefs.getString("uid", "").isEmpty() || !manager.areNotificationsEnabled()
                || (Build.VERSION.SDK_INT >= 33 && getPermissionState("alerts") != PermissionState.GRANTED)) {
            call.resolve(result);
            return;
        }
        try {
            manager.createNotificationChannel(new NotificationChannel(UPDATE_CHANNEL,
                    "Mises à jour de SBI", NotificationManager.IMPORTANCE_DEFAULT));
            if (manager.getNotificationChannel(UPDATE_CHANNEL).getImportance() == NotificationManager.IMPORTANCE_NONE) {
                call.resolve(result);
                return;
            }
            if (!version.equals(prefs.getString("notified_version", ""))) {
                Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse(url))
                        .addCategory(Intent.CATEGORY_BROWSABLE);
                PendingIntent download = PendingIntent.getActivity(ctx, UPDATE_ID, open, PendingIntent.FLAG_IMMUTABLE);
                String notes = call.getString("notes", "");
                String action = "Appuyez pour télécharger la mise à jour";
                String body = notes.isEmpty() ? action : "Nouveautés\n" + notes + "\n\n" + action;
                Notification update = new Notification.Builder(ctx, UPDATE_CHANNEL)
                        .setSmallIcon(android.R.drawable.ic_dialog_info)
                        .setContentTitle("SBI " + version + " disponible")
                        .setContentText(action)
                        .setStyle(new Notification.BigTextStyle().bigText(body))
                        .setVisibility(Notification.VISIBILITY_PRIVATE)
                        .setContentIntent(download).setAutoCancel(true).build();
                manager.notify(UPDATE_ID, update);
                prefs.edit().putString("notified_version", version).apply();
            }
            result.put("handled", true);
        } catch (SecurityException denied) { /* Use the existing in-app prompt instead. */ }
        call.resolve(result);
    }

    @PluginMethod public void subscribe(PluginCall call) {
        if (FirebaseApp.getApps(getContext()).isEmpty()) { call.reject("configuration"); return; }
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("alerts") != PermissionState.GRANTED) {
            requestPermissionForAlias("alerts", call, "afterPermission");
        } else afterPermission(call);
    }
    @PermissionCallback private void afterPermission(PluginCall call) {
        Context ctx = getContext();
        if (!ctx.getSystemService(NotificationManager.class).areNotificationsEnabled()) {
            call.reject("permission"); return;
        }
        FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
            if (!task.isSuccessful()) { call.reject("registration"); return; }
            JSObject result = new JSObject();
            result.put("token",task.getResult());
            call.resolve(result);
        });
    }
    @PluginMethod public void bind(PluginCall call) {
        String uid = call.getString("uid","");
        getContext().getSharedPreferences("sbi_push",0).edit().putString("uid",uid).apply();
        if (uid.isEmpty()) getContext().getSystemService(NotificationManager.class).cancelAll();
        call.resolve();
    }
}

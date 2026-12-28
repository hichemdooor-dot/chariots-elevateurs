package dz.benouatas.sbi;

import android.app.NotificationManager;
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

package dz.benouatas.sbi;

import android.app.*;
import android.content.Intent;
import com.google.firebase.messaging.*;

public class SbiMessagingService extends FirebaseMessagingService {
    @Override public void onMessageReceived(RemoteMessage msg) {
        String uid = getSharedPreferences("sbi_push",0).getString("uid","");
        if (uid.isEmpty() || !uid.equals(msg.getData().get("uid"))) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (!manager.areNotificationsEnabled()) return;
        String channel = "sbi_operations";
        manager.createNotificationChannel(new NotificationChannel(channel,"Activité SBI",NotificationManager.IMPORTANCE_DEFAULT));
        Intent open = new Intent(this,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap = PendingIntent.getActivity(this,0,open,PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        String body = "blocked".equals(msg.getData().get("kind")) ?
            "Machine bloquée ou non conforme" : "Mise à jour de livraison";
        try {
            manager.notify(101,new Notification.Builder(this,channel)
                .setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("SBI")
                .setContentText(body).setVisibility(Notification.VISIBILITY_PRIVATE)
                .setContentIntent(tap).setAutoCancel(true).build());
        } catch (SecurityException denied) { /* Permission revoked during delivery. */ }
    }
}

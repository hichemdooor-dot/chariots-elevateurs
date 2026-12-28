package dz.benouatas.sbi;

import android.app.*;
import android.content.Intent;
import com.google.firebase.messaging.*;

public class SbiMessagingService extends FirebaseMessagingService {
    @Override public void onMessageReceived(RemoteMessage msg) {
        String uid = getSharedPreferences("sbi_push",0).getString("uid","");
        String recipient = msg.getData().get("recipient");
        if (uid.isEmpty() || !uid.equals(recipient == null ? msg.getData().get("uid") : recipient)) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (!manager.areNotificationsEnabled()) return;
        String channel = "sbi_operations";
        manager.createNotificationChannel(new NotificationChannel(channel,"Activité SBI",NotificationManager.IMPORTANCE_DEFAULT));
        Intent open = new Intent(this,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap = PendingIntent.getActivity(this,0,open,PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        String body;
        switch (String.valueOf(msg.getData().get("kind"))) {
            case "blocked": body = "Machine bloquée ou non conforme"; break;
            case "delivery": body = "Mise à jour de livraison"; break;
            case "machine": body = "Nouvelle machine ajoutée au parc"; break;
            case "showroom": body = "Nouveau transfert vers un showroom"; break;
            case "reminder": body = "Rappel de livraison dans 24 h"; break;
            case "apk": body = "Nouvelle mise à jour Android disponible"; break;
            default: return;
        }
        try {
            manager.notify(101,new Notification.Builder(this,channel)
                .setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("SBI")
                .setContentText(body).setVisibility(Notification.VISIBILITY_PRIVATE)
                .setContentIntent(tap).setAutoCancel(true).build());
        } catch (SecurityException denied) { /* Permission revoked during delivery. */ }
    }
}

package dz.benouatas.sbi;

import android.content.*;
import android.content.pm.PackageManager;
import android.os.*;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.cert.CertificateFactory;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;

@CapacitorPlugin(name="SbiWeb")
public class SbiWeb extends Plugin {
    private static final java.util.concurrent.ExecutorService worker = Executors.newSingleThreadExecutor();
    private static SharedPreferences prefs;
    private static File root;
    private static String runtime;
    private static volatile int base, active, trial;
    private static final Handler timer = new Handler(Looper.getMainLooper());

    // Select a complete directory before Capacitor starts. A process death during
    // probation leaves "trial" set and the last confirmed directory untouched.
    static synchronized String start(Context ctx) {
        if (prefs == null) {
            try {
                base = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(),0).versionCode - 1;
                try (InputStream in = ctx.getAssets().open("sbi-runtime")) {
                    runtime = new String(WebBundle.read(in,64),StandardCharsets.UTF_8);
                }
                root = new File(ctx.getNoBackupFilesDir(),"sbi-web");
                prefs = ctx.getSharedPreferences("sbi-web",Context.MODE_PRIVATE);
                if (prefs.getInt("base",0) != base || !runtime.equals(prefs.getString("runtime","")))
                    prefs.edit().clear().putInt("base",base).putString("runtime",runtime).commit();
                int failed = prefs.getInt("trial",0);
                if (failed != 0) prefs.edit().remove("trial").putInt("failed",failed).commit();
                active = prefs.getInt("active",base);
                if (!valid(active)) active = base;
            } catch (Exception unavailable) { prefs = null; return null; }
        }
        int pending = prefs.getInt("pending",0);
        if (trial == 0 && pending > active && valid(pending) &&
            prefs.edit().remove("pending").putInt("trial",pending).commit()) trial = pending;
        int selected = trial == 0 ? active : trial;
        return selected == base ? null : new File(root,"v"+selected).getAbsolutePath();
    }

    private static boolean valid(int version) {
        return version > base && new File(root,"v"+version+"/index.html").isFile();
    }

    @Override public void load() {
        int version = trial;
        if (version != 0) timer.postDelayed(() -> {
            if (trial != version || getActivity().isDestroyed()) return;
            prefs.edit().remove("trial").putInt("failed",version).commit();
            trial = 0;
            getActivity().recreate();
        }, 45000);
    }

    @PluginMethod public void ready(PluginCall call) {
        timer.post(() -> {
            if (trial != 0 && !getActivity().isDestroyed() &&
                prefs.edit().putInt("active",trial).remove("trial").commit()) {
                active = trial;
                trial = 0;
            }
            call.resolve();
        });
    }

    private boolean restarting;

    @PluginMethod public void restartForUpdate(PluginCall call) {
        timer.post(() -> {
            int pending = prefs == null ? 0 : prefs.getInt("pending",0);
            android.app.Activity activity = getActivity();
            if (restarting || activity == null || activity.isFinishing() || activity.isDestroyed()
                    || trial != 0 || pending <= active || !valid(pending)) {
                call.reject("Aucune mise à jour prête");
                return;
            }
            // MainActivity.onCreate selects the staged bundle and starts the normal rollback timer.
            restarting = true;
            call.resolve();
            activity.recreate();
        });
    }

    @PluginMethod public void stage(PluginCall call) {
        String version = call.getString("version","");
        String hash = call.getString("runtime","");
        worker.execute(() -> {
            try {
                if (prefs == null || !runtime.equals(hash) || !version.matches("0[.]1[.][1-9][0-9]{0,5}")) {
                    result(call,"apk"); return;
                }
                int v = Integer.parseInt(version.substring(4));
                if (v <= active || v == trial) { result(call,"current"); return; }
                if (v <= prefs.getInt("failed",0)) { result(call,"apk"); return; }
                if (prefs.getInt("pending",0) >= v && valid(prefs.getInt("pending",0))) {
                    result(call,"pending"); return;
                }
                if (trial != 0) { result(call,"busy"); return; }
                File[] files = root.listFiles();
                if (files != null) for (File f : files)
                    if (!f.getName().equals("v"+active) && !f.getName().equals("v"+prefs.getInt("pending",0))) erase(f);
                File dir = new File(root,"v"+v);
                if (!dir.mkdirs()) throw new IOException("Cannot stage");
                Context ctx = getContext();
                WebBundle.unpack(download(version), publicKey(ctx), runtime, version, dir);
                copyAssets(ctx,"js/vendor",dir);
                if (!prefs.edit().putInt("pending",v).commit()) throw new IOException("Cannot persist");
                result(call,"pending");
            } catch (Exception failure) { call.reject("Mise à jour différée"); }
        });
    }

    private static void result(PluginCall call,String state) {
        JSObject data = new JSObject();
        data.put("state",state);
        data.put("active",active);
        call.resolve(data);
    }

    private static PublicKey publicKey(Context ctx) throws Exception {
        byte[] certificate = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(),
            PackageManager.GET_SIGNATURES).signatures[0].toByteArray();
        return CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(certificate)).getPublicKey();
    }

    private static byte[] download(String version) throws IOException {
        URL url = new URL("https://github.com/hichemdooor-dot/chariots-elevateurs/releases/download/android-v"+version+"/SBI-Web-"+runtime+".bin");
        for (int i=0;i<4;i++) {
            if (!"https".equals(url.getProtocol()) || !("github.com".equals(url.getHost()) ||
                url.getHost().endsWith(".githubusercontent.com"))) throw new IOException("Invalid origin");
            HttpsURLConnection c = (HttpsURLConnection)url.openConnection();
            try {
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout(12000);
                c.setReadTimeout(30000);
                int status = c.getResponseCode();
                if (status >= 300 && status < 400) { url = new URL(url,c.getHeaderField("Location")); continue; }
                if (status != 200) throw new IOException("Download unavailable");
                try (InputStream in = c.getInputStream()) { return WebBundle.read(in, WebBundle.MAX); }
            } finally { c.disconnect(); }
        }
        throw new IOException("Redirect limit");
    }

    private static void copyAssets(Context ctx,String path,File dir) throws IOException {
        String[] children = ctx.getAssets().list("public/"+path);
        File file = new File(dir,path);
        if (children != null && children.length > 0) {
            file.mkdirs();
            for (String child : children) copyAssets(ctx,path+"/"+child,dir);
        } else try (InputStream in = ctx.getAssets().open("public/"+path);
                    OutputStream out = new FileOutputStream(file)) {
            WebBundle.copy(in,out,64*1024*1024);
        }
    }

    private static void erase(File f) {
        File[] children = f.listFiles();
        if (children != null) for (File child : children) erase(child);
        f.delete();
    }
}

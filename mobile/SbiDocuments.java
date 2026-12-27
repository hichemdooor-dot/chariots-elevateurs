package dz.benouatas.sbi;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.print.PrintManager;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;
import java.util.Locale;
import java.util.HashMap;

@CapacitorPlugin(name = "SbiDocuments")
public class SbiDocuments extends Plugin {
    private static final HashMap<String,String> TYPES = new HashMap<>();
    static {
        TYPES.put("pdf", "application/pdf");
        TYPES.put("csv", "text/csv");
        TYPES.put("png", "image/png");
        TYPES.put("xls", "application/vnd.ms-excel");
        TYPES.put("json", "application/json");
        TYPES.put("xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    }

    @PluginMethod
    public void print(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                PrintManager manager = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                manager.print("SBI", bridge.getWebView().createPrintDocumentAdapter("SBI"), null);
                call.resolve();
            } catch (Exception e) { call.reject("Print unavailable", e); }
        });
    }

    @PluginMethod
    public void save(PluginCall call) {
        String name = call.getString("name", "");
        String type = TYPES.get(name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT));
        if (type == null || name.contains("/") || name.contains("\\") || name.length() > 200
            || call.getString("data", "").length() > 32 * 1024 * 1024) {
            call.reject("Invalid document");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(type).putExtra(Intent.EXTRA_TITLE, name);
        try { startActivityForResult(call, intent, "writeDocument"); }
        catch (Exception e) { call.reject("No file picker", e); }
    }

    @ActivityCallback
    private void writeDocument(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent choice = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || choice == null || choice.getData() == null) {
            call.resolve();
            return;
        }
        bridge.execute(() -> {
            try (OutputStream output = getContext().getContentResolver().openOutputStream(choice.getData(), "w")) {
                output.write(Base64.decode(call.getString("data"), Base64.DEFAULT));
            } catch (Exception e) {
                call.reject("Save failed", e);
                return;
            }
            call.resolve();
        });
    }
}

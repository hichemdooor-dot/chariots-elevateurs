package dz.benouatas.sbi;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.zip.*;

final class WebBundle {
    static final int MAX = 16 * 1024 * 1024 + 4096;
    static byte[] read(InputStream in, int limit) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        copy(in, bytes, limit);
        return bytes.toByteArray();
    }
    static int copy(InputStream in, OutputStream out, int limit) throws IOException {
        byte[] buffer = new byte[16384];
        int total = 0;
        for (int n; (n = in.read(buffer)) != -1;) {
            if (n > limit - total) throw new IOException("Size limit");
            out.write(buffer, 0, n);
            total += n;
        }
        return total;
    }

    static void unpack(byte[] bytes, PublicKey key, String runtime, String version, File dir) throws Exception {
        DataInputStream in = new DataInputStream(new ByteArrayInputStream(bytes));
        int n = in.readInt();
        if (n < 1 || n > 2048 || bytes.length > MAX) throw new IOException("Bad envelope");
        byte[] signature = new byte[n];
        in.readFully(signature);
        Signature verifier = Signature.getInstance("SHA256with" + ("EC".equals(key.getAlgorithm()) ? "ECDSA" : "RSA"));
        verifier.initVerify(key);
        verifier.update("dz.benouatas.sbi.preview/web/1\n".getBytes(StandardCharsets.UTF_8));
        verifier.update(bytes, 4+n, bytes.length-4-n);
        if (!verifier.verify(signature)) throw new SignatureException();
        try (ZipInputStream zip = new ZipInputStream(in)) {
            ZipEntry first = zip.getNextEntry();
            if (first == null || !"sbi-release".equals(first.getName()) ||
                !("SBI-WEB-1/"+runtime+"/"+version).equals(new String(read(zip, 128), StandardCharsets.UTF_8)))
                throw new IOException("Incompatible release");
            int remaining = 64*1024*1024, count = 0;
            for (ZipEntry e; (e = zip.getNextEntry()) != null;) {
                String name = e.getName();
                File file = new File(dir, name);
                if (++count > 3000 || name.startsWith("/") || name.contains("\\") || name.startsWith("js/vendor/") ||
                    !file.getCanonicalPath().equals(dir.getCanonicalPath()+"/"+name)) throw new IOException("Unsafe entry");
                file.getParentFile().mkdirs();
                if (!file.createNewFile()) throw new IOException("Duplicate entry");
                try (OutputStream out = new FileOutputStream(file)) {
                    remaining -= copy(zip, out, remaining);
                }
            }
        }
        for (String path : new String[]{"index.html","dashboard.html","js/app.js","js/android.js"})
            if (new File(dir,path).length() == 0) throw new IOException("Incomplete release");
    }
}

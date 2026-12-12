package com.superapp.demo;

import android.content.Context;
import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * Reads Lynx bundles: over http(s) for mini-apps, which are deployed on their
 * own, and from the APK's assets for the shell, which ships inside it.
 *
 * Every bundle fetched over the network is also kept on the device. When the
 * network fails, the kept copy is used, so mini-apps opened before keep
 * working offline; the next successful fetch replaces it.
 */
final class BundleSource {
    interface Result {
        void done(byte[] bytes, Throwable error);
    }

    private static final String TAG = "SuperApp";
    private final Context context;
    private final ExecutorService executor = Executors.newCachedThreadPool();
    // Short connect timeout: an unreachable server should fall back to the
    // kept copy quickly instead of leaving a blank screen.
    private final OkHttpClient http = new OkHttpClient.Builder()
            .connectTimeout(3, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .build();
    private final File cacheFolder;
    private final Object cacheLock = new Object();

    BundleSource(Context context) {
        this.context = context.getApplicationContext();
        // In files, not cache: Android may clear the cache folder when space is low.
        this.cacheFolder = new File(this.context.getFilesDir(), "bundles");
    }

    /** Never blocks the caller: `result` is called from a background thread. */
    void load(String location, Result result) {
        executor.execute(() -> {
            try {
                result.done(read(location), null);
            } catch (Throwable error) {
                result.done(null, error);
            }
        });
    }

    private byte[] read(String location) throws IOException {
        if (location.startsWith("http://") || location.startsWith("https://")) {
            try {
                byte[] bytes = fetch(location);
                keep(location, bytes);
                return bytes;
            } catch (IOException error) {
                byte[] kept = kept(location);
                if (kept == null) {
                    throw error;
                }
                Log.w(TAG, "Offline: using the copy kept on the device for " + location);
                return kept;
            }
        }
        try (InputStream in = context.getAssets().open(location)) {
            return Streams.readAll(in);
        }
    }

    private byte[] fetch(String location) throws IOException {
        Request request = new Request.Builder().url(location).build();
        try (Response response = http.newCall(request).execute()) {
            ResponseBody body = response.body();
            if (!response.isSuccessful() || body == null) {
                throw new IOException(location + " answered " + response.code());
            }
            return body.bytes();
        }
    }

    private void keep(String location, byte[] bytes) {
        synchronized (cacheLock) {
            if (!cacheFolder.isDirectory() && !cacheFolder.mkdirs()) {
                return;
            }
            File file = new File(cacheFolder, Hashing.sha256(location));
            File temp = new File(cacheFolder, file.getName() + ".tmp");
            try (FileOutputStream out = new FileOutputStream(temp)) {
                out.write(bytes);
            } catch (IOException error) {
                Log.w(TAG, "Could not keep " + location, error);
                temp.delete();
                return;
            }
            if (!temp.renameTo(file)) {
                temp.delete();
            }
        }
    }

    private byte[] kept(String location) {
        synchronized (cacheLock) {
            File file = new File(cacheFolder, Hashing.sha256(location));
            if (!file.exists()) {
                return null;
            }
            try {
                return Files.readAllBytes(file.toPath());
            } catch (IOException error) {
                return null;
            }
        }
    }
}

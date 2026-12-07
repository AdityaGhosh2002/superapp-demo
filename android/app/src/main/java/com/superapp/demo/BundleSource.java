package com.superapp.demo;

import android.content.Context;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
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
 */
final class BundleSource {
    interface Result {
        void done(byte[] bytes, Throwable error);
    }

    private final Context context;
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final OkHttpClient http = new OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .build();

    BundleSource(Context context) {
        this.context = context.getApplicationContext();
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
            Request request = new Request.Builder().url(location).build();
            try (Response response = http.newCall(request).execute()) {
                ResponseBody body = response.body();
                if (!response.isSuccessful() || body == null) {
                    throw new IOException(location + " answered " + response.code());
                }
                return body.bytes();
            }
        }
        try (InputStream in = context.getAssets().open(location);
                ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int length;
            while ((length = in.read(buffer)) != -1) {
                out.write(buffer, 0, length);
            }
            return out.toByteArray();
        }
    }
}

package com.superapp.demo;

import android.content.Context;
import android.util.Log;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

import okhttp3.Call;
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
 *
 * Limits, so a bad server or a long-running app cannot exhaust the device:
 * - A bundle may be at most {@link #MAX_BUNDLE_BYTES}; bigger answers are
 *   refused while they stream in, never read whole first.
 * - Only answers that look like a bundle are kept: 2xx, not empty, not an
 *   HTML error page. A bad answer never replaces a good kept copy.
 * - Kept copies are capped at {@link #MAX_KEPT_BYTES} and {@link #MAX_KEPT_FILES};
 *   the least recently used go first (old ?v= versions age out this way).
 * - At most {@link #THREADS} downloads run at once, and concurrent requests
 *   for the same URL share one download. At most {@link #MAX_QUEUED_LOADS}
 *   more wait; past that a load fails at once instead of queueing without end.
 *
 * Digests: a URL with sha256=<hex> (lynx-superapp adds it from the signed
 * mini-app list) must deliver exactly those bytes. A bundle that does not
 * match is never run and never kept, and a kept copy is checked again
 * before it is used.
 *
 * The kept copy is used only when the server cannot be reached or fails
 * (network errors, timeouts, 5xx). An answer that says the bundle is gone or
 * not allowed (401, 403, 404, 410) is final: a withdrawn mini-app does not
 * keep running from the device.
 *
 * Preloading ({@link #preload}): lynx-superapp asks for the bundles of
 * mini-apps marked preload as soon as it has the mini-app list, so they open
 * offline without having been opened. A preload is an ordinary load whose
 * bytes are only kept, with the same checks; a URL already kept with a
 * matching digest is skipped. Preloads run one at a time, so they never take
 * more than one download slot from bundles the user is waiting for.
 *
 * Preloaded bundles are pinned: when the cache is over its caps, unpinned
 * copies go first, so a preloaded mini-app stays available offline. One pin
 * per bundle URL without its query, so preloading a new version of a
 * mini-app moves the pin off the old one. Pins outlive the process
 * (files/bundle-pins.properties); a 401/403/404/410 drops the pin too.
 */
final class BundleSource {
    interface Result {
        void done(byte[] bytes, Throwable error);
    }

    static final int MAX_BUNDLE_BYTES = 20 * 1024 * 1024;
    static final long MAX_KEPT_BYTES = 100L * 1024 * 1024;
    static final int MAX_KEPT_FILES = 64;
    static final int THREADS = 4;
    /** Loads waiting for a download slot; more fail at once. */
    static final int MAX_QUEUED_LOADS = 64;
    /** More than the registry may list, so one list never overflows the queue. */
    static final int MAX_QUEUED_PRELOADS = 256;

    private static volatile BundleSource active;

    /** The fetcher of the running activity, for the SuperAppBundles module. */
    static BundleSource active() {
        return active;
    }

    private static final String TAG = "SuperApp";
    private final Context context;
    private final ThreadPoolExecutor executor = new ThreadPoolExecutor(
            THREADS, THREADS, 30, TimeUnit.SECONDS, new LinkedBlockingQueue<>(MAX_QUEUED_LOADS));
    // Short connect timeout: an unreachable server should fall back to the
    // kept copy quickly instead of leaving a blank screen.
    private final OkHttpClient http = new OkHttpClient.Builder()
            .connectTimeout(3, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .callTimeout(60, TimeUnit.SECONDS)
            .build();
    private final File cacheFolder;
    private final File pinsFile;
    /** Bundle URL without its query -> name of the kept file. Guarded by cacheLock. */
    private final Properties pins = new Properties();
    private final Object cacheLock = new Object();
    /** Requests waiting on a download already running, by URL. */
    private final Map<String, List<Result>> waiting = new HashMap<>();
    private final List<Call> calls = new ArrayList<>();
    private final ThreadPoolExecutor preloads = new ThreadPoolExecutor(
            1, 1, 30, TimeUnit.SECONDS, new LinkedBlockingQueue<>(MAX_QUEUED_PRELOADS));
    private volatile boolean shutDown;

    BundleSource(Context context) {
        this.context = context.getApplicationContext();
        // In files, not cache: Android may clear the cache folder when space is low.
        this.cacheFolder = new File(this.context.getFilesDir(), "bundles");
        this.pinsFile = new File(this.context.getFilesDir(), "bundle-pins.properties");
        loadPins();
        executor.allowCoreThreadTimeOut(true);
        preloads.allowCoreThreadTimeOut(true);
        active = this;
    }

    /**
     * Fetches and keeps a mini-app bundle in the background without running
     * it. Returns null once queued, or why it was refused.
     */
    String preload(String location) {
        if (location == null
                || !(location.startsWith("http://") || location.startsWith("https://"))) {
            return "only http(s) bundle URLs can be preloaded";
        }
        if (shutDown) {
            return "the app is closing";
        }
        pin(location);
        try {
            preloads.execute(() -> preloadNow(location));
            return null;
        } catch (RejectedExecutionException rejected) {
            return "too many preloads waiting";
        }
    }

    private void preloadNow(String location) {
        if (shutDown) {
            return;
        }
        byte[] kept = kept(location);
        if (kept != null && matches(kept, expectedDigest(location))) {
            return;
        }
        CountDownLatch done = new CountDownLatch(1);
        load(location, (bytes, error) -> {
            if (error != null) {
                Log.w(TAG, "Could not preload " + location + ": " + error.getMessage());
            } else {
                Log.i(TAG, "Preloaded " + location);
            }
            done.countDown();
        });
        try {
            // One at a time; shutdown interrupts the wait.
            done.await(90, TimeUnit.SECONDS);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        }
    }

    /** Never blocks the caller: `result` is called from a background thread, never after shutdown. */
    void load(String location, Result result) {
        synchronized (waiting) {
            List<Result> others = waiting.get(location);
            if (others != null) {
                others.add(result);
                return;
            }
            List<Result> mine = new ArrayList<>();
            mine.add(result);
            waiting.put(location, mine);
        }
        try {
            executor.execute(() -> {
                byte[] bytes = null;
                Throwable error = null;
                try {
                    bytes = read(location);
                } catch (Throwable failure) {
                    error = failure;
                }
                finish(location, bytes, error);
            });
        } catch (RejectedExecutionException rejected) {
            finish(location, null, rejected);
        }
    }

    /** Cancels downloads and stops calling back. Called when the activity is destroyed. */
    void shutdown() {
        shutDown = true;
        if (active == this) {
            active = null;
        }
        preloads.shutdownNow();
        executor.shutdownNow();
        synchronized (calls) {
            for (Call call : calls) {
                call.cancel();
            }
            calls.clear();
        }
        synchronized (waiting) {
            waiting.clear();
        }
    }

    private void finish(String location, byte[] bytes, Throwable error) {
        List<Result> results;
        synchronized (waiting) {
            results = waiting.remove(location);
        }
        if (results == null || shutDown) {
            return;
        }
        for (Result result : results) {
            result.done(bytes, error);
        }
    }

    private byte[] read(String location) throws IOException {
        if (location.startsWith("http://") || location.startsWith("https://")) {
            String expected = expectedDigest(location);
            try {
                byte[] bytes = fetch(location);
                if (!matches(bytes, expected)) {
                    // Changed on the way or on the server: not run, not kept.
                    // A copy kept earlier was checked, so it may still be used.
                    throw new IOException(location + " does not match its digest");
                }
                keep(location, bytes);
                return bytes;
            } catch (FinalAnswer refused) {
                // The server says no: do not fall back to an old copy.
                forget(location);
                throw refused;
            } catch (IOException error) {
                byte[] kept = kept(location);
                if (kept == null || !matches(kept, expected)) {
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

    /** The sha256=<hex> parameter of a URL, lower-cased, or null. */
    static String expectedDigest(String location) {
        int query = location.indexOf('?');
        if (query == -1) {
            return null;
        }
        int end = location.indexOf('#', query);
        String params = location.substring(query + 1, end == -1 ? location.length() : end);
        for (String param : params.split("&")) {
            if (param.startsWith("sha256=")) {
                String hex = param.substring("sha256=".length()).toLowerCase();
                return hex.matches("[0-9a-f]{64}") ? hex : "invalid";
            }
        }
        return null;
    }

    private static boolean matches(byte[] bytes, String expected) {
        return expected == null || expected.equals(Hashing.sha256(bytes));
    }

    /** An answer that must not be replaced by the kept copy. */
    static final class FinalAnswer extends IOException {
        FinalAnswer(String message) {
            super(message);
        }
    }

    private byte[] fetch(String location) throws IOException {
        Request request = new Request.Builder().url(location).build();
        Call call = http.newCall(request);
        synchronized (calls) {
            if (shutDown) {
                throw new IOException("Shutting down");
            }
            calls.add(call);
        }
        try (Response response = call.execute()) {
            int code = response.code();
            if (code == 401 || code == 403 || code == 404 || code == 410) {
                throw new FinalAnswer(location + " answered " + code);
            }
            ResponseBody body = response.body();
            if (!response.isSuccessful() || body == null) {
                throw new IOException(location + " answered " + code);
            }
            String type = response.header("Content-Type", "");
            if (type != null && type.toLowerCase().startsWith("text/html")) {
                // A captive portal or an error page, not a bundle.
                throw new IOException(location + " answered with an HTML page");
            }
            if (body.contentLength() > MAX_BUNDLE_BYTES) {
                throw new FinalAnswer(location + " is larger than " + MAX_BUNDLE_BYTES + " bytes");
            }
            byte[] bytes = readLimited(body.byteStream(), location);
            if (bytes.length == 0) {
                throw new IOException(location + " answered with an empty body");
            }
            return bytes;
        } finally {
            synchronized (calls) {
                calls.remove(call);
            }
        }
    }

    private static byte[] readLimited(InputStream in, String location) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[64 * 1024];
        int total = 0;
        int read;
        while ((read = in.read(buffer)) != -1) {
            total += read;
            if (total > MAX_BUNDLE_BYTES) {
                throw new FinalAnswer(location + " is larger than " + MAX_BUNDLE_BYTES + " bytes");
            }
            out.write(buffer, 0, read);
        }
        return out.toByteArray();
    }

    private File fileFor(String location) {
        return new File(cacheFolder, Hashing.sha256(location));
    }

    private void keep(String location, byte[] bytes) {
        synchronized (cacheLock) {
            if (!cacheFolder.isDirectory() && !cacheFolder.mkdirs()) {
                return;
            }
            File file = fileFor(location);
            File temp = new File(cacheFolder, file.getName() + ".tmp");
            try (FileOutputStream out = new FileOutputStream(temp)) {
                out.write(bytes);
                out.getFD().sync();
            } catch (IOException error) {
                Log.w(TAG, "Could not keep " + location, error);
                temp.delete();
                return;
            }
            try {
                // Replaces the old copy in one step: it is either the old or the new bundle.
                Files.move(temp.toPath(), file.toPath(),
                        StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (IOException error) {
                Log.w(TAG, "Could not replace the kept copy of " + location, error);
                temp.delete();
                return;
            }
            trim();
        }
    }

    private byte[] kept(String location) {
        synchronized (cacheLock) {
            File file = fileFor(location);
            if (!file.exists()) {
                return null;
            }
            try {
                byte[] bytes = Files.readAllBytes(file.toPath());
                // Used just now: last in line for eviction.
                file.setLastModified(System.currentTimeMillis());
                return bytes;
            } catch (IOException error) {
                return null;
            }
        }
    }

    private void forget(String location) {
        synchronized (cacheLock) {
            File file = fileFor(location);
            file.delete();
            if (pins.values().remove(file.getName())) {
                savePins();
            }
        }
    }

    /** The URL without query or fragment: one pin per mini-app bundle, whatever its version. */
    static String pinKey(String location) {
        int cut = location.length();
        int query = location.indexOf('?');
        int hash = location.indexOf('#');
        if (query != -1) cut = Math.min(cut, query);
        if (hash != -1) cut = Math.min(cut, hash);
        return location.substring(0, cut);
    }

    private void pin(String location) {
        synchronized (cacheLock) {
            String name = fileFor(location).getName();
            if (!name.equals(pins.getProperty(pinKey(location)))) {
                pins.setProperty(pinKey(location), name);
                savePins();
            }
        }
    }

    private void loadPins() {
        synchronized (cacheLock) {
            if (!pinsFile.exists()) {
                return;
            }
            try (FileInputStream in = new FileInputStream(pinsFile)) {
                pins.load(in);
            } catch (IOException | IllegalArgumentException error) {
                // Only a preference for what to keep: start without pins.
                Log.w(TAG, "Could not read the bundle pins", error);
                pins.clear();
            }
        }
    }

    /** Call with cacheLock held. Written to a temporary file, then swapped in. */
    private void savePins() {
        File temp = new File(pinsFile.getPath() + ".tmp");
        try (FileOutputStream out = new FileOutputStream(temp)) {
            pins.store(out, "Preloaded bundles kept first");
            out.getFD().sync();
            Files.move(temp.toPath(), pinsFile.toPath(),
                    StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } catch (IOException error) {
            Log.w(TAG, "Could not save the bundle pins", error);
            temp.delete();
        }
    }

    /**
     * Evicts copies beyond the caps: unpinned ones first, least recently used
     * first; pinned ones only if they alone exceed the caps. Call with
     * cacheLock held.
     */
    private void trim() {
        File[] files = cacheFolder.listFiles((dir, name) -> !name.endsWith(".tmp"));
        if (files == null) {
            return;
        }
        List<Kept> kept = new ArrayList<>();
        for (File file : files) {
            kept.add(new Kept(file.getName(), file.length(), file.lastModified()));
        }
        Set<String> pinned = new HashSet<>();
        for (Object name : pins.values()) {
            pinned.add((String) name);
        }
        for (String name : evictions(kept, pinned, MAX_KEPT_FILES, MAX_KEPT_BYTES)) {
            new File(cacheFolder, name).delete();
        }
    }

    /** A kept bundle file, as the eviction rule sees it. */
    static final class Kept {
        final String name;
        final long size;
        final long lastUsed;

        Kept(String name, long size, long lastUsed) {
            this.name = name;
            this.size = size;
            this.lastUsed = lastUsed;
        }
    }

    /**
     * The files to delete so the rest fit in `maxFiles` and `maxBytes`.
     * Files are considered pinned first, then most recently used first; each
     * is kept if it still fits, so one large file does not push out smaller
     * ones after it.
     */
    static List<String> evictions(List<Kept> files, Set<String> pinned, int maxFiles, long maxBytes) {
        List<Kept> order = new ArrayList<>(files);
        order.sort(Comparator
                .comparing((Kept file) -> !pinned.contains(file.name))
                .thenComparing(Comparator.comparingLong((Kept file) -> file.lastUsed).reversed()));
        List<String> evict = new ArrayList<>();
        int count = 0;
        long total = 0;
        for (Kept file : order) {
            if (count < maxFiles && total + file.size <= maxBytes) {
                count++;
                total += file.size;
            } else {
                evict.add(file.name);
            }
        }
        return evict;
    }
}

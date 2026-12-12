package com.superapp.demo;

import android.content.Context;
import android.util.Log;

import com.lynx.jsbridge.LynxMethod;
import com.lynx.jsbridge.LynxModule;
import com.lynx.react.bridge.JavaOnlyMap;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.StandardCopyOption;

/**
 * The SuperAppStorage native module: key-value storage on the device, which
 * lasts between launches and works offline. lynx-superapp's NativeStorage
 * uses it for mini-app storage, the saved mini-app list and the database.
 *
 * Each key is one file, so a large value (the database) does not slow down
 * reading the small ones.
 *
 * Failures are reported to JavaScript, never hidden: readItem answers
 * { error } instead of a missing value, and setItem / removeItem answer an
 * error message instead of null. lynx-superapp turns these into rejected
 * promises, so a database that cannot be read is never replaced by an
 * empty one, and a save that failed is retried.
 */
public class SuperAppStorageModule extends LynxModule {
    private static final String TAG = "SuperApp";
    private static final Object LOCK = new Object();
    private final File folder;

    public SuperAppStorageModule(Context context, Object appContext) {
        super(context, appContext);
        folder = new File(((Context) appContext).getFilesDir(), "superapp-storage");
    }

    /** { value: string } or { value: null } when there is none, or { error: string }. */
    @LynxMethod
    public JavaOnlyMap readItem(String key) {
        JavaOnlyMap result = new JavaOnlyMap();
        synchronized (LOCK) {
            try {
                byte[] bytes = Files.readAllBytes(fileFor(key).toPath());
                result.putString("value", new String(bytes, StandardCharsets.UTF_8));
            } catch (NoSuchFileException missing) {
                result.putNull("value");
            } catch (IOException | RuntimeException error) {
                Log.e(TAG, "Could not read a stored value", error);
                result.putString("error", describe(error));
            }
        }
        return result;
    }

    /** For host code written against the first version of the contract. Errors read as missing. */
    @LynxMethod
    public String getItem(String key) {
        synchronized (LOCK) {
            try {
                return new String(Files.readAllBytes(fileFor(key).toPath()), StandardCharsets.UTF_8);
            } catch (IOException | RuntimeException error) {
                return null;
            }
        }
    }

    /** Null when saved, otherwise what went wrong. The old value is kept until the new one is complete. */
    @LynxMethod
    public String setItem(String key, String value) {
        synchronized (LOCK) {
            if (!folder.isDirectory() && !folder.mkdirs()) {
                Log.e(TAG, "Could not create " + folder);
                return "could not create the storage folder";
            }
            // Written beside the old file, synced, then swapped in one step,
            // so a crash or a full disk never leaves a half-written value.
            File file = fileFor(key);
            File temp = new File(folder, file.getName() + ".tmp");
            try {
                try (FileOutputStream out = new FileOutputStream(temp)) {
                    out.write(value.getBytes(StandardCharsets.UTF_8));
                    out.getFD().sync();
                }
                Files.move(temp.toPath(), file.toPath(),
                        StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
                return null;
            } catch (IOException | RuntimeException error) {
                Log.e(TAG, "Could not save a value", error);
                temp.delete();
                return describe(error);
            }
        }
    }

    /** Null when removed (or there was nothing to remove), otherwise what went wrong. */
    @LynxMethod
    public String removeItem(String key) {
        synchronized (LOCK) {
            try {
                Files.deleteIfExists(fileFor(key).toPath());
                return null;
            } catch (IOException | RuntimeException error) {
                Log.e(TAG, "Could not remove a value", error);
                return describe(error);
            }
        }
    }

    private File fileFor(String key) {
        return new File(folder, Hashing.sha256(key));
    }

    /** The kind of failure, without paths or stored data. */
    private static String describe(Throwable error) {
        return error.getClass().getSimpleName();
    }
}

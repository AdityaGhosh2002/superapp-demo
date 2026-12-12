package com.superapp.demo;

import android.content.Context;
import android.util.Log;

import com.lynx.jsbridge.LynxMethod;
import com.lynx.jsbridge.LynxModule;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;

/**
 * The SuperAppStorage native module: key-value storage on the device, which
 * lasts between launches and works offline. lynx-superapp's NativeStorage
 * uses it for mini-app storage, the saved mini-app list and the database.
 *
 * Each key is one file, so a large value (the database) does not slow down
 * reading the small ones.
 */
public class SuperAppStorageModule extends LynxModule {
    private static final String TAG = "SuperApp";
    private static final Object LOCK = new Object();
    private final File folder;

    public SuperAppStorageModule(Context context, Object appContext) {
        super(context, appContext);
        folder = new File(((Context) appContext).getFilesDir(), "superapp-storage");
    }

    @LynxMethod
    public String getItem(String key) {
        synchronized (LOCK) {
            File file = fileFor(key);
            if (!file.exists()) {
                return null;
            }
            try {
                return new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8);
            } catch (IOException error) {
                Log.e(TAG, "Could not read " + key, error);
                return null;
            }
        }
    }

    @LynxMethod
    public void setItem(String key, String value) {
        synchronized (LOCK) {
            if (!folder.isDirectory() && !folder.mkdirs()) {
                Log.e(TAG, "Could not create " + folder);
                return;
            }
            // Written beside the old file and then swapped in, so a crash
            // mid-write never leaves a half-written value.
            File file = fileFor(key);
            File temp = new File(folder, file.getName() + ".tmp");
            try (FileOutputStream out = new FileOutputStream(temp)) {
                out.write(value.getBytes(StandardCharsets.UTF_8));
                out.getFD().sync();
            } catch (IOException error) {
                Log.e(TAG, "Could not save " + key, error);
                temp.delete();
                return;
            }
            if (!temp.renameTo(file)) {
                Log.e(TAG, "Could not replace " + file);
                temp.delete();
            }
        }
    }

    @LynxMethod
    public void removeItem(String key) {
        synchronized (LOCK) {
            fileFor(key).delete();
        }
    }

    private File fileFor(String key) {
        return new File(folder, Hashing.sha256(key));
    }
}

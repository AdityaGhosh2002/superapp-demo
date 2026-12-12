package com.superapp.demo;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.util.Log;

import com.lynx.jsbridge.LynxMethod;
import com.lynx.jsbridge.LynxModule;
import com.lynx.react.bridge.JavaOnlyMap;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.security.UnrecoverableKeyException;
import java.util.Arrays;
import java.util.regex.Pattern;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * The SuperAppCrypto native module, used by lynx-superapp's NativeCipher to
 * encrypt the shared SQLite database before it is written to the device.
 *
 * The key is an AES-256 key in the Android Keystore. It is created the
 * first time something is encrypted and reused after that; it never leaves
 * the Keystore (on most devices, secure hardware), so neither JavaScript nor
 * anything reading the app's files can get it.
 *
 * Sealed format: version (1 byte) | IV (12 bytes) | AES-GCM ciphertext and
 * tag. The key alias is bound in as associated data, so bytes sealed for one
 * alias do not open under another. GCM fails on any changed byte.
 *
 * The key goes with the app: uninstalling deletes it, and backups are off
 * (allowBackup="false"), so a database never arrives on a device without
 * its key.
 */
public class SuperAppCryptoModule extends LynxModule {
    private static final String TAG = "SuperApp";
    private static final String KEYSTORE = "AndroidKeyStore";
    /** Keys created here are kept apart from any other key in the app. */
    private static final String PREFIX = "superapp:";
    private static final Pattern ALIAS = Pattern.compile("[A-Za-z0-9._-]{1,64}");
    private static final byte FORMAT = 1;
    private static final int IV_BYTES = 12;
    private static final int TAG_BITS = 128;

    public SuperAppCryptoModule(Context context, Object param) {
        super(context, param);
    }

    @LynxMethod
    public JavaOnlyMap encrypt(String alias, String base64) {
        try {
            byte[] plain = decode(base64);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            // The Keystore picks a fresh random IV for every encryption.
            try {
                cipher.init(Cipher.ENCRYPT_MODE, key(alias, true));
            } catch (KeyPermanentlyInvalidatedException | UnrecoverableKeyException broken) {
                // The key can no longer be used. Data sealed with it is lost
                // anyway (the shell is told when it fails to decrypt), so a
                // new key lets saving work again instead of failing forever.
                Log.w(TAG, "The Keystore key " + alias + " is unusable; creating a new one", broken);
                deleteKey(alias);
                cipher.init(Cipher.ENCRYPT_MODE, key(alias, true));
            }
            cipher.updateAAD(alias.getBytes(StandardCharsets.UTF_8));
            byte[] iv = cipher.getIV();
            byte[] body = cipher.doFinal(plain);
            if (iv.length != IV_BYTES) {
                throw new GeneralSecurityException("Unexpected IV length " + iv.length);
            }
            byte[] sealed = new byte[1 + IV_BYTES + body.length];
            sealed[0] = FORMAT;
            System.arraycopy(iv, 0, sealed, 1, IV_BYTES);
            System.arraycopy(body, 0, sealed, 1 + IV_BYTES, body.length);
            return value(sealed);
        } catch (Exception error) {
            Log.w(TAG, "Could not encrypt with " + alias, error);
            return error(error);
        }
    }

    @LynxMethod
    public JavaOnlyMap decrypt(String alias, String base64) {
        try {
            byte[] sealed = decode(base64);
            if (sealed.length < 1 + IV_BYTES + TAG_BITS / 8 || sealed[0] != FORMAT) {
                throw new GeneralSecurityException("Not data sealed by this app");
            }
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            // Never creates a key here: a missing key means the data cannot be read.
            cipher.init(Cipher.DECRYPT_MODE, key(alias, false),
                    new GCMParameterSpec(TAG_BITS, Arrays.copyOfRange(sealed, 1, 1 + IV_BYTES)));
            cipher.updateAAD(alias.getBytes(StandardCharsets.UTF_8));
            return value(cipher.doFinal(sealed, 1 + IV_BYTES, sealed.length - 1 - IV_BYTES));
        } catch (Exception error) {
            Log.w(TAG, "Could not decrypt with " + alias, error);
            return error(error);
        }
    }

    /** The Keystore key for `alias`; created on first use when `create` is set. */
    private static synchronized SecretKey key(String alias, boolean create)
            throws GeneralSecurityException, java.io.IOException {
        if (alias == null || !ALIAS.matcher(alias).matches()) {
            throw new GeneralSecurityException("Invalid key alias");
        }
        String name = PREFIX + alias;
        KeyStore keyStore = KeyStore.getInstance(KEYSTORE);
        keyStore.load(null);
        KeyStore.Entry entry = keyStore.getEntry(name, null);
        if (entry instanceof KeyStore.SecretKeyEntry) {
            return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
        }
        if (!create) {
            throw new GeneralSecurityException("There is no key " + alias + " on this device");
        }
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
        generator.init(new KeyGenParameterSpec.Builder(
                name, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setRandomizedEncryptionRequired(true)
                .build());
        Log.i(TAG, "Created the Keystore key " + alias);
        return generator.generateKey();
    }

    private static synchronized void deleteKey(String alias)
            throws GeneralSecurityException, java.io.IOException {
        KeyStore keyStore = KeyStore.getInstance(KEYSTORE);
        keyStore.load(null);
        keyStore.deleteEntry(PREFIX + alias);
    }

    private static byte[] decode(String base64) throws GeneralSecurityException {
        if (base64 == null) {
            throw new GeneralSecurityException("No data");
        }
        try {
            return Base64.decode(base64, Base64.NO_WRAP);
        } catch (IllegalArgumentException error) {
            throw new GeneralSecurityException("Not base64", error);
        }
    }

    private static JavaOnlyMap value(byte[] bytes) {
        JavaOnlyMap result = new JavaOnlyMap();
        result.putString("value", Base64.encodeToString(bytes, Base64.NO_WRAP));
        return result;
    }

    private static JavaOnlyMap error(Exception error) {
        JavaOnlyMap result = new JavaOnlyMap();
        // The kind of failure, and its message when short; the full trace is in the log.
        String message = error.getMessage();
        result.putString("error", error.getClass().getSimpleName()
                + (message != null && message.length() < 200 ? ": " + message : ""));
        return result;
    }
}

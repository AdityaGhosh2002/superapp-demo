package com.superapp.demo;

import android.content.Context;
import android.util.Base64;
import android.util.Log;

import com.lynx.jsbridge.LynxMethod;
import com.lynx.jsbridge.LynxModule;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

/**
 * The SuperAppIntegrity native module, used by lynx-superapp's
 * NativeSignatureVerifier: checks that the registry's mini-app list was
 * signed by a key built into the app (assets/superapp-keys/<keyId>.public.pem).
 *
 * The keys live here, in the signed APK, not in JavaScript downloaded at
 * runtime, so whoever controls the network or a server cannot swap them.
 * Signatures are ECDSA P-256 with SHA-256, DER-encoded, as Node's
 * crypto.sign produces them.
 */
public class SuperAppIntegrityModule extends LynxModule {
    private static final String TAG = "SuperApp";
    private static final Pattern KEY_ID = Pattern.compile("[A-Za-z0-9._-]{1,64}");
    private static final Map<String, PublicKey> KEYS = new ConcurrentHashMap<>();
    private final Context appContext;

    public SuperAppIntegrityModule(Context context, Object appContext) {
        super(context, appContext);
        this.appContext = (Context) appContext;
    }

    @LynxMethod
    public boolean verify(String payload, String signature, String keyId) {
        if (payload == null || signature == null || keyId == null || !KEY_ID.matcher(keyId).matches()) {
            return false;
        }
        try {
            PublicKey key = key(keyId);
            if (key == null) {
                Log.w(TAG, "Unknown registry key " + keyId);
                return false;
            }
            Signature verifier = Signature.getInstance("SHA256withECDSA");
            verifier.initVerify(key);
            verifier.update(payload.getBytes(StandardCharsets.UTF_8));
            return verifier.verify(Base64.decode(signature, Base64.DEFAULT));
        } catch (Exception error) {
            Log.w(TAG, "Registry signature check failed", error);
            return false;
        }
    }

    private PublicKey key(String keyId) throws Exception {
        PublicKey cached = KEYS.get(keyId);
        if (cached != null) {
            return cached;
        }
        String pem;
        try (InputStream in = appContext.getAssets().open("superapp-keys/" + keyId + ".public.pem")) {
            pem = new String(Streams.readAll(in), StandardCharsets.US_ASCII);
        } catch (java.io.IOException missing) {
            return null;
        }
        String body = pem
                .replace("-----BEGIN PUBLIC KEY-----", "")
                .replace("-----END PUBLIC KEY-----", "")
                .replaceAll("\\s", "");
        PublicKey key = KeyFactory.getInstance("EC")
                .generatePublic(new X509EncodedKeySpec(Base64.decode(body, Base64.DEFAULT)));
        KEYS.put(keyId, key);
        return key;
    }
}

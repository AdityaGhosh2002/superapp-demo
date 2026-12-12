package com.superapp.demo;

import android.content.Context;

import com.lynx.jsbridge.LynxMethod;
import com.lynx.jsbridge.LynxModule;

/**
 * The SuperAppBundles native module, used by lynx-superapp's
 * NativeBundlePreloader: fetches mini-app bundles before they are opened and
 * keeps them, so they also work offline. See BundleSource#preload.
 */
public class SuperAppBundlesModule extends LynxModule {
    public SuperAppBundlesModule(Context context, Object param) {
        super(context, param);
    }

    /** Null once queued, or why the bundle will not be preloaded. */
    @LynxMethod
    public String preload(String url) {
        BundleSource bundles = BundleSource.active();
        if (bundles == null) {
            return "no screen is running";
        }
        return bundles.preload(url);
    }
}

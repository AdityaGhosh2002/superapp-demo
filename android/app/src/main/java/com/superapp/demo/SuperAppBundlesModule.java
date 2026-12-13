package com.superapp.demo;

import android.content.Context;

import com.lynx.jsbridge.LynxMethod;
import com.lynx.jsbridge.LynxModule;

/**
 * The SuperAppBundles native module, used by lynx-superapp's
 * NativeBundlePreloader: fetches mini-app bundles before they are opened and
 * keeps them, so they also work offline; keeps known-good releases and
 * deletes revoked ones. See BundleSource#preload, #keepGood and #forgetAll.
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

    /** Keeps a mini-app's known-good release (lynx-superapp 0.6). Null once queued, or why not. */
    @LynxMethod
    public String keep(String url) {
        BundleSource bundles = BundleSource.active();
        if (bundles == null) {
            return "no screen is running";
        }
        return bundles.keepGood(url);
    }

    /** Deletes every kept version of a revoked mini-app's bundle (lynx-superapp 0.6). */
    @LynxMethod
    public String forget(String url) {
        BundleSource bundles = BundleSource.active();
        if (bundles == null) {
            return "no screen is running";
        }
        bundles.forgetAll(url);
        return null;
    }
}

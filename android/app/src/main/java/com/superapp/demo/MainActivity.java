package com.superapp.demo;

import android.app.Activity;
import android.os.Bundle;
import android.util.Log;
import android.view.ViewGroup;

import com.lynx.react.bridge.JavaOnlyArray;
import com.lynx.react.bridge.JavaOnlyMap;
import com.lynx.tasm.LynxBooleanOption;
import com.lynx.tasm.LynxView;
import com.lynx.tasm.LynxViewBuilder;
import com.lynx.tasm.provider.AbsTemplateProvider;
import com.lynx.tasm.resourceprovider.LynxResourceCallback;
import com.lynx.tasm.resourceprovider.LynxResourceRequest;
import com.lynx.tasm.resourceprovider.LynxResourceResponse;
import com.lynx.tasm.resourceprovider.generic.LynxGenericResourceFetcher;
import com.lynx.tasm.resourceprovider.template.LynxTemplateResourceFetcher;
import com.lynx.tasm.resourceprovider.template.TemplateProviderResult;
import com.lynx.xelement.XElementBehaviors;

/**
 * The whole native app: one screen holding one Lynx view that runs the shell.
 * Everything the user sees is drawn by the shell and the mini-apps it loads.
 */
public class MainActivity extends Activity {
    private static final String TAG = "SuperApp";
    /** The shell bundle, copied into the APK's assets by the build. */
    private static final String SHELL_BUNDLE = "main.lynx.bundle";
    /**
     * Debug builds only: start the app with this extra to run a shell from a
     * server instead, such as a dev server or another project's shell.
     *   adb shell am start -n com.superapp.demo/.MainActivity --es bundle http://HOST:PORT/main.lynx.bundle
     * The activity is exported (it is the launcher), so any app could send
     * this extra; release builds ignore it and always run the shell in assets.
     */
    private static final String EXTRA_BUNDLE = "bundle";

    private LynxView lynxView;
    private BundleSource bundles;
    private Runnable stopWatchingNetwork;
    /** Set first thing in onDestroy: callbacks arriving later do nothing. */
    private volatile boolean destroyed;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        bundles = new BundleSource(this);
        BackRouter.attach(this);

        LynxViewBuilder builder = new LynxViewBuilder();

        // <webview> and the other add-on elements.
        builder.addBehaviors(new XElementBehaviors().create());

        // The page itself: the shell, from assets.
        builder.setTemplateProvider(new AbsTemplateProvider() {
            @Override
            public void loadTemplate(String url, Callback callback) {
                bundles.load(url, (bytes, error) -> {
                    if (error != null) {
                        Log.e(TAG, "Could not load " + url, error);
                        callback.onFailed(String.valueOf(error.getMessage()));
                    } else {
                        callback.onSuccess(bytes);
                    }
                });
            }
        });

        // Mini-apps: lazy bundles the shell asks for by URL while it runs.
        // Lynx has asked for these in three ways over its versions; all three
        // are answered from the same place.
        builder.setDynamicComponentFetcher((url, handler) ->
                bundles.load(url, (bytes, error) -> {
                    if (error != null) {
                        Log.e(TAG, "Could not load mini-app " + url, error);
                    }
                    handler.onComponentLoaded(bytes, error);
                }));
        builder.setEnableGenericResourceFetcher(LynxBooleanOption.TRUE);
        builder.setGenericResourceFetcher(new LynxGenericResourceFetcher() {
            @Override
            public void fetchResource(
                    LynxResourceRequest request, LynxResourceCallback<byte[]> callback) {
                bundles.load(request.getUrl(), (bytes, error) -> {
                    if (error != null) {
                        Log.e(TAG, "Could not load " + request.getUrl(), error);
                        callback.onResponse(LynxResourceResponse.onFailed(error));
                    } else {
                        callback.onResponse(LynxResourceResponse.onSuccess(bytes));
                    }
                });
            }

            @Override
            public void fetchResourcePath(
                    LynxResourceRequest request, LynxResourceCallback<String> callback) {
                callback.onResponse(LynxResourceResponse.onFailed(
                        new UnsupportedOperationException("Resources are not kept as files.")));
            }
        });
        builder.setTemplateResourceFetcher(new LynxTemplateResourceFetcher() {
            @Override
            public void fetchTemplate(
                    LynxResourceRequest request,
                    LynxResourceCallback<TemplateProviderResult> callback) {
                bundles.load(request.getUrl(), (bytes, error) -> {
                    if (error != null) {
                        Log.e(TAG, "Could not load " + request.getUrl(), error);
                        callback.onResponse(LynxResourceResponse.onFailed(error));
                    } else {
                        callback.onResponse(LynxResourceResponse.onSuccess(
                                TemplateProviderResult.fromBinary(bytes)));
                    }
                });
            }

            @Override
            public void fetchSSRData(
                    LynxResourceRequest request, LynxResourceCallback<byte[]> callback) {
                callback.onResponse(LynxResourceResponse.onFailed(
                        new UnsupportedOperationException("Server rendering is not used.")));
            }
        });

        lynxView = builder.build(this);
        // Tell the shell how each bundle was fetched (lynx-superapp's
        // NativeBundleEvents turns this into bundle.fetch telemetry).
        bundles.setFetchListener((location, source, ok, bytes, durationMs, error) ->
                runOnUiThread(() -> {
                    if (destroyed || lynxView == null) {
                        return;
                    }
                    JavaOnlyMap payload = new JavaOnlyMap();
                    payload.putString("url", location);
                    payload.putString("source", source);
                    payload.putBoolean("ok", ok);
                    payload.putDouble("bytes", bytes);
                    payload.putDouble("durationMs", durationMs);
                    if (error != null) {
                        payload.putString("error", error);
                    }
                    JavaOnlyArray params = new JavaOnlyArray();
                    params.pushMap(payload);
                    lynxView.sendGlobalEvent("superapp:bundle", params);
                }));
        setContentView(lynxView, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        String override = BuildConfig.DEBUG ? getIntent().getStringExtra(EXTRA_BUNDLE) : null;
        if (override != null) {
            Log.w(TAG, "Debug build: running the shell from " + override);
        }
        lynxView.renderTemplateUrl(override != null ? override : SHELL_BUNDLE, "");

        // Tell the shell when the connection comes or goes (lynx-superapp's
        // NativeNetworkStatus listens for this event).
        stopWatchingNetwork = Connectivity.watch(this, online -> runOnUiThread(() -> {
            if (destroyed || lynxView == null) {
                return;
            }
            JavaOnlyMap payload = new JavaOnlyMap();
            payload.putBoolean("online", online);
            JavaOnlyArray params = new JavaOnlyArray();
            params.pushMap(payload);
            lynxView.sendGlobalEvent("superapp:network", params);
            Log.i(TAG, online ? "Online" : "Offline");
        }));
    }

    /** Back goes to the shell while it handles it (see BackRouter). */
    @Override
    public void onBackPressed() {
        if (BackRouter.handledByShell() && lynxView != null && !destroyed) {
            lynxView.sendGlobalEvent("superapp:back", new JavaOnlyArray());
            return;
        }
        super.onBackPressed();
    }

    /** What Back does when the shell has nothing to go back to. */
    void closeAsBackWould() {
        if (!destroyed && !isFinishing()) {
            super.onBackPressed();
        }
    }

    /**
     * Teardown, in order: stop new callbacks (flag, network watcher, Back),
     * stop background work, then release the Lynx view last.
     */
    @Override
    protected void onDestroy() {
        destroyed = true;
        if (stopWatchingNetwork != null) {
            stopWatchingNetwork.run();
            stopWatchingNetwork = null;
        }
        BackRouter.detach(this);
        if (bundles != null) {
            bundles.shutdown();
        }
        if (lynxView != null) {
            lynxView.destroy();
            lynxView = null;
        }
        super.onDestroy();
    }
}

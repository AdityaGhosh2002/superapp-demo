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
     * For development: start the app with this extra to run a shell from a
     * server instead, such as a dev server or another project's shell.
     *   adb shell am start -n com.superapp.demo/.MainActivity --es bundle http://HOST:PORT/main.lynx.bundle
     */
    private static final String EXTRA_BUNDLE = "bundle";

    private LynxView lynxView;
    private Runnable stopWatchingNetwork;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        final BundleSource bundles = new BundleSource(this);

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
        setContentView(lynxView, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        String override = getIntent().getStringExtra(EXTRA_BUNDLE);
        lynxView.renderTemplateUrl(override != null ? override : SHELL_BUNDLE, "");

        // Tell the shell when the connection comes or goes (lynx-superapp's
        // NativeNetworkStatus listens for this event).
        stopWatchingNetwork = Connectivity.watch(this, online -> runOnUiThread(() -> {
            if (lynxView == null) {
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

    @Override
    protected void onDestroy() {
        if (stopWatchingNetwork != null) {
            stopWatchingNetwork.run();
        }
        if (lynxView != null) {
            lynxView.destroy();
            lynxView = null;
        }
        super.onDestroy();
    }
}

package com.superapp.demo;

import android.content.Context;

import com.lynx.jsbridge.LynxMethod;
import com.lynx.jsbridge.LynxModule;

/**
 * The SuperAppNetwork native module: tells lynx-superapp's
 * NativeNetworkStatus whether the device has a connection. Changes are pushed
 * to the shell by MainActivity as the "superapp:network" global event.
 */
public class SuperAppNetworkModule extends LynxModule {
    private final Context appContext;

    public SuperAppNetworkModule(Context context, Object appContext) {
        super(context, appContext);
        this.appContext = (Context) appContext;
    }

    @LynxMethod
    public boolean isOnline() {
        return Connectivity.isOnline(appContext);
    }
}

package com.superapp.demo;

import android.content.Context;

import com.lynx.jsbridge.LynxMethod;
import com.lynx.jsbridge.LynxModule;

/**
 * The SuperAppNavigation native module, used by lynx-superapp's
 * NativeBackButton: the shell takes over the system Back button while it is
 * running, and hands it back with exit() when it has nothing to go back to.
 */
public class SuperAppNavigationModule extends LynxModule {
    public SuperAppNavigationModule(Context context, Object param) {
        super(context, param);
    }

    @LynxMethod
    public void setBackHandled(boolean handled) {
        BackRouter.setHandledByShell(handled);
    }

    @LynxMethod
    public void exit() {
        BackRouter.exit();
    }
}

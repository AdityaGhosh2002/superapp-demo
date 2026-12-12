package com.superapp.demo;

import java.lang.ref.WeakReference;

/**
 * Where the system Back button goes. While the shell says it handles Back
 * (lynx-superapp's NativeBackButton calls setBackHandled), MainActivity sends
 * it to the shell as the "superapp:back" event; the shell goes back through
 * its own pages and calls exit() when it has none left. Until then, and if
 * the shell never loads, Back behaves as usual.
 */
final class BackRouter {
    private static volatile boolean handledByShell;
    private static volatile WeakReference<MainActivity> current = new WeakReference<>(null);

    private BackRouter() {}

    static void attach(MainActivity activity) {
        current = new WeakReference<>(activity);
        handledByShell = false;
    }

    static void detach(MainActivity activity) {
        if (current.get() == activity) {
            current = new WeakReference<>(null);
            handledByShell = false;
        }
    }

    static void setHandledByShell(boolean handled) {
        handledByShell = handled;
    }

    static boolean handledByShell() {
        return handledByShell;
    }

    /** Does what Back would have done without the shell. Safe from any thread. */
    static void exit() {
        MainActivity activity = current.get();
        if (activity != null) {
            activity.runOnUiThread(activity::closeAsBackWould);
        }
    }
}

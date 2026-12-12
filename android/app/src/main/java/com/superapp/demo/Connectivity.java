package com.superapp.demo;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;

import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Whether the device can reach the internet, and a way to hear when that changes.
 *
 * A network counts only once Android has validated it (it reached the
 * internet, not just a Wi-Fi access point or a captive portal). This is a
 * hint: lynx-superapp treats whether the registry answers as the truth.
 */
final class Connectivity {
    interface Listener {
        void changed(boolean online);
    }

    private Connectivity() {}

    static boolean isOnline(Context context) {
        ConnectivityManager manager = context.getSystemService(ConnectivityManager.class);
        if (manager == null) {
            return true;
        }
        Network network = manager.getActiveNetwork();
        NetworkCapabilities capabilities =
                network == null ? null : manager.getNetworkCapabilities(network);
        return capabilities != null
                && capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                && capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
    }

    /** Calls `listener` whenever the answer of isOnline changes. Returns a function that stops it. */
    static Runnable watch(Context context, Listener listener) {
        ConnectivityManager manager = context.getSystemService(ConnectivityManager.class);
        if (manager == null) {
            return () -> {};
        }
        final Context app = context.getApplicationContext();
        // Callbacks arrive on a system thread; the last answer is shared safely.
        final AtomicBoolean last = new AtomicBoolean(isOnline(app));
        ConnectivityManager.NetworkCallback callback = new ConnectivityManager.NetworkCallback() {
            private void check() {
                boolean online = isOnline(app);
                if (last.getAndSet(online) != online) {
                    listener.changed(online);
                }
            }

            @Override
            public void onAvailable(Network network) {
                check();
            }

            @Override
            public void onLost(Network network) {
                check();
            }

            @Override
            public void onCapabilitiesChanged(Network network, NetworkCapabilities capabilities) {
                check();
            }
        };
        manager.registerDefaultNetworkCallback(callback);
        return () -> manager.unregisterNetworkCallback(callback);
    }
}

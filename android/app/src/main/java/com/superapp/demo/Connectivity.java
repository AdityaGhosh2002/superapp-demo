package com.superapp.demo;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;

/** Whether the device can reach the internet, and a way to hear when that changes. */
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
                && capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
    }

    /** Calls `listener` whenever the answer of isOnline changes. Returns a function that stops it. */
    static Runnable watch(Context context, Listener listener) {
        ConnectivityManager manager = context.getSystemService(ConnectivityManager.class);
        if (manager == null) {
            return () -> {};
        }
        final Context app = context.getApplicationContext();
        final boolean[] last = {isOnline(app)};
        ConnectivityManager.NetworkCallback callback = new ConnectivityManager.NetworkCallback() {
            private void check() {
                boolean online = isOnline(app);
                if (online != last[0]) {
                    last[0] = online;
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

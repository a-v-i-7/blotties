package app.blotties.game;

import android.content.Context;
import android.net.wifi.WifiManager;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Phones on the same Wi-Fi find each other by a temporary ".local" name, looked up over multicast.
 * Android usually drops multicast to save battery, so ask it not to while a connection is being made.
 */
@CapacitorPlugin(name = "Nearby")
public class NearbyPlugin extends Plugin {

    private WifiManager.MulticastLock lock;

    @PluginMethod
    public void listen(PluginCall call) {
        try {
            set(Boolean.TRUE.equals(call.getBoolean("on", false)));
            call.resolve();
        } catch (RuntimeException e) {
            call.reject("Multicast is not available", e);
        }
    }

    private synchronized void set(boolean on) {
        if (lock == null) {
            if (!on) return;
            WifiManager wifi = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wifi == null) return;
            lock = wifi.createMulticastLock("blotties-nearby");
            lock.setReferenceCounted(false);
        }
        if (on) lock.acquire();
        else if (lock.isHeld()) lock.release();
    }

    @Override
    protected void handleOnDestroy() {
        set(false);
    }
}

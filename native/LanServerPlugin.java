package PKG_NAME;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.util.Collections;

@CapacitorPlugin(name = "LanServer")
public class LanServerPlugin extends Plugin {
  private LanRelay server;

  @PluginMethod
  public void start(final PluginCall call) {
    shutdown();
    server = new LanRelay(call.getInt("port", 8765), new LanRelay.Listener() {
      private boolean ready = false;
      public void started() {
        ready = true;
        JSObject r = new JSObject();
        r.put("ips", addresses());
        call.resolve(r);
      }
      public void failed(String message) {
        if (!ready) call.reject(message);
      }
      public void opened(String id) { emit("open", id, null); }
      public void message(String id, String data) { emit("message", id, data); }
      public void closed(String id) { emit("close", id, null); }
    });
    server.start();
  }

  @PluginMethod
  public void send(PluginCall call) {
    if (server != null) server.sendTo(call.getString("id"), call.getString("data"));
    call.resolve();
  }

  @PluginMethod
  public void stop(PluginCall call) {
    shutdown();
    call.resolve();
  }

  @Override
  protected void handleOnDestroy() { shutdown(); }

  private void shutdown() {
    if (server == null) return;
    try { server.stop(500); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
    server = null;
  }

  private void emit(String event, String id, String data) {
    JSObject o = new JSObject();
    o.put("id", id);
    if (data != null) o.put("data", data);
    notifyListeners(event, o);
  }

  private static JSArray addresses() {
    JSArray out = new JSArray();
    try {
      for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
        for (InetAddress a : Collections.list(n.getInetAddresses())) {
          if (a instanceof Inet4Address && a.isSiteLocalAddress()) out.put(a.getHostAddress());
        }
      }
    } catch (Exception ignored) {}
    return out;
  }
}

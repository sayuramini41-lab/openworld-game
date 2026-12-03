package PKG_NAME;

import java.net.InetSocketAddress;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import org.java_websocket.WebSocket;
import org.java_websocket.handshake.ClientHandshake;
import org.java_websocket.server.WebSocketServer;

/** Tiny WebSocket server that runs on the host phone. Game logic stays in JavaScript. */
public class LanRelay extends WebSocketServer {
  public interface Listener {
    void started();
    void failed(String message);
    void opened(String id);
    void message(String id, String data);
    void closed(String id);
  }

  private final Listener listener;
  private final Map<String, WebSocket> clients = new ConcurrentHashMap<>();
  private final AtomicInteger nextId = new AtomicInteger(1);

  public LanRelay(int port, Listener listener) {
    super(new InetSocketAddress(port));
    this.listener = listener;
    setReuseAddr(true);
    setConnectionLostTimeout(10);
  }

  public void sendTo(String id, String data) {
    WebSocket c = clients.get(id);
    if (c != null && c.isOpen()) c.send(data);
  }

  @Override public void onStart() { listener.started(); }

  @Override public void onOpen(WebSocket conn, ClientHandshake handshake) {
    String id = "c" + nextId.getAndIncrement();
    conn.setAttachment(id);
    clients.put(id, conn);
    listener.opened(id);
  }

  @Override public void onMessage(WebSocket conn, String data) {
    String id = conn.getAttachment();
    if (id != null) listener.message(id, data);
  }

  @Override public void onClose(WebSocket conn, int code, String reason, boolean remote) {
    String id = conn == null ? null : conn.<String>getAttachment();
    if (id != null && clients.remove(id) != null) listener.closed(id);
  }

  @Override public void onError(WebSocket conn, Exception ex) {
    if (conn == null) listener.failed(String.valueOf(ex.getMessage()));
  }
}

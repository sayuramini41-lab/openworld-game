#!/bin/bash
# Landscape lock + fullscreen (immersive) for the generated Capacitor Android project
set -e
MANIFEST=android/app/src/main/AndroidManifest.xml
if ! grep -q screenOrientation "$MANIFEST"; then
  sed -i 's|android:name=".MainActivity"|android:name=".MainActivity" android:screenOrientation="sensorLandscape"|' "$MANIFEST"
fi

JAVA_FILE=$(find android/app/src/main/java -name MainActivity.java | head -n1)
PKG=$(grep -m1 '^package ' "$JAVA_FILE" | sed 's/package \(.*\);/\1/')
cat > "$JAVA_FILE" <<JAVA
package $PKG;

import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    registerPlugin(LanServerPlugin.class);
    super.onCreate(savedInstanceState);
    if (Build.VERSION.SDK_INT >= 28) {
      getWindow().getAttributes().layoutInDisplayCutoutMode =
        WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
    }
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    hideBars();
  }

  @Override
  public void onWindowFocusChanged(boolean hasFocus) {
    super.onWindowFocusChanged(hasFocus);
    if (hasFocus) hideBars();
  }

  private void hideBars() {
    WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
    WindowInsetsControllerCompat c =
      WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
    c.hide(WindowInsetsCompat.Type.systemBars());
    c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
  }
}
JAVA
# LAN multiplayer: native WebSocket server plugin
DIR=$(dirname "$JAVA_FILE")
for f in native/*.java; do
  sed "s/PKG_NAME/$PKG/" "$f" > "$DIR/$(basename "$f")"
done
if ! grep -q Java-WebSocket android/app/build.gradle; then
  printf '\ndependencies {\n    implementation "org.java-websocket:Java-WebSocket:1.5.7"\n}\n' >> android/app/build.gradle
fi
echo "Patched: landscape + fullscreen + LAN server"

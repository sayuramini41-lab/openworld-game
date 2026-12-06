#!/bin/bash
# Landscape lock + fullscreen (immersive) for the generated Capacitor Android project
set -e
MANIFEST=android/app/src/main/AndroidManifest.xml
if ! grep -q screenOrientation "$MANIFEST"; then
  sed -i 's|android:name=".MainActivity"|android:name=".MainActivity" android:screenOrientation="sensorLandscape"|' "$MANIFEST"
fi

# co-op: lets the WebView see which network it is on when it connects two phones
if ! grep -q ACCESS_NETWORK_STATE "$MANIFEST"; then
  sed -i 's|</manifest>|    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />\n</manifest>|' "$MANIFEST"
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
# app icon (resources/android/mipmap-*/): the same art for every launcher. The generated project ships an adaptive-icon
# definition (mipmap-anydpi-v26) that would take priority and crop the art, so it is removed in favour of the PNGs.
if [ -d resources/android ]; then
  for d in resources/android/mipmap-*; do
    dest="android/app/src/main/res/$(basename "$d")"
    mkdir -p "$dest"; cp "$d"/*.png "$dest"/
  done
  rm -f android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml
  echo "Patched: app icon"
fi
echo "Patched: landscape + fullscreen"

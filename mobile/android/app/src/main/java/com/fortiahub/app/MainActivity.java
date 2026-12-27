package com.fortiahub.app;

import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override public void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    // BridgeActivity can display its own fallback if WebView creation failed.
    if (getBridge() == null) return;
    WebView view = getBridge().getWebView();
    view.getSettings().setAllowFileAccess(false);
    view.getSettings().setMediaPlaybackRequiresUserGesture(true);
    // Same origin as the remote site, so IndexedDB and the local lease remain
    // accessible even if WebView has never installed the service worker.
    OfflineLibraryClient offline = new OfflineLibraryClient(getBridge(), this);
    getBridge().setWebViewClient(offline);
    offline.openOnColdStart(view);
    applySafeViewport(view);
  }

  private void applySafeViewport(WebView view) {
    // Capacitor's SystemBars inset handler is disabled in capacitor.config.json.
    // There must be exactly one owner of the insets, on every WebView version.
    Window window = getWindow();
    WindowCompat.setDecorFitsSystemWindows(window, false);
    View decor = window.getDecorView();
    WindowCompat.getInsetsController(window, decor).setAppearanceLightStatusBars(false);
    WindowCompat.getInsetsController(window, decor).setAppearanceLightNavigationBars(false);

    // Reserve real native layout space in the WebView's parent, not padding
    // within the WebView itself. In particular, CSS fixed/sticky elements and
    // the initial HTML viewport cannot draw over the Android system bars.
    ViewGroup container = (ViewGroup) view.getParent();
    container.setBackgroundColor(getColor(R.color.ic_launcher_background));
    container.setClipToPadding(true);
    final int barTypes = WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout();
    final int imeType = WindowInsetsCompat.Type.ime();

    ViewCompat.setOnApplyWindowInsetsListener(decor, (v, windows) -> {
      Insets safe = SafeViewportInsets.resolve(
        windows.getInsets(barTypes),
        windows.getInsets(imeType),
        windows.isVisible(imeType)
      );
      if (container.getPaddingLeft() != safe.left || container.getPaddingTop() != safe.top ||
          container.getPaddingRight() != safe.right || container.getPaddingBottom() != safe.bottom) {
        container.setPadding(safe.left, safe.top, safe.right, safe.bottom);
      }
      // The viewport has already shrunk. Forward zeroed (rather than CONSUMED)
      // insets to let WebView recalculate its CSS safe-area and IME state without
      // double-applying the native space when the keyboard opens/closes.
      return new WindowInsetsCompat.Builder(windows)
        .setDisplayCutout(null)
        .setInsets(barTypes, Insets.NONE)
        .setInsetsIgnoringVisibility(barTypes, Insets.NONE)
        .setInsets(imeType, Insets.NONE)
        .setVisible(imeType, false)
        .build();
    });
    // Request on the same view that owns the listener once the window attaches.
    decor.post(() -> ViewCompat.requestApplyInsets(decor));
  }
}

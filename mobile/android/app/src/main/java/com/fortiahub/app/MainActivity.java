package com.fortiahub.app;

import android.os.Bundle;
import android.os.SystemClock;
import com.getcapacitor.WebViewListener;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.view.Gravity;
import androidx.core.splashscreen.SplashScreen;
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
  private OfflineLibraryClient offline;
  private boolean startedBefore;
  private boolean firstPagePainted;
  private FrameLayout reopeningSplash;
  @Override public void onCreate(Bundle savedInstanceState) {
    SplashScreen splash = SplashScreen.installSplashScreen(this);
    long start = SystemClock.uptimeMillis();
    splash.setKeepOnScreenCondition(() -> !firstPagePainted && SystemClock.uptimeMillis() - start < 1700);
    super.onCreate(savedInstanceState);
    // BridgeActivity can display its own fallback if WebView creation failed.
    if (getBridge() == null) return;
    WebView view = getBridge().getWebView();
    view.getSettings().setAllowFileAccess(false);
    view.getSettings().setMediaPlaybackRequiresUserGesture(true);
    // Same origin as the remote site, so IndexedDB and the local lease remain
    // accessible even if WebView has never installed the service worker.
    offline = new OfflineLibraryClient(getBridge(), this);
    getBridge().setWebViewClient(offline);
    getBridge().addWebViewListener(new WebViewListener() {
      @Override public void onPageCommitVisible(WebView webView, String url) { firstPagePainted = true; }
    });
    offline.installWorkerFallback();
    offline.openOnColdStart(view);
    applySafeViewport(view);
  }

  @Override public void onStart() {
    super.onStart();
    if (getBridge() == null) return;
    WebView view = getBridge().getWebView();
    if (startedBefore) {
      // A real foreground reopening gets the same single branded launch.
      // Never reload an already-open lesson solely to show the logo.
      showReopeningSplash();
      // The existing WebView stays exactly where the user left it on resume.
      // A temporary loss of network validation is not a reason to navigate.
      view.post(() -> view.evaluateJavascript("window.dispatchEvent(new Event('fortia:native-foreground'))", null));
    }
    startedBefore = true;
  }

  private void showReopeningSplash() {
    if (reopeningSplash != null) return;
    FrameLayout overlay = new FrameLayout(this);
    reopeningSplash = overlay;
    overlay.setBackgroundColor(getColor(R.color.ic_launcher_background));
    overlay.setClickable(true);
    overlay.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
    ImageView logo = new ImageView(this);
    logo.setImageResource(R.drawable.fortia_brand);
    int size = Math.round(112 * getResources().getDisplayMetrics().density);
    overlay.addView(logo, new FrameLayout.LayoutParams(size, size, Gravity.CENTER));
    addContentView(overlay, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    overlay.postDelayed(() -> {
      if (overlay.getParent() instanceof ViewGroup) ((ViewGroup) overlay.getParent()).removeView(overlay);
      if (reopeningSplash == overlay) reopeningSplash = null;
    }, 650);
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

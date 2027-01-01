package com.fortiahub.app;

import android.os.Bundle;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.os.Build;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Canvas;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.drawable.Drawable;
import android.os.SystemClock;
import android.os.Handler;
import android.os.Looper;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewFeature;
import java.util.Collections;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import android.util.Log;
import com.getcapacitor.WebViewListener;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.view.Gravity;
import androidx.core.splashscreen.SplashScreen;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  private OfflineLibraryClient offline;
  private final CaptureProtectionPolicy capture = new CaptureProtectionPolicy();
  private boolean captureReloadQueued;
  private long captureVisualRevision;

  private void applyCaptureProtection() {
    if(capture.secure())getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
  }

  void capturePageStarted(String url) {
    captureVisualRevision++;
    captureReloadQueued=false;
    capture.started(url);
    applyCaptureProtection();
  }

  void capturePackagedStarted() {
    captureVisualRevision++;
    captureReloadQueued=false;
    capture.nativePackagedStart();
    applyCaptureProtection();
  }

  void capturePageRedirected(String url) {
    if(capture.redirected(url)){captureVisualRevision++;applyCaptureProtection();}
  }

  void capturePageCommitted(WebView view,String url) {
    if(capture.committed(url,view.getUrl()))applyCaptureProtection();
  }

  void captureVisited(WebView view,String url) {
    boolean replace=capture.history(url);
    applyCaptureProtection();
    if(replace)replaceHeldDocument(view,url);
  }

  private void replaceHeldDocument(WebView view,String destination) {
    if(captureReloadQueued||!OfflineLibraryPolicy.site(destination))return;
    captureReloadQueued=true;
    view.post(()->{
      captureReloadQueued=false;
      // The route left by SPA history is not a proof that old media is gone.
      // Force a real main-frame navigation; FLAG_SECURE clears only on commit.
      String current=view.getUrl();
      if(!CaptureProtectionPolicy.samePage(destination,current)||!capture.history(current))return;
      capture.start(current,false);
      applyCaptureProtection();
      view.reload();
    });
  }

  private void installCaptureBridge(WebView view) {
    if(!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER))return;
    try {
      WebViewCompat.addWebMessageListener(view,"FortiaCaptureBridge",
        Collections.singleton(OfflineLibraryPolicy.ORIGIN),(webView,message,origin,isMainFrame,reply)->{
          if(!isMainFrame||!OfflineLibraryPolicy.site(origin.toString())||
              message.getType()!=WebMessageCompat.TYPE_STRING)return;
          String raw=message.getData();
          if(raw==null||raw.length()>100)return;
          int separator=raw.indexOf(':');
          if(separator<0)return;
          String kind=raw.substring(0,separator),token=raw.substring(separator+1);
          if(!CaptureProtectionPolicy.validToken(token))return;
          runOnUiThread(()->{
            if(isFinishing()||isDestroyed()||getBridge()==null||getBridge().getWebView()!=webView)return;
            String current=webView.getUrl();
            if(!OfflineLibraryPolicy.site(current))return;
            if("begin".equals(kind)){
              if(capture.acquire(current,token)){
                captureVisualRevision++;
                applyCaptureProtection();
                // Give the WindowManager a frame to apply FLAG_SECURE before
                // acknowledging the script that will create the media surface.
                webView.postOnAnimation(()->{
                  boolean secured=capture.activeLease(token)&&
                      (getWindow().getAttributes().flags&WindowManager.LayoutParams.FLAG_SECURE)!=0;
                  try {reply.postMessage(token+(secured?":ready":":denied"));}catch(RuntimeException ignored){}
                });
              }
              return;
            }
            if(!"end".equals(kind))return;
            if(capture.mayReleasePackaged(current,token)){
              // The trusted APK shell first removes its video/canvas/iframe.
              // Wait for a real WebView visual-state fence, not a JS claim.
              final long rev=++captureVisualRevision;
              webView.postVisualStateCallback(rev,new WebView.VisualStateCallback(){
                @Override public void onComplete(long ignored){
                  if(rev!=captureVisualRevision||isFinishing()||isDestroyed())return;
                  if(capture.releasePackaged(webView.getUrl(),token))applyCaptureProtection();
                }
              });
            }else if(capture.shouldReplaceRemote(current,token)){
              replaceHeldDocument(webView,current);
            }
            // An untrusted remote document can never directly clear a hold.
          });
        });
    }catch(RuntimeException unsupported){Log.w("FortiaCapture","Secure bridge unavailable");}
  }


  private boolean startedBefore;
  private boolean firstPagePainted;
  private FrameLayout reopeningSplash;
  private ViewGroup safeContainer;
  private StatusInsetBackground safeBackground;
  private StatusInsetBackground splashBackground;
  private View statusPanel;
  private View navigationPanel;
  private View navigationLeftPanel;
  private View navigationRightPanel;
  private String appearanceObserver;
  private final Handler appearanceHandler = new Handler(Looper.getMainLooper());
  private boolean appearanceActive;
  private boolean appearanceReadPending;
  private long appearanceReadStarted;
  private long appearanceReadToken;
  private Insets currentNavigationInsets = Insets.NONE;
  private final Runnable appearanceCheck = new Runnable() {
    @Override public void run() {
      if (!appearanceActive || getBridge() == null) return;
      WebView view = getBridge().getWebView();
      restoreWebTheme(view, view.getUrl());
      appearanceHandler.postDelayed(this, 1500);
    }
  };
  private boolean darkStatusBar = true;
  private long statusRevision;
  private static final String STATUS_PREFS = "fortia_native_appearance";
  private static final String STATUS_KEY = "dark";
  private static final String READ_WEB_THEME =
    "(()=>{const root=document.documentElement;const shown=root&&root.dataset.fortiaTheme;" +
    "if(shown==='dark')return 'true';if(shown==='light')return 'false';" +
    "try{return localStorage.getItem('fortia_theme_dark')}catch(e){return null}})()";
  private void createFortiaNotificationChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
    NotificationManager manager = getSystemService(NotificationManager.class);
    if (manager == null) return;
    NotificationChannel channel = new NotificationChannel("fortia_updates", "Fortia Hub", NotificationManager.IMPORTANCE_HIGH);
    channel.setDescription("Commandes, messages et informations de votre compte");
    channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
    manager.createNotificationChannel(channel);
  }
  @Override public void onCreate(Bundle savedInstanceState) {
    // No startup frame may expose a restored course before WebView classification.
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    SplashScreen splash = SplashScreen.installSplashScreen(this);
    long start = SystemClock.uptimeMillis();
    splash.setKeepOnScreenCondition(() -> !firstPagePainted && SystemClock.uptimeMillis() - start < 1700);
    darkStatusBar = getSharedPreferences(STATUS_PREFS, MODE_PRIVATE).getBoolean(STATUS_KEY, true);
    registerPlugin(FortiaStatusThemePlugin.class);
    super.onCreate(savedInstanceState);
    createFortiaNotificationChannel();
    // BridgeActivity can display its own fallback if WebView creation failed.
    if (getBridge() == null) return;
    WebView view = getBridge().getWebView();
    view.getSettings().setAllowFileAccess(false);
    view.getSettings().setMediaPlaybackRequiresUserGesture(true);
    // Same origin as the remote site, so IndexedDB and the local lease remain
    // accessible even if WebView has never installed the service worker.
    offline = new OfflineLibraryClient(getBridge(), this);
    getBridge().setWebViewClient(offline);
    installCaptureBridge(view);
    applyCaptureProtection();
    installAppearanceObserver(view);
    getBridge().addWebViewListener(new WebViewListener() {
      @Override public void onPageCommitVisible(WebView webView, String url) {
        firstPagePainted = true;
        injectAppearanceObserver(webView, url);
        restoreWebTheme(webView, url);
      }
      @Override public void onPageLoaded(WebView webView) {
        injectAppearanceObserver(webView, webView.getUrl());
        restoreWebTheme(webView, webView.getUrl());
      }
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

  @Override public void onResume() {
    super.onResume();
    applyStatusTheme();
    applyCaptureProtection();
    if (getBridge() != null) {
      WebView view = getBridge().getWebView();
      captureVisited(view,view.getUrl());
      injectAppearanceObserver(view, view.getUrl());
      appearanceActive = true;
      appearanceHandler.removeCallbacks(appearanceCheck);
      appearanceHandler.post(appearanceCheck);
    }
  }

  @Override public void onPause() {
    appearanceActive = false;
    appearanceHandler.removeCallbacks(appearanceCheck);
    applyCaptureProtection();
    super.onPause();
  }

  @Override public void onDestroy() {
    appearanceActive = false;
    appearanceHandler.removeCallbacksAndMessages(null);
    super.onDestroy();
  }

  @Override public void onConfigurationChanged(Configuration configuration) {
    super.onConfigurationChanged(configuration);
    applyCaptureProtection();
    applyStatusTheme();
    // Capacitor may queue a configuration style update; reassert our owner last.
    getWindow().getDecorView().post(this::applyStatusTheme);
  }

  @Override public void onWindowFocusChanged(boolean hasFocus) {
    super.onWindowFocusChanged(hasFocus);
    if (hasFocus) {applyCaptureProtection();applyStatusTheme();}
  }

  void setStatusTheme(boolean dark) {
    statusRevision++;
    if (darkStatusBar != dark) {
      darkStatusBar = dark;
      getSharedPreferences(STATUS_PREFS, MODE_PRIVATE).edit().putBoolean(STATUS_KEY, dark).apply();
    }
    applyStatusTheme();
  }

  private void installAppearanceObserver(WebView view) {
    try (InputStream stream = getResources().openRawResource(R.raw.fortia_appearance);
         ByteArrayOutputStream buffer = new ByteArrayOutputStream()) {
      byte[] block = new byte[2048];
      int n;
      while ((n = stream.read(block)) != -1) buffer.write(block, 0, n);
      appearanceObserver = buffer.toString(StandardCharsets.UTF_8.name());
      if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return;
      // This channel has no privileged capability: it accepts only the appearance
      // of the main document at our canonical HTTPS origin, never any account data.
      WebViewCompat.addWebMessageListener(view, "FortiaAppearanceBridge",
        Collections.singleton(OfflineLibraryPolicy.ORIGIN),
        (webView, message, origin, isMainFrame, reply) -> {
          if (!isMainFrame || !OfflineLibraryPolicy.site(origin.toString()) ||
              !OfflineLibraryPolicy.site(webView.getUrl())) return;
          if (message.getType() != WebMessageCompat.TYPE_STRING) return;
          Boolean dark = StatusBarTheme.parseMessage(message.getData());
          if (dark != null) setStatusTheme(dark);
        });
      if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
        WebViewCompat.addDocumentStartJavaScript(view, appearanceObserver,
          Collections.singleton(OfflineLibraryPolicy.ORIGIN));
      }
    } catch (Exception error) {
      // Older WebViews and a failed observer still have the foreground read.
      Log.w("FortiaAppearance", "Appearance observer unavailable");
    }
  }

  private void injectAppearanceObserver(WebView view, String url) {
    if (appearanceObserver != null && OfflineLibraryPolicy.site(url)) {
      view.evaluateJavascript(appearanceObserver, null);
    }
  }

  private void restoreWebTheme(WebView view, String url) {
    // Same trusted HTTPS origin for both online and packaged local reader.
    if (!OfflineLibraryPolicy.site(url)) return;
    long now = SystemClock.uptimeMillis();
    if (appearanceReadPending && now - appearanceReadStarted < 3000) return;
    appearanceReadPending = true;
    appearanceReadStarted = now;
    long token = ++appearanceReadToken;
    long revision = statusRevision;
    view.evaluateJavascript(READ_WEB_THEME, value -> {
      if (token != appearanceReadToken) return;
      appearanceReadPending = false;
      if (revision != statusRevision || !OfflineLibraryPolicy.site(view.getUrl()) || !url.equals(view.getUrl())) return;
      Boolean dark = StatusBarTheme.parseStored(value);
      if (dark != null && dark != darkStatusBar) setStatusTheme(dark);
    });
  }

  private void applyStatusTheme() {
    Window window = getWindow();
    int color = StatusBarTheme.background(darkStatusBar);
    int navigationColor = StatusBarTheme.navigationBackground(darkStatusBar, Build.VERSION.SDK_INT);
    if (Build.VERSION.SDK_INT < 35) {
      window.setStatusBarColor(color);
      window.setNavigationBarColor(navigationColor);
      if (Build.VERSION.SDK_INT >= 28) window.setNavigationBarDividerColor(navigationColor);
    }
    if (Build.VERSION.SDK_INT >= 29) {
      window.setStatusBarContrastEnforced(false);
      window.setNavigationBarContrastEnforced(false);
    }
    WindowCompat.getInsetsController(window, window.getDecorView())
      .setAppearanceLightStatusBars(!darkStatusBar);
    WindowCompat.getInsetsController(window, window.getDecorView())
      .setAppearanceLightNavigationBars(!darkStatusBar);
    if (statusPanel != null) statusPanel.setBackgroundColor(color);
    if (navigationPanel != null) navigationPanel.setBackgroundColor(navigationColor);
    if (navigationLeftPanel != null) navigationLeftPanel.setBackgroundColor(navigationColor);
    if (navigationRightPanel != null) navigationRightPanel.setBackgroundColor(navigationColor);
    if (splashBackground != null) splashBackground.setDark(darkStatusBar);
    if (safeBackground != null) {
      safeBackground.setDark(darkStatusBar);
      safeContainer.invalidate();
    }
  }

  private View createInsetPanel(int gravity, boolean vertical) {
    View panel = new View(this);
    panel.setClickable(false);
    panel.setFocusable(false);
    panel.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
    addContentView(panel, new FrameLayout.LayoutParams(vertical ? ViewGroup.LayoutParams.MATCH_PARENT : 0,
      vertical ? 0 : ViewGroup.LayoutParams.MATCH_PARENT, gravity));
    return panel;
  }

  private void resizeInsetPanel(View panel, int size, boolean vertical) {
    if (panel == null) return;
    ViewGroup.LayoutParams params = panel.getLayoutParams();
    if ((vertical ? params.height : params.width) == size) return;
    if (vertical) params.height = size;
    else params.width = size;
    panel.setLayoutParams(params);
  }

  /** Paint the actual edge-to-edge inset, without drawing over or resizing web content. */
  private static final class StatusInsetBackground extends Drawable {
    private final ViewGroup container;
    private final Paint paint = new Paint();
    private final int base;
    private boolean dark;
    private Insets navigation = Insets.NONE;
    StatusInsetBackground(ViewGroup container, int base, boolean dark) {
      this.container = container; this.base = base; this.dark = dark;
    }
    void setDark(boolean value) { dark = value; invalidateSelf(); }
    void setNavigationInsets(Insets value) { navigation = value; invalidateSelf(); }
    @Override public void draw(Canvas canvas) {
      paint.setColor(base);
      canvas.drawRect(getBounds(), paint);
      paint.setColor(StatusBarTheme.background(dark));
      canvas.drawRect(getBounds().left, getBounds().top, getBounds().right,
        Math.min(getBounds().bottom, getBounds().top + container.getPaddingTop()), paint);
      // A second paint path backs the edge panels on manufacturer-specific
      // Window decor layouts. Never use keyboard-inclusive container padding.
      paint.setColor(StatusBarTheme.navigationBackground(dark, Build.VERSION.SDK_INT));
      if (navigation.bottom > 0) canvas.drawRect(getBounds().left,
        Math.max(getBounds().top, getBounds().bottom - navigation.bottom),
        getBounds().right, getBounds().bottom, paint);
      if (navigation.left > 0) canvas.drawRect(getBounds().left, getBounds().top,
        Math.min(getBounds().right, getBounds().left + navigation.left), getBounds().bottom, paint);
      if (navigation.right > 0) canvas.drawRect(Math.max(getBounds().left,
        getBounds().right - navigation.right), getBounds().top, getBounds().right, getBounds().bottom, paint);
    }
    @Override public void setAlpha(int alpha) {}
    @Override public void setColorFilter(ColorFilter filter) {}
    @Override public int getOpacity() { return PixelFormat.OPAQUE; }
  }

  private void showReopeningSplash() {
    if (reopeningSplash != null) return;
    FrameLayout overlay = new FrameLayout(this);
    reopeningSplash = overlay;
    if (safeContainer != null) {
      overlay.setPadding(safeContainer.getPaddingLeft(), safeContainer.getPaddingTop(),
        safeContainer.getPaddingRight(), safeContainer.getPaddingBottom());
    }
    splashBackground = new StatusInsetBackground(overlay, getColor(R.color.ic_launcher_background), darkStatusBar);
    splashBackground.setNavigationInsets(currentNavigationInsets);
    overlay.setBackground(splashBackground);
    overlay.setClickable(true);
    overlay.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
    ImageView logo = new ImageView(this);
    logo.setImageResource(R.drawable.fortia_brand);
    int size = Math.round(112 * getResources().getDisplayMetrics().density);
    overlay.addView(logo, new FrameLayout.LayoutParams(size, size, Gravity.CENTER));
    addContentView(overlay, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    // The branding overlay is added above existing content; keep the system
    // bar panels above it for the duration of the reopening splash.
    if (statusPanel != null) statusPanel.bringToFront();
    if (navigationPanel != null) navigationPanel.bringToFront();
    if (navigationLeftPanel != null) navigationLeftPanel.bringToFront();
    if (navigationRightPanel != null) navigationRightPanel.bringToFront();
    applyStatusTheme();
    overlay.postDelayed(() -> {
      if (overlay.getParent() instanceof ViewGroup) ((ViewGroup) overlay.getParent()).removeView(overlay);
      if (reopeningSplash == overlay) { reopeningSplash = null; splashBackground = null; }
    }, 650);
  }

  private void applySafeViewport(WebView view) {
    // Capacitor's SystemBars inset handler is disabled in capacitor.config.json.
    // There must be exactly one owner of the insets, on every WebView version.
    Window window = getWindow();
    WindowCompat.setDecorFitsSystemWindows(window, false);
    View decor = window.getDecorView();

    statusPanel = createInsetPanel(Gravity.TOP, true);
    navigationPanel = createInsetPanel(Gravity.BOTTOM, true);
    navigationLeftPanel = createInsetPanel(Gravity.LEFT, false);
    navigationRightPanel = createInsetPanel(Gravity.RIGHT, false);

    // Reserve real native layout space in the WebView's parent, not padding
    // within the WebView itself. In particular, CSS fixed/sticky elements and
    // the initial HTML viewport cannot draw over the Android system bars.
    ViewGroup container = (ViewGroup) view.getParent();
    safeContainer = container;
    safeBackground = new StatusInsetBackground(container, getColor(R.color.ic_launcher_background), darkStatusBar);
    container.setBackground(safeBackground);
    applyStatusTheme();
    container.setClipToPadding(true);
    final int barTypes = WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout();
    final int imeType = WindowInsetsCompat.Type.ime();

    ViewCompat.setOnApplyWindowInsetsListener(decor, (v, windows) -> {
      // Paint only the real system bars. The keyboard may enlarge the native
      // bottom padding, but must never enlarge the navigation-bar color.
      int statusHeight = windows.getInsets(WindowInsetsCompat.Type.statusBars() |
        WindowInsetsCompat.Type.displayCutout()).top;
      Insets navigation = windows.getInsets(WindowInsetsCompat.Type.navigationBars());
      currentNavigationInsets = navigation;
      safeBackground.setNavigationInsets(navigation);
      if (splashBackground != null) splashBackground.setNavigationInsets(navigation);
      resizeInsetPanel(statusPanel, statusHeight, true);
      resizeInsetPanel(navigationPanel, navigation.bottom, true);
      resizeInsetPanel(navigationLeftPanel, navigation.left, false);
      resizeInsetPanel(navigationRightPanel, navigation.right, false);
      Insets safe = SafeViewportInsets.resolve(
        windows.getInsets(barTypes),
        windows.getInsets(imeType),
        windows.isVisible(imeType)
      );
      if (container.getPaddingLeft() != safe.left || container.getPaddingTop() != safe.top ||
          container.getPaddingRight() != safe.right || container.getPaddingBottom() != safe.bottom) {
        container.setPadding(safe.left, safe.top, safe.right, safe.bottom);
        safeBackground.invalidateSelf();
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
    decor.post(() -> { ViewCompat.requestApplyInsets(decor); applyStatusTheme(); });
  }
}

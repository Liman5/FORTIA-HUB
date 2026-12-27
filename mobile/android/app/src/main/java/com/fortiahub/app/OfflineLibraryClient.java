package com.fortiahub.app;

import android.content.Context;
import android.graphics.Bitmap;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import java.io.InputStream;
import java.io.IOException;
import java.util.HashMap;
import java.util.Map;

/** Public static fallback at the existing, exact HTTPS origin. Never caches private URLs. */
final class OfflineLibraryClient extends BridgeWebViewClient {
  private final Context context;
  private volatile boolean offlineReaderMode;

  OfflineLibraryClient(Bridge bridge, Context context) {
    super(bridge);
    this.context = context.getApplicationContext();
  }

  @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
    String asset = OfflineLibraryPolicy.asset(request.getMethod(), request.getUrl().toString());
    if (asset == null) return super.shouldInterceptRequest(view, request);
    // Online sessions use the newest site, not the fixed APK reader.
    // Once the shell is served locally, all its allowlisted dependencies
    // must use the same packaged release until leaving the reader.
    if (!offlineReaderMode && isNetworkValidated()) return super.shouldInterceptRequest(view, request);
    if (request.isForMainFrame() && OfflineLibraryPolicy.isShell(request.getUrl().toString())) {
      offlineReaderMode = true;
    }
    try {
      InputStream stream = context.getAssets().open(asset);
      Map<String, String> headers = new HashMap<>();
      headers.put("Cache-Control", "no-store");
      headers.put("X-Content-Type-Options", "nosniff");
      // Reader loads only its bundled code, scoped HTTPS authorization checks,
      // and decrypted local Blob media. No third-party network scripts.
      if (asset.endsWith(".html")) {
        headers.put("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' blob:; media-src blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
      }
      return new WebResourceResponse(OfflineLibraryPolicy.mime(asset), asset.endsWith(".png") ? null : "UTF-8",
          200, "OK", headers, stream);
    } catch (IOException missing) {
      // Never fall back to a different origin or map an arbitrary path.
      return new WebResourceResponse("text/plain", "UTF-8", 503, "Unavailable",
          java.util.Collections.emptyMap(), new java.io.ByteArrayInputStream("Offline reader unavailable".getBytes(java.nio.charset.StandardCharsets.UTF_8)));
    }
  }

  private boolean isNetworkValidated() {
    ConnectivityManager manager = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
    if (manager == null) return true; // let a real transport error decide
    Network active = manager.getActiveNetwork();
    NetworkCapabilities caps = active == null ? null : manager.getNetworkCapabilities(active);
    return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
  }
  void openOnColdStart(WebView view) {
    if (!isNetworkValidated()) openLibrary(view);
  }

  @Override public void onPageStarted(WebView view, String url, Bitmap favicon) {
    if (!OfflineLibraryPolicy.isShell(url)) offlineReaderMode = false;
    super.onPageStarted(view, url, favicon);
  }

  @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
    // Preserve Capacitor listeners; its cross-origin errorPath is disabled.
    super.onReceivedError(view, request, error);
    int code = error.getErrorCode();
    boolean transport = code == ERROR_HOST_LOOKUP || code == ERROR_CONNECT ||
        code == ERROR_TIMEOUT || code == ERROR_IO;
    if (OfflineLibraryPolicy.shouldRecover(request.getUrl().toString(), request.isForMainFrame(), transport, offlineReaderMode)) {
      openLibrary(view);
    }
  }

  private void openLibrary(WebView view) {
    offlineReaderMode = true;
    view.stopLoading();
    view.loadUrl(OfflineLibraryPolicy.SHELL);
  }
}

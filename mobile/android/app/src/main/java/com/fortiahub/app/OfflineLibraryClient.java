package com.fortiahub.app;

import android.content.Context;
import android.graphics.Bitmap;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.webkit.ServiceWorkerController;
import android.webkit.ServiceWorkerClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import java.io.InputStream;
import java.io.IOException;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/** Public static fallback at the existing, exact HTTPS origin. Never caches private URLs. */
final class OfflineLibraryClient extends BridgeWebViewClient {
  private final Context context;
  private final MainActivity activity;
  private final OfflineLibraryPolicy.ReaderState reader = new OfflineLibraryPolicy.ReaderState();

  OfflineLibraryClient(Bridge bridge, MainActivity activity) {
    super(bridge);
    this.activity=activity;
    this.context = activity.getApplicationContext();
  }

  @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
    WebResourceResponse local = localAsset(request);
    return local == null ? super.shouldInterceptRequest(view, request) : local;
  }

  private WebResourceResponse localAsset(WebResourceRequest request) {
    String asset = OfflineLibraryPolicy.asset(request.getMethod(), request.getUrl().toString());
    if (asset == null) return null;
    // Online sessions use the newest site, not the fixed APK reader.
    // Once the shell is served locally, all its allowlisted dependencies
    // must use the same packaged release until leaving the reader.
    if (!OfflineLibraryPolicy.shouldUsePackagedAsset(networkState(), reader.isOpen())) return null;
    if (request.isForMainFrame() && OfflineLibraryPolicy.isShell(request.getUrl().toString())) {
      reader.enter();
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

  private OfflineLibraryPolicy.NetworkState networkState() {
    try {
      ConnectivityManager manager = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
      if (manager == null) return OfflineLibraryPolicy.NetworkState.POSSIBLE;
      Network active = manager.getActiveNetwork();
      NetworkCapabilities caps = active == null ? null : manager.getNetworkCapabilities(active);
      return OfflineLibraryPolicy.networkState(true, active != null, caps != null,
          caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET),
          caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED));
    } catch (RuntimeException unavailable) {
      // Missing permissions or transitional capabilities are not a transport failure.
      return OfflineLibraryPolicy.NetworkState.POSSIBLE;
    }
  }
  void installWorkerFallback() {
    // Old APKs may have a PWA worker registered. Let its allowlisted public
    // asset requests use the packaged reader too, without touching API URLs.
    ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
      @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) {
        return localAsset(request);
      }
    });
  }

  void openOnColdStart(WebView view) {
    if (OfflineLibraryPolicy.shouldLaunchReader(true, networkState())) openLibrary(view, "home");
  }

  @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
    String url = request.getUrl().toString();
    OfflineLibraryPolicy.NetworkState network = networkState();
    if (OfflineLibraryPolicy.shouldHoldOfflineNavigation(url, request.getMethod(), request.isForMainFrame(), network)) {
      if (!reader.isOpen()) openLibrary(view, OfflineLibraryPolicy.localView(url));
      else view.evaluateJavascript("(function(){var e=document.getElementById('status');if(e)e.textContent='Aucune connexion Internet. Réessayez après avoir activé Internet.';})()", null);
      // Only hold a navigation when there is certainly no Internet-capable
      // network. Active/unvalidated networks must get a real connection attempt.
      return true;
    }
    if(request.isForMainFrame()&&request.isRedirect()&&"GET".equals(request.getMethod()))
      activity.capturePageRedirected(url);
    reader.leaveForNavigation(url, request.getMethod(), request.isForMainFrame(), network);
    return super.shouldOverrideUrlLoading(view, request);
  }

  @Override public void onPageStarted(WebView view,String url,Bitmap favicon) {
    activity.capturePageStarted(url);
    super.onPageStarted(view,url,favicon);
  }

  @Override public void doUpdateVisitedHistory(WebView view,String url,boolean reload) {
    super.doUpdateVisitedHistory(view,url,reload);
    activity.captureVisited(view,url);
  }

  @Override public void onPageCommitVisible(WebView view, String url) {
    activity.capturePageCommitted(view,url);
    reader.networkPageCommitted(url, view.getUrl());
    super.onPageCommitVisible(view, url);
  }

  @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
    // Preserve Capacitor listeners; its cross-origin errorPath is disabled.
    super.onReceivedError(view, request, error);
    int code = error.getErrorCode();
    boolean transport = code == ERROR_HOST_LOOKUP || code == ERROR_CONNECT ||
        code == ERROR_TIMEOUT || code == ERROR_IO ||
        (code == ERROR_UNKNOWN && networkState() == OfflineLibraryPolicy.NetworkState.OFFLINE);
    if ("GET".equals(request.getMethod()) && OfflineLibraryPolicy.shouldRecover(request.getUrl().toString(), request.isForMainFrame(), transport, reader.isOpen())) {
      openLibrary(view, OfflineLibraryPolicy.localView(request.getUrl().toString()));
    }
  }

  private void openLibrary(WebView view, String initialView) {
    if (!reader.enter()) return;
    view.stopLoading();
    activity.capturePackagedStarted();
    // This is a local document, not a network navigation: a stale service
    // worker or Chromium ERR_INTERNET_DISCONNECTED cannot replace the main frame.
    // Android assigns the real HTTPS origin from baseUrl, so existing encrypted
    // IndexedDB copies and the last verified account remain addressable.
    try (InputStream input = context.getAssets().open("fortia-offline/native-library.html");
         ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
      byte[] buffer = new byte[8192];
      int count;
      while ((count = input.read(buffer)) != -1) bytes.write(buffer, 0, count);
      String html = new String(bytes.toByteArray(), StandardCharsets.UTF_8).replace("data-initial-view=\"auto\"", "data-initial-view=\""+initialView+"\"");
      view.loadDataWithBaseURL(OfflineLibraryPolicy.SHELL, html, "text/html", "UTF-8", OfflineLibraryPolicy.SHELL);
    } catch (IOException missing) {
      view.loadDataWithBaseURL(OfflineLibraryPolicy.SHELL,
          "<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'><p>Biblioth&egrave;que locale indisponible.</p><a href='https://www.fortiahub.com/'>R&eacute;essayer en ligne</a>",
          "text/html", "UTF-8", OfflineLibraryPolicy.SHELL);
    }
  }
}

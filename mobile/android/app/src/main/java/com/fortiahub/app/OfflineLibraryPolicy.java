package com.fortiahub.app;

import java.net.URI;

/** The only resources native Android is allowed to synthesize at the site origin. */
final class OfflineLibraryPolicy {
  static final String ORIGIN = "https://www.fortiahub.com";
  static final String SHELL = ORIGIN + "/offline-library.html";

  enum NetworkState { OFFLINE, POSSIBLE, VALIDATED }

  /**
   * Validation can lag a healthy network after application switching or a
   * Wi-Fi/mobile handoff. Unknown capability information is not proof offline.
   */
  static NetworkState networkState(boolean serviceAvailable, boolean activeNetwork,
      boolean capabilitiesKnown, boolean internet, boolean validated) {
    if (!serviceAvailable) return NetworkState.POSSIBLE;
    if (!activeNetwork) return NetworkState.OFFLINE;
    if (!capabilitiesKnown) return NetworkState.POSSIBLE;
    if (!internet) return NetworkState.OFFLINE;
    return validated ? NetworkState.VALIDATED : NetworkState.POSSIBLE;
  }

  static boolean shouldLaunchReader(boolean coldStart, NetworkState state) {
    return coldStart && state == NetworkState.OFFLINE;
  }

  static boolean shouldUsePackagedAsset(NetworkState state, boolean readerOpen) {
    return readerOpen || state == NetworkState.OFFLINE;
  }

  static boolean shouldHoldOfflineNavigation(String url, String method, boolean mainFrame, NetworkState state) {
    return mainFrame && "GET".equals(method) && site(url) && state == NetworkState.OFFLINE;
  }

  /** A local reader survives stale callbacks; only a real navigation can leave it. */
  static final class ReaderState {
    private volatile boolean open;
    private boolean shellCommitted;
    boolean isOpen() { return open; }
    synchronized boolean enter() {
      if (open) return false;
      open = true;
      shellCommitted = false;
      return true;
    }
    synchronized void leaveForNavigation(String url, String method, boolean mainFrame, NetworkState network) {
      if (open && mainFrame && "GET".equals(method) && site(url) && !isShell(url) &&
          network != NetworkState.OFFLINE) { open = false; shellCommitted = false; }
    }
    synchronized void networkPageCommitted(String url, String currentUrl) {
      // Native callbacks for a prior request must not tear down the local
      // shell while it is opening. Update only for a visibly committed page.
      if (!open || !site(url)) return;
      if (isShell(url)) { shellCommitted = true; return; }
      if (shellCommitted && url.equals(currentUrl)) { open = false; shellCommitted = false; }
    }
  }

  static boolean site(String url) {
    if (url == null) return false;
    try {
      URI uri = URI.create(url);
      return "https".equals(uri.getScheme()) && "www.fortiahub.com".equals(uri.getHost())
          && uri.getPort() == -1 && uri.getRawUserInfo() == null;
    } catch (IllegalArgumentException error) { return false; }
  }

  static String asset(String method, String url) {
    if (!"GET".equals(method) || !site(url)) return null;
    URI uri = URI.create(url);
    if (uri.getRawQuery() != null || uri.getRawFragment() != null) return null;
    String path = uri.getRawPath();
    switch (path) {
      case "/offline-library.html":
      case "/offline-library.js":
      case "/offline-reader/pdf.min.mjs":
      case "/offline-reader/pdf.worker.min.mjs":
      case "/pwa-192x192.png":
        return "fortia-offline" + path;
      default: return null;
    }
  }
  // Fixed enum only: never inject an arbitrary URL into packaged HTML.
  static String localView(String url) {
    if (!site(url)) return "home";
    String path=URI.create(url).getRawPath();
    if ("/offline-library.html".equals(path) || "/library".equals(path) || path.startsWith("/library/")) return "library";
    if ("/messages".equals(path) || path.startsWith("/messages/") || "/assistance".equals(path)) return "messages";
    if ("/member".equals(path)) return "account";
    if ("/cart".equals(path)) return "cart";
    return "home";
  }

  static boolean isShell(String url) {
    return site(url) && "/offline-library.html".equals(URI.create(url).getRawPath());
  }
  static String mime(String asset) {
    if (asset.endsWith(".html")) return "text/html";
    if (asset.endsWith(".js") || asset.endsWith(".mjs")) return "application/javascript";
    return "image/png";
  }
  static boolean shouldRecover(String url, boolean mainFrame, boolean transportError, boolean alreadyLocal) {
    if (!mainFrame || !transportError || !site(url)) return false;
    return !alreadyLocal;
  }
}

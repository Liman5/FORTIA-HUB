package com.fortiahub.app;

import java.net.URI;

/** The only resources native Android is allowed to synthesize at the site origin. */
final class OfflineLibraryPolicy {
  static final String ORIGIN = "https://www.fortiahub.com";
  static final String SHELL = ORIGIN + "/offline-library.html";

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
    return !isShell(url) || !alreadyLocal;
  }
}

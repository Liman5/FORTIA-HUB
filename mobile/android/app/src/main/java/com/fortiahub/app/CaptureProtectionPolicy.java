package com.fortiahub.app;

import java.net.URI;

/** Main-thread state machine. JavaScript can request secure display, but cannot
 * unlock a remotely served protected document. A real committed navigation
 * must first replace the old frame. Only the APK-owned local shell may release
 * its exact reader lease after WebView reports the new visual state. */
final class CaptureProtectionPolicy {
  private String expected;
  private boolean loading=true;
  private boolean packagedPending;
  private boolean packaged;
  private boolean routeLatch;
  private String lease;

  static boolean samePage(String a,String b) {
    if (!OfflineLibraryPolicy.site(a)||!OfflineLibraryPolicy.site(b)) return false;
    try {
      URI x=URI.create(a),y=URI.create(b);
      return x.getRawPath().equals(y.getRawPath()) &&
          java.util.Objects.equals(x.getRawQuery(),y.getRawQuery());
    } catch (IllegalArgumentException error) { return false; }
  }

  static boolean readerRoute(String url) {
    if(!OfflineLibraryPolicy.site(url))return false;
    String path=URI.create(url).getRawPath();
    return path!=null && (path.matches("/course/[^/]+/learn/?") || "/offline-library.html".equals(path));
  }

  static boolean validToken(String value) {
    return value!=null && value.matches("[a-zA-Z0-9_-]{16,80}");
  }

  boolean secure() { return loading||routeLatch||lease!=null; }

  void nativePackagedStart() {
    start(OfflineLibraryPolicy.SHELL,true);
  }

  void start(String url, boolean apkOwnedDocument) {
    expected=url;loading=true;packagedPending=apkOwnedDocument;
    packaged=false;routeLatch=false;lease=null;
  }

  void started(String url) {
    // loadDataWithBaseURL may report its base URL or an internal data URL.
    // Retain the APK-created identity until its exact HTTPS document commits.
    if(packagedPending&&(OfflineLibraryPolicy.isShell(url)||!OfflineLibraryPolicy.site(url)))return;
    start(url,false);
  }

  boolean redirected(String url) {
    if(!loading||!OfflineLibraryPolicy.site(url))return false;
    // WebView may report only the initial onPageStarted for an HTTP redirect.
    // Preserve secure loading but now expect the native redirect destination.
    start(url,false);return true;
  }

  boolean committed(String url,String current) {
    if(!samePage(url,current) || (expected!=null&&!samePage(expected,url)))return false;
    if(!loading)return false;
    expected=url;loading=false;
    packaged=packagedPending&&OfflineLibraryPolicy.isShell(url);packagedPending=false;
    routeLatch=readerRoute(url)&&!packaged;
    return true;
  }

  /** SPA route movement must never clear the secure flag. If it exits a held
   * remote document, ask the native WebView to load the safe destination anew. */
  boolean history(String url) {
    if(!OfflineLibraryPolicy.site(url))return false;
    if(readerRoute(url)&&!(packaged&&OfflineLibraryPolicy.isShell(url)))routeLatch=true;
    if(loading||readerRoute(url))return false;
    return routeLatch||lease!=null;
  }

  boolean acquire(String url,String token) {
    if(!OfflineLibraryPolicy.site(url)||!validToken(token))return false;
    if(readerRoute(url)&&!(packaged&&OfflineLibraryPolicy.isShell(url)))routeLatch=true;
    lease=token;
    return true;
  }

  boolean activeLease(String token) { return validToken(token)&&token.equals(lease)&&secure(); }

  boolean mayReleasePackaged(String url,String token) {
    return !loading&&packaged&&!routeLatch&&OfflineLibraryPolicy.isShell(url)&&validToken(token)&&token.equals(lease);
  }

  boolean releasePackaged(String url,String token) {
    if(!mayReleasePackaged(url,token))return false;
    lease=null;return true;
  }

  boolean shouldReplaceRemote(String url,String token) {
    return !loading&&OfflineLibraryPolicy.site(url)&&!readerRoute(url)&&validToken(token)&&token.equals(lease);
  }
}

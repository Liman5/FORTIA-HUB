package com.fortiahub.app;

/** Theme parsing is intentionally strict; unknown WebView state preserves the native preference. */
final class StatusBarTheme {
  private StatusBarTheme() {}
  static Boolean parseStored(String json) {
    if ("\"true\"".equals(json)) return true;
    if ("\"false\"".equals(json)) return false;
    return null;
  }
  static int background(boolean dark) {
    return dark ? 0xFF021231 : 0xFFFFFFFF;
  }
}

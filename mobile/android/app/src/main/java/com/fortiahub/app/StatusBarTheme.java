package com.fortiahub.app;

/** Theme parsing is intentionally strict; unknown WebView state preserves the native preference. */
final class StatusBarTheme {
  private StatusBarTheme() {}
  static Boolean parseStored(String json) {
    if ("\"true\"".equals(json)) return true;
    if ("\"false\"".equals(json)) return false;
    return null;
  }
  static Boolean parseMessage(String mode) {
    if ("dark".equals(mode)) return true;
    if ("light".equals(mode)) return false;
    return null;
  }
  static int background(boolean dark) {
    return dark ? 0xFF021231 : 0xFFFFFFFF;
  }
  static int navigationBackground(boolean dark, int sdk) {
    // Android 7 cannot draw dark navigation icons; keep its navigation
    // region dark rather than displaying white icons on white.
    return background(dark || sdk < 26);
  }
}

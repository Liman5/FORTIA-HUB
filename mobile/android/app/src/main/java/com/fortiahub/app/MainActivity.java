package com.fortiahub.app;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.graphics.Insets;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override public void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    WebView view = getBridge().getWebView();
    view.getSettings().setAllowFileAccess(false);
    view.getSettings().setMediaPlaybackRequiresUserGesture(true);
    ViewCompat.setOnApplyWindowInsetsListener(view, (v, windows) -> {
      Insets bars = windows.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
      v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
      return windows;
    });
    ViewCompat.requestApplyInsets(view);
  }
}
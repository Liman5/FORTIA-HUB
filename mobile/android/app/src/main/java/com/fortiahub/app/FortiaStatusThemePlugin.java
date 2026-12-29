package com.fortiahub.app;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "FortiaStatusTheme")
public class FortiaStatusThemePlugin extends Plugin {
  @PluginMethod public void setTheme(PluginCall call) {
    Boolean dark = call.getBoolean("dark");
    if (dark == null) { call.reject("Invalid appearance"); return; }
    getBridge().executeOnMainThread(() -> {
      if (!(getActivity() instanceof MainActivity) ||
          !OfflineLibraryPolicy.site(getBridge().getWebView().getUrl())) {
        call.reject("Unavailable appearance");
        return;
      }
      ((MainActivity) getActivity()).setStatusTheme(dark);
      call.resolve();
    });
  }
}

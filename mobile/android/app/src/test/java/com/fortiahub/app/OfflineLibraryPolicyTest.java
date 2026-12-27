package com.fortiahub.app;
import org.junit.Test;
import static org.junit.Assert.*;

public class OfflineLibraryPolicyTest {
  @Test public void onlyBundledPublicAssetsAreServed() {
    assertEquals("fortia-offline/offline-library.html", OfflineLibraryPolicy.asset("GET", OfflineLibraryPolicy.SHELL));
    assertEquals("fortia-offline/offline-reader/pdf.worker.min.mjs", OfflineLibraryPolicy.asset("GET", OfflineLibraryPolicy.ORIGIN + "/offline-reader/pdf.worker.min.mjs"));
    for (String path : new String[]{"/library", "/api/auth/session", "/api/academy/lessons/media/id", "/offline-library.js?x=1", "/offline-reader/../offline-library.js", "/offline-reader/%70df.min.mjs"}) {
      assertNull(path, OfflineLibraryPolicy.asset("GET", OfflineLibraryPolicy.ORIGIN + path));
    }
    assertNull(OfflineLibraryPolicy.asset("POST", OfflineLibraryPolicy.SHELL));
  }
  @Test public void originCannotBeConfusedOrSubstituted() {
    for (String url : new String[]{"http://www.fortiahub.com/offline-library.html", "https://localhost/offline-library.html",
        "https://www.fortiahub.com.evil.invalid/offline-library.html", "https://www.fortiahub.com:444/offline-library.html",
        "https://other@www.fortiahub.com/offline-library.html", "https://www.fortiahub.com@evil.invalid/offline-library.html"}) {
      assertNull(url, OfflineLibraryPolicy.asset("GET", url));
      assertFalse(OfflineLibraryPolicy.shouldRecover(url, true, true, false));
    }
  }
  @Test public void recoverOnlyMainFrameNetworkFailureAndAvoidLoop() {
    assertTrue(OfflineLibraryPolicy.shouldRecover(OfflineLibraryPolicy.ORIGIN + "/library", true, true, false));
    assertFalse(OfflineLibraryPolicy.shouldRecover(OfflineLibraryPolicy.SHELL, true, true, true));
    assertTrue(OfflineLibraryPolicy.shouldRecover(OfflineLibraryPolicy.SHELL, true, true, false));
    assertFalse(OfflineLibraryPolicy.shouldRecover(OfflineLibraryPolicy.ORIGIN + "/library", false, true, false));
    assertFalse(OfflineLibraryPolicy.shouldRecover(OfflineLibraryPolicy.ORIGIN + "/library", true, false, false));
  }
}

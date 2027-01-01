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
  @Test public void activeUnvalidatedOrUnknownNetworkIsNotOffline() {
    assertEquals(OfflineLibraryPolicy.NetworkState.POSSIBLE,
        OfflineLibraryPolicy.networkState(true,true,true,true,false));
    assertEquals(OfflineLibraryPolicy.NetworkState.POSSIBLE,
        OfflineLibraryPolicy.networkState(true,true,false,false,false));
    assertEquals(OfflineLibraryPolicy.NetworkState.POSSIBLE,
        OfflineLibraryPolicy.networkState(false,false,false,false,false));
    assertEquals(OfflineLibraryPolicy.NetworkState.VALIDATED,
        OfflineLibraryPolicy.networkState(true,true,true,true,true));
    assertEquals(OfflineLibraryPolicy.NetworkState.OFFLINE,
        OfflineLibraryPolicy.networkState(true,false,false,false,false));
    assertEquals(OfflineLibraryPolicy.NetworkState.OFFLINE,
        OfflineLibraryPolicy.networkState(true,true,true,false,false));
    assertFalse(OfflineLibraryPolicy.shouldUsePackagedAsset(OfflineLibraryPolicy.NetworkState.POSSIBLE,false));
    assertFalse(OfflineLibraryPolicy.shouldUsePackagedAsset(OfflineLibraryPolicy.NetworkState.VALIDATED,false));
    assertTrue(OfflineLibraryPolicy.shouldUsePackagedAsset(OfflineLibraryPolicy.NetworkState.POSSIBLE,true));
  }

  @Test public void foregroundAlwaysPreservesPageAndOnlyDefiniteOfflineColdStartRedirects() {
    for (OfflineLibraryPolicy.NetworkState network : OfflineLibraryPolicy.NetworkState.values()) {
      assertFalse(OfflineLibraryPolicy.shouldLaunchReader(false,network));
    }
    assertFalse(OfflineLibraryPolicy.shouldLaunchReader(true,OfflineLibraryPolicy.NetworkState.POSSIBLE));
    assertFalse(OfflineLibraryPolicy.shouldLaunchReader(true,OfflineLibraryPolicy.NetworkState.VALIDATED));
    assertTrue(OfflineLibraryPolicy.shouldLaunchReader(true,OfflineLibraryPolicy.NetworkState.OFFLINE));
  }

  @Test public void offlineNavigationSelectsOnlyFixedLocalTabs() {
    assertEquals("home", OfflineLibraryPolicy.localView(OfflineLibraryPolicy.ORIGIN+"/"));
    assertEquals("library", OfflineLibraryPolicy.localView(OfflineLibraryPolicy.ORIGIN+"/library?onglet=receipts"));
    assertEquals("messages", OfflineLibraryPolicy.localView(OfflineLibraryPolicy.ORIGIN+"/messages?c=fixture"));
    assertEquals("account", OfflineLibraryPolicy.localView(OfflineLibraryPolicy.ORIGIN+"/member"));
    assertEquals("cart", OfflineLibraryPolicy.localView(OfflineLibraryPolicy.ORIGIN+"/cart"));
    assertEquals("home", OfflineLibraryPolicy.localView("https://www.fortiahub.com.evil.invalid/messages"));
  }

  @Test public void retryAttemptsRealNavigationOnPossibleInternetAndDoesNotReopenTwice() {
    String retry=OfflineLibraryPolicy.ORIGIN+"/library?onglet=courses";
    OfflineLibraryPolicy.ReaderState reader=new OfflineLibraryPolicy.ReaderState();
    assertTrue(reader.enter());
    assertFalse(reader.enter());
    // The prior main frame may emit a late commit while the local shell is loading.
    reader.networkPageCommitted(retry,retry);
    assertTrue(reader.isOpen());
    reader.networkPageCommitted(OfflineLibraryPolicy.SHELL,OfflineLibraryPolicy.SHELL);
    // Offline retry remains in the reader; subresource errors cannot redirect.
    assertTrue(OfflineLibraryPolicy.shouldHoldOfflineNavigation(retry,"GET",true,OfflineLibraryPolicy.NetworkState.OFFLINE));
    reader.leaveForNavigation(retry,"GET",true,OfflineLibraryPolicy.NetworkState.OFFLINE);
    assertTrue(reader.isOpen());
    assertFalse(OfflineLibraryPolicy.shouldRecover(retry,true,true,reader.isOpen()));
    assertFalse(OfflineLibraryPolicy.shouldHoldOfflineNavigation(retry,"GET",false,OfflineLibraryPolicy.NetworkState.OFFLINE));
    assertFalse(OfflineLibraryPolicy.shouldHoldOfflineNavigation(retry,"POST",true,OfflineLibraryPolicy.NetworkState.OFFLINE));
    // Even without VALIDATED, a real GET retry is allowed. If the transport
    // genuinely fails it may return to the local library exactly once.
    assertFalse(OfflineLibraryPolicy.shouldHoldOfflineNavigation(retry,"GET",true,OfflineLibraryPolicy.NetworkState.POSSIBLE));
    reader.leaveForNavigation(retry,"GET",true,OfflineLibraryPolicy.NetworkState.POSSIBLE);
    assertFalse(reader.isOpen());
    assertFalse(OfflineLibraryPolicy.shouldRecover(retry,true,false,reader.isOpen()));
    assertTrue(OfflineLibraryPolicy.shouldRecover(retry,true,true,reader.isOpen()));
    assertTrue(reader.enter());
    assertFalse(reader.enter());
    reader.leaveForNavigation(retry,"GET",true,OfflineLibraryPolicy.NetworkState.VALIDATED);
    assertFalse(reader.isOpen());
  }
}
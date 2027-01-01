package com.fortiahub.app;

import org.junit.Test;
import static org.junit.Assert.*;

public class CaptureProtectionPolicyTest {
  private final String home="https://www.fortiahub.com/", lesson=home+"course/fixture/learn?lesson=1", library=home+"library";
  private final String a="0123456789abcdef0123456789abcdef", b="abcdef0123456789abcdef0123456789";

  @Test public void startupAndNavigationRemainSecureUntilActualCommit(){
    CaptureProtectionPolicy state=new CaptureProtectionPolicy();
    assertTrue(state.secure());
    state.started(home);
    assertFalse(state.committed(library,home));assertTrue(state.secure());
    assertTrue(state.committed(home,home));assertFalse(state.secure());
    state.started(lesson);assertTrue(state.secure());
    assertFalse(state.committed(home,home));assertTrue(state.secure());
    assertTrue(state.committed(lesson,lesson));assertTrue(state.secure());
    assertTrue(state.acquire(lesson,a));
    assertFalse(state.releasePackaged(lesson,a));assertTrue(state.secure());
    state.started(library);assertTrue(state.secure());
    assertFalse(state.committed(lesson,library));assertTrue(state.secure());
    assertTrue(state.committed(library,library));assertFalse(state.secure());
  }
  @Test public void nativeHttpRedirectStillWaitsForExactDestinationCommit(){
    CaptureProtectionPolicy state=new CaptureProtectionPolicy();
    state.started(lesson);assertTrue(state.secure());
    String login=home+"login?next=course";
    assertFalse(state.redirected("https://evil.invalid/"));
    assertTrue(state.redirected(login));
    assertFalse(state.committed(lesson,login));assertTrue(state.secure());
    assertTrue(state.committed(login,login));assertFalse(state.secure());
    assertFalse(state.redirected(lesson));
  }
  @Test public void spaHistorySpoofCannotDisableSecureDocument(){
    CaptureProtectionPolicy state=new CaptureProtectionPolicy();
    state.started(home);assertTrue(state.committed(home,home));
    assertFalse(state.history(lesson));assertTrue(state.secure());
    assertTrue(state.acquire(lesson,a));
    assertTrue(state.history(home));assertTrue(state.secure());
    assertTrue(state.shouldReplaceRemote(home,a));
    assertFalse(state.releasePackaged(home,a));
    assertFalse(state.committed(home,home));assertTrue(state.secure());
    state.started(home);assertTrue(state.secure());
    assertTrue(state.committed(home,home));assertFalse(state.secure());
  }
  @Test public void courseReaderRouteIsExactTrustedAndIncludesQueryTrailingSlash(){
    assertTrue(CaptureProtectionPolicy.readerRoute(lesson));
    assertTrue(CaptureProtectionPolicy.readerRoute(home+"course/arbitrary%20slug/learn/"));
    assertTrue(CaptureProtectionPolicy.readerRoute(OfflineLibraryPolicy.SHELL));
    assertFalse(CaptureProtectionPolicy.readerRoute(home+"course/fixture"));
    assertFalse(CaptureProtectionPolicy.readerRoute(home+"messages"));
    assertFalse(CaptureProtectionPolicy.readerRoute("https://www.fortiahub.com.evil.invalid/course/a/learn"));
    assertFalse(CaptureProtectionPolicy.readerRoute("https://www.fortiahub.com:443/course/a/learn"));
    assertFalse(CaptureProtectionPolicy.readerRoute("https://evil@www.fortiahub.com/course/a/learn"));
  }
  @Test public void onlyPackagedShellCanReleaseCurrentLeaseAfterNavigationFence(){
    CaptureProtectionPolicy state=new CaptureProtectionPolicy();
    state.nativePackagedStart();assertTrue(state.secure());
    state.started(OfflineLibraryPolicy.SHELL);
    assertTrue(state.committed(OfflineLibraryPolicy.SHELL,OfflineLibraryPolicy.SHELL));assertFalse(state.secure());
    assertFalse(state.acquire("https://evil.invalid/",a));
    assertFalse(state.acquire(OfflineLibraryPolicy.SHELL,"x"));
    assertTrue(state.acquire(OfflineLibraryPolicy.SHELL,a));assertTrue(state.secure());
    assertTrue(state.mayReleasePackaged(OfflineLibraryPolicy.SHELL,a));
    assertTrue(state.acquire(OfflineLibraryPolicy.SHELL,b));assertFalse(state.releasePackaged(OfflineLibraryPolicy.SHELL,a));
    assertTrue(state.secure());assertTrue(state.releasePackaged(OfflineLibraryPolicy.SHELL,b));assertFalse(state.secure());
    state.acquire(OfflineLibraryPolicy.SHELL,a);state.started(lesson);
    assertFalse(state.releasePackaged(OfflineLibraryPolicy.SHELL,a));assertTrue(state.secure());
    assertTrue(state.committed(lesson,lesson));assertTrue(state.secure());
  }
  @Test public void remoteOfflineShellHasNoJavascriptUnlock(){
    CaptureProtectionPolicy state=new CaptureProtectionPolicy();
    state.started(OfflineLibraryPolicy.SHELL);assertTrue(state.committed(OfflineLibraryPolicy.SHELL,OfflineLibraryPolicy.SHELL));
    assertTrue(state.acquire(OfflineLibraryPolicy.SHELL,a));assertTrue(state.secure());
    assertFalse(state.mayReleasePackaged(OfflineLibraryPolicy.SHELL,a));assertFalse(state.releasePackaged(OfflineLibraryPolicy.SHELL,a));
    assertTrue(state.secure());
  }
  @Test public void leaseBeforePackagedCommitPreservedUntilLocalClose(){
    CaptureProtectionPolicy state=new CaptureProtectionPolicy();
    state.nativePackagedStart();state.started("data:text/html");
    assertTrue(state.acquire(OfflineLibraryPolicy.SHELL,a));
    assertFalse(state.releasePackaged(OfflineLibraryPolicy.SHELL,a));
    assertTrue(state.committed(OfflineLibraryPolicy.SHELL,OfflineLibraryPolicy.SHELL));assertTrue(state.secure());
    assertTrue(state.releasePackaged(OfflineLibraryPolicy.SHELL,a));assertFalse(state.secure());
  }
}

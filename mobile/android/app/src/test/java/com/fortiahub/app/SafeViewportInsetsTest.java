package com.fortiahub.app;

import static org.junit.Assert.assertEquals;
import androidx.core.graphics.Insets;
import org.junit.Test;

public class SafeViewportInsetsTest {
  @Test public void portraitKeepsTopAndGestureBar() {
    Insets system = Insets.of(0, 38, 0, 24);
    assertEquals(system, SafeViewportInsets.resolve(system, Insets.NONE, false));
  }

  @Test public void visibleKeyboardReplacesRatherThanAddsNavigationInset() {
    Insets system = Insets.of(0, 38, 0, 24);
    assertEquals(Insets.of(0, 38, 0, 300),
      SafeViewportInsets.resolve(system, Insets.of(0, 0, 0, 300), true));
    assertEquals(system, SafeViewportInsets.resolve(system, Insets.of(0, 0, 0, 300), false));
  }

  @Test public void landscapeAndCutoutArePreserved() {
    Insets system = Insets.of(44, 28, 30, 0);
    assertEquals(Insets.of(44, 28, 30, 200),
      SafeViewportInsets.resolve(system, Insets.of(0, 0, 0, 200), true));
  }

  @Test public void keyboardDoesNotRemoveLargerSystemInsets() {
    Insets system = Insets.of(0, 30, 0, 44);
    assertEquals(system, SafeViewportInsets.resolve(system, Insets.of(0, 0, 0, 20), true));
  }

  @Test public void immersiveWindowHasNoArtificialMargin() {
    assertEquals(Insets.NONE, SafeViewportInsets.resolve(Insets.NONE, Insets.NONE, false));
  }
}

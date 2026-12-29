package com.fortiahub.app;

import org.junit.Test;
import static org.junit.Assert.*;

public class StatusBarThemeTest {
  @Test public void parsesOnlyExplicitLocalAppearance() {
    assertEquals(Boolean.TRUE, StatusBarTheme.parseStored("\"true\""));
    assertEquals(Boolean.FALSE, StatusBarTheme.parseStored("\"false\""));
    for (String invalid : new String[]{null, "null", "false", "\"unknown\"", "{}"}) {
      assertNull(StatusBarTheme.parseStored(invalid));
    }
  }
  @Test public void statusBarUsesWhiteOrNavy() {
    assertEquals(0xFFFFFFFF, StatusBarTheme.background(false));
    assertEquals(0xFF021231, StatusBarTheme.background(true));
  }
}

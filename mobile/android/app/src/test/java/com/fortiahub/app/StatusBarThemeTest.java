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
  @Test public void acceptsOnlyTwoNativeObserverMessages() {
    assertEquals(Boolean.TRUE, StatusBarTheme.parseMessage("dark"));
    assertEquals(Boolean.FALSE, StatusBarTheme.parseMessage("light"));
    for (String value : new String[]{null, "true", "false", "DARK", "red", "{}"}) {
      assertNull(StatusBarTheme.parseMessage(value));
    }
  }
  @Test public void legacyNavigationRemainsReadable() {
    assertEquals(0xFF021231, StatusBarTheme.navigationBackground(false, 24));
    assertEquals(0xFF021231, StatusBarTheme.navigationBackground(false, 25));
    assertEquals(0xFFFFFFFF, StatusBarTheme.navigationBackground(false, 26));
    assertEquals(0xFFFFFFFF, StatusBarTheme.navigationBackground(false, 36));
    assertEquals(0xFF021231, StatusBarTheme.navigationBackground(true, 36));
  }
  @Test public void statusBarUsesWhiteOrNavy() {
    assertEquals(0xFFFFFFFF, StatusBarTheme.background(false));
    assertEquals(0xFF021231, StatusBarTheme.background(true));
  }
}

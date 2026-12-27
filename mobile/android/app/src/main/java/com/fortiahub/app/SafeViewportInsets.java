package com.fortiahub.app;

import androidx.core.graphics.Insets;

/** The system bars/cutout and visible keyboard occupy overlapping screen space. */
final class SafeViewportInsets {
  private SafeViewportInsets() {}

  static Insets resolve(Insets barsAndCutout, Insets ime, boolean imeVisible) {
    // Preserve every safe edge and never add the keyboard to the navigation bar.
    return imeVisible ? Insets.max(barsAndCutout, ime) : barsAndCutout;
  }
}

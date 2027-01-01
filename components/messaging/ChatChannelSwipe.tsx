"use client";

import { useRef, type ReactNode, type TouchEvent } from "react";
import { isNativeAndroid } from "@/lib/services/nativePush";

type Gesture = { id: number; x: number; y: number; at: number };
type Direction = "left" | "right";

export function chatSwipeDirection(dx: number, dy: number, elapsed: number): Direction | null {
  if (elapsed > 700 || elapsed < 0 || Math.abs(dx) < 75 || Math.abs(dx) < Math.abs(dy) * 1.6) return null;
  return dx < 0 ? "left" : "right";
}

/** Only the chat panes participate, not the composer, tabs, dialogs or controls. */
export function ChatChannelSwipe({ assistance, onSwitch, children }: {
  assistance: boolean; onSwitch: () => void; children: ReactNode;
}) {
  const start = useRef<Gesture | null>(null);
  const suppressUntil = useRef(0);

  function onStart(event: TouchEvent) {
    start.current = null;
    if (!isNativeAndroid() || event.touches.length !== 1) return;
    suppressUntil.current = 0;
    const target = event.target instanceof Element ? event.target : null;
    if (!target || !target.closest("[data-chat-swipe-zone]") || target.closest("[role=dialog], [role=menu], input, textarea, select, label, a, [contenteditable=true]")) return;
    const button = target.closest("button");
    if (button && !button.hasAttribute("data-chat-swipe-row")) return;
    const finger = event.touches[0];
    // Leave the system's Android edge-back gesture available.
    if (finger.clientX < 18 || finger.clientX > window.innerWidth - 18) return;
    start.current = { id: finger.identifier, x: finger.clientX, y: finger.clientY, at: Date.now() };
  }

  function onEnd(event: TouchEvent) {
    const origin = start.current;
    start.current = null;
    if (!origin || event.touches.length || window.getSelection()?.toString()) return;
    const finger = Array.from(event.changedTouches).find(touch => touch.identifier === origin.id);
    if (!finger) return;
    const direction = chatSwipeDirection(finger.clientX - origin.x, finger.clientY - origin.y, Date.now() - origin.at);
    if (direction !== (assistance ? "right" : "left")) return;
    if (event.cancelable) event.preventDefault();
    suppressUntil.current = Date.now() + 500;
    onSwitch();
  }

  return <div style={{display:"contents"}} onTouchStartCapture={onStart}
    onTouchMoveCapture={event=>{if(event.touches.length!==1)start.current=null;}}
    onTouchEndCapture={onEnd} onTouchCancelCapture={()=>{start.current=null;}}
    onClickCapture={event=>{if(Date.now()<suppressUntil.current){event.preventDefault();event.stopPropagation();}}}>
    {children}
  </div>;
}

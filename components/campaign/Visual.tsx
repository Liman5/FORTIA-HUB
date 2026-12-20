"use client";
import { useRef } from "react";
import type { Campaign } from "@/lib/data/campaigns";
import { channels, hasDecoration, themes } from "@/lib/data/campaigns";
import css from "./Display.module.css";

export function Decoration({ c, placement = "creative" }: {
  c: Campaign;
  placement?: "header" | "creative";
}) {
  if (!hasDecoration(c)) return null;
  const custom = c.theme === "Personnalisé";
  return (
    <div
      aria-hidden
      className={css.trim}
      data-header-decoration={placement === "header" ? "" : undefined}
      data-placement={placement}
      data-intensity={c.intensity}
      data-motion={c.animated}
      data-custom={custom}
      style={{
        "--trim-art": `url(${JSON.stringify(custom
          ? c.image
          : "/fortia-banners/trim-" + themes.indexOf(c.theme) + ".svg")})`,
      } as React.CSSProperties}
    />
  );
}
type Props = {
  c: Campaign;
  seconds?: number;
  now: number;
  close?: () => void;
  click?: () => void;
  move?: (x: number, y: number) => void;
};
export function Creative({ c, seconds, now, close, click, move }: Props) {
  const drag = useRef<number[]>([]);
  const launch = c.channel === channels[0];
  const poster = c.layout === "Affiche complète";
  const crop = {
    objectPosition: c.x + "% " + c.y + "%",
    transformOrigin: c.x + "% " + c.y + "%",
    transform: "scale(" + c.zoom / 100 + ")",
  };
  const left = Math.max(0, Math.ceil((Date.parse(c.end) - now) / 1000));
  const style = {
    backgroundColor: c.background,
    color: c.foreground,
    "--gold": c.accent,
    "--base": c.background,
  } as React.CSSProperties;
  const art = c.image && (
    <div
      className={css.photo}
      style={{
        touchAction: move ? "none" : "auto",
        cursor: move ? "grab" : "auto",
      }}
      onPointerDown={(e) => {
        if (!move) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = [e.clientX, e.clientY, c.x, c.y];
      }}
      onPointerMove={(e) => {
        if (!move || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const [x, y, a, b] = drag.current;
        const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
        move(
          clamp(
            a +
              (100 * (x - e.clientX)) /
                e.currentTarget.getBoundingClientRect().width,
          ),
          clamp(
            b +
              (100 * (y - e.clientY)) /
                e.currentTarget.getBoundingClientRect().height,
          ),
        );
      }}
    >
      <img
        fetchPriority={launch ? "high" : "auto"}
        src={c.image}
        alt=""
        draggable={false}
        style={crop}
      />
      {launch && c.video && (
        <video
          key={c.video}
          autoPlay
          muted
          playsInline
          loop
          poster={c.image}
          src={c.video}
          style={crop}
          onError={(e) => {
            e.currentTarget.hidden = true;
          }}
        />
      )}
    </div>
  );
  const action = (href: string) => ({
    href: click ? href : undefined,
    onClick: click,
    rel: "noreferrer",
  });
  return (
    <section
      className={launch ? css.screen : css.card}
      data-layout={c.layout}
      data-motion={c.animated}
      style={style}
    >
      {launch && art}
      {launch && !poster && c.logo && (
        <div className={css.brand}>
          <img src="/pwa-96x96.png" alt="" />
          FORTIA <b>HUB</b>
        </div>
      )}
      <button
        type="button"
        autoFocus={!!close}
        aria-label={launch ? "Passer" : "Fermer"}
        className={css.skip}
        data-light={c.lightSkip}
        onClick={close}
      >
        {launch
          ? "Passer" +
            (c.countdown ? " (" + (seconds ?? c.duration) + "s)" : "")
          : "✕"}
      </button>
      <div
        className={css.copy}
        style={{
          textAlign: c.align,
          marginBottom: launch ? c.offset + "cqh" : 0,
        }}
      >
        {!launch && c.layout !== "Annonce" && art}
        {!poster && (
          <>
            {c.layout === "Fêtes" && <Decoration c={c} />}
            {c.title && <h2>{c.title}</h2>}
            {c.description && <p>{c.description}</p>}
            {!launch && c.countdown && c.end && (
              <strong>
                {Math.floor(left / 86400)} j ·{" "}
                {[
                  Math.floor(left / 3600) % 24,
                  Math.floor(left / 60) % 60,
                  left % 60,
                ]
                  .map((v) => String(v).padStart(2, "0"))
                  .join(" : ")}
              </strong>
            )}
            {c.links.map((link) => (
              <a className={css.link} key={link.href} {...action(link.href)}>
                {link.title} ↗
              </a>
            ))}
          </>
        )}
        {c.button && (
          <div style={{ textAlign: c.position }}>
            <a
              className={css.cta}
              {...action(c.href)}
              style={{ fontSize: c.size, borderRadius: c.radius }}
            >
              {c.label} →
            </a>
          </div>
        )}
      </div>
    </section>
  );
}

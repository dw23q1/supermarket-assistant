// Motion helpers (Web Animations API, no library). Durations, curves and distances come
// from the --motion-* variables in web/motion.css. Only transform and opacity are animated.
// With Reduce Motion on, every slide becomes a plain fade.

const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const num = (name) => parseFloat(cssVar(name)) || 0;
export const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const FADE_IN = [{ opacity: 0 }, { opacity: 1 }];
const FADE_OUT = [{ opacity: 1 }, { opacity: 0 }];

/** Run one animation; resolves when it ends (or is cancelled). */
function run(el, frames, { speed = "base", exit = false, delay = 0, keep = false } = {}) {
  if (!el?.animate) return Promise.resolve();
  const a = el.animate(frames, {
    duration: num(`--motion-${speed}`), delay,
    easing: cssVar(exit ? "--motion-ease-in" : "--motion-ease-out"),
    fill: keep ? "forwards" : "backwards",
  });
  return a.finished.catch(() => {});
}

const slide = (from, to) => (reduced() ? null : [{ transform: from }, { transform: to }]);

export function cancel(el) { el?.getAnimations?.().forEach((a) => a.cancel()); }

export const fadeIn = (el, speed = "fast") => run(el, FADE_IN, { speed });
export const fadeOut = (el, speed = "fast") => run(el, FADE_OUT, { speed, exit: true, keep: true });

/** Fade in and rise a few pixels (list items, small content). */
export function riseIn(el, { delay = 0, speed = "base" } = {}) {
  const rise = num("--motion-rise");
  return run(el, [{ opacity: 0, transform: `translateY(${rise}px)` }, { opacity: 1, transform: "none" }], { delay, speed });
}

const onScreen = (r) => r.bottom > 0 && r.top < innerHeight;

/** Items fade in one after another; delays add up to at most --motion-stagger-total. */
export function stagger(els) {
  const visible = [...els].filter((el) => onScreen(el.getBoundingClientRect()));
  const total = num("--motion-stagger-total");
  const step = visible.length > 1 ? Math.min(30, total / (visible.length - 1)) : 0;
  visible.forEach((el, i) => riseIn(el, { delay: Math.min(i * step, total) }));
}

/**
 * Animate a re-render as a reorder (FLIP): items keyed by data-id glide from their old
 * position to the new one; new items fade in. `mutate` does the actual re-render.
 */
export function reorder(getItems, mutate, container) {
  const before = new Map([...getItems()].map((el) => [el.dataset.id, el.getBoundingClientRect()]));
  mutate();
  if (reduced()) { run(container?.(), [{ opacity: 0.4 }, { opacity: 1 }], { speed: "fast" }); return; }
  for (const el of getItems()) {
    const now = el.getBoundingClientRect();
    const old = before.get(el.dataset.id);
    if (!old) { if (onScreen(now)) riseIn(el, { speed: "slow" }); continue; }
    let dx = old.left - now.left, dy = old.top - now.top;
    if ((!dx && !dy) || (!onScreen(now) && !onScreen(old))) continue;
    // Coming from (or going to) far off screen: travel at most a third of the screen and fade, so
    // the grid never looks empty mid-way.
    const far = Math.abs(dy) > innerHeight / 3;
    if (far) dy = Math.sign(dy) * innerHeight / 3;
    run(el, [{ transform: `translate(${far ? 0 : dx}px, ${dy}px)`, opacity: far ? 0 : 1 }, { transform: "none", opacity: 1 }], { speed: "slow" });
  }
}

/** Segment pill slides from the previous option to the current one. */
export function slidePill(pill, fromIndex, toIndex) {
  const frames = slide(`translateX(${fromIndex * 100}%)`, `translateX(${toIndex * 100}%)`);
  if (frames) run(pill, frames, { speed: "base" });
}

/** Little scale bump when something is added. */
export function pop(el) {
  if (!reduced()) run(el, [{ transform: "scale(1)" }, { transform: "scale(1.12)" }, { transform: "scale(1)" }], { speed: "slow" });
}

// ------------------------------------------------------------ sheets and pages
// kind "panel": bottom sheet, slides up / down. kind "page": full screen, slides in from / out to the right.
const OFF = { panel: "translateY(100%)", page: "translateX(100%)" };

export function backdropIn(sheet) { cancel(sheet); return run(sheet, FADE_IN, { speed: "base" }); }
export function backdropOut(sheet) { return run(sheet, FADE_OUT, { speed: "base", exit: true, keep: true }); }

export function enter(box, kind) {
  return run(box, slide(OFF[kind], "none") || FADE_IN, { speed: "slow" });
}

export function leave(box, kind) {
  const from = box.style.transform || "none"; // may be mid-drag
  return run(box, slide(from, OFF[kind]) || FADE_OUT, { speed: "base", exit: true, keep: true });
}

/** Cooking step content comes in from the right (dir 1, next) or the left (dir -1, back). */
export function stepIn(el, dir) {
  const d = num("--motion-step") * dir;
  return run(el, [{ opacity: 0, transform: `translateX(${d}px)` }, { opacity: 1, transform: "none" }], { speed: "base" });
}

export function progress(bar, from, to) {
  bar.style.transform = `scaleX(${to})`;
  if (from !== to) run(bar, [{ transform: `scaleX(${from})` }, { transform: `scaleX(${to})` }], { speed: "slow" });
}

/** Drag a panel down from its top (when not scrolled) to close it; short drags spring back. */
export function swipeToClose(panel, close) {
  let y0 = null, t0 = 0, dy = 0;
  panel.addEventListener("touchstart", (e) => {
    if (panel.scrollTop > 0 || e.touches.length > 1) return;
    y0 = e.touches[0].clientY; t0 = e.timeStamp; dy = 0;
  }, { passive: true });
  panel.addEventListener("touchmove", (e) => {
    if (y0 === null) return;
    dy = e.touches[0].clientY - y0;
    if (dy <= 0) { panel.style.transform = ""; if (dy < -6) y0 = null; return; } // scrolling up: let it scroll
    e.preventDefault();
    panel.style.transform = `translateY(${dy}px)`;
  }, { passive: false });
  const end = (e) => {
    if (y0 === null) return;
    y0 = null;
    const fast = dy > 30 && dy / Math.max(1, e.timeStamp - t0) > 0.5;
    if (dy > num("--motion-swipe-close") || fast) { close(); return; }
    const from = panel.style.transform;
    panel.style.transform = "";
    if (from) run(panel, [{ transform: from }, { transform: "none" }], { speed: "fast" });
  };
  panel.addEventListener("touchend", end);
  panel.addEventListener("touchcancel", end);
}

// ------------------------------------------------------------ toast
export function toastIn(el) {
  cancel(el);
  return run(el, slide("translate(-50%, -12px)", "translate(-50%, 0)")?.map((f, i) => ({ ...f, opacity: i })) || FADE_IN, { speed: "base" });
}
export const toastOut = (el) => run(el, FADE_OUT, { speed: "fast", exit: true, keep: true });

// ------------------------------------------------------------ dish detail: zoom from / to the card photo
// The panel scales uniformly (no distortion) so that its photo starts exactly over the card's photo,
// then grows into place. Closing reverses it into the card. Reduce Motion: plain fade.
function photoTransform(box, img, rect) {
  const to = box.getBoundingClientRect();
  // No photo in the detail: map the top 3:2 area of the panel onto the card photo instead.
  const target = img?.getBoundingClientRect() || { left: to.left, top: to.top, width: to.width, height: (to.width * 2) / 3 };
  const s = rect.width / target.width;
  const x = rect.left - to.left - (target.left - to.left) * s;
  const y = rect.top + (rect.height - target.height * s) / 2 - to.top - (target.top - to.top) * s;
  return `translate(${x}px, ${y}px) scale(${s})`;
}

export function zoomIn(box, img, rect) {
  if (reduced() || !rect) return enter(box, "panel");
  box.style.transformOrigin = "0 0";
  const from = photoTransform(box, img, rect);
  return run(box, [{ transform: from, opacity: 0 }, { opacity: 1, offset: 0.12 }, { transform: "none", opacity: 1 }], { speed: "slow" })
    .then(() => { box.style.transformOrigin = ""; });
}

export function zoomOut(box, img, rect) {
  if (reduced() || !rect) return leave(box, "panel");
  box.style.transformOrigin = "0 0";
  const to = photoTransform(box, img, rect);
  return run(box, [{ transform: "none", opacity: 1 }, { opacity: 1, offset: 0.6 }, { transform: to, opacity: 0 }], { speed: "base", exit: true, keep: true });
}

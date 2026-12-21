import { animate } from "animejs/animation";
import { createTimeline, type Timeline } from "animejs/timeline";
import { createScope, type Scope } from "animejs/scope";
import { splitText, type TextSplitter } from "animejs/text";
import { set, stagger } from "animejs/utils";

/**
 * Homepage motion, ported from the approved prototype. Every animation is created inside the
 * scope's `execute()`, so anime.js registers it and `dispose()` reverts everything at once.
 */

/** The accent variables are tweened on `:root`; no other selector may redeclare them. */
const ACCENTS = {
  fire: {
    "--accent": "#d9541a",
    "--accent-soft": "#fde9dc",
    "--accent-ink": "#3a1404",
    "--accent-strong": "#c14a17",
    "--accent-text": "#862a05"
  },
  ice: {
    "--accent": "#1678a8",
    "--accent-soft": "#dff2fb",
    "--accent-ink": "#06283a",
    "--accent-strong": "#14709d",
    "--accent-text": "#0c4e6f"
  }
} as const;

export type LobbyElement = keyof typeof ACCENTS;

const LOADER_DURATION_MS = 2400;
const LOADER_STATUS_READY = "森林、冰窟、火焰已就绪";
const LOADER_STATUS_LOADING = "正在准备森林、冰窟、火焰…";

/** Forest lights at 1/3, ice at 2/3, fire at 100. */
const STAGE_THRESHOLDS = [33, 66, 99];

export interface LobbyMotion {
  /** Whether the scope's `prefers-reduced-motion` query currently matches. */
  reduceMotion(): boolean;
  /** Pauses the entrance and loader animations while the lobby is hidden. */
  pause(): void;
  /** Resumes what `pause()` stopped. */
  resume(): void;
  /** Tween the page accent to the given element. */
  selectElement(element: LobbyElement): void;
  /** Button press feedback. */
  pulseButton(button: HTMLElement): void;
  /** Small pulse used when the room code becomes valid. */
  pulseJoin(button: HTMLElement): void;
  dispose(): void;
}

export function createLobbyMotion(): LobbyMotion {
  const root = document.documentElement;
  const ridges = document.querySelectorAll<SVGElement>(".ridge");
  const sun = document.querySelector<SVGElement>(".sun");
  const heading = document.querySelector<HTMLElement>("#lobby-title");
  const description = document.querySelector<HTMLElement>(".lobby-description");
  const card = document.querySelector<HTMLElement>("#lobby-form");
  const loader = document.querySelector<HTMLElement>(".loader");
  const loaderFill = document.querySelector<HTMLElement>(".loader-fill");
  const loaderBar = document.querySelector<HTMLElement>(".loader-track");
  const loaderPercent = document.querySelector<HTMLElement>(".loader-percent");
  const loaderStatus = document.querySelector<HTMLElement>(".loader-status");
  const loaderStages = document.querySelectorAll<HTMLElement>(".loader-stage");

  let entrance: Timeline | null = null;
  let loaderAnimation: ReturnType<typeof animate> | null = null;
  let split: TextSplitter | null = null;
  let paused = false;
  let disposed = false;
  let booted = false;

  function setPercent(value: number): void {
    const rounded = Math.round(value);
    if (loaderPercent) loaderPercent.textContent = String(rounded);
    loaderBar?.setAttribute("aria-valuenow", String(rounded));
  }

  function lightStages(value: number): void {
    loaderStages.forEach((stage, index) => {
      stage.classList.toggle("is-lit", value >= STAGE_THRESHOLDS[index]!);
    });
  }

  function runLoader(reduceMotion: boolean): void {
    loaderAnimation?.revert();
    loaderAnimation = null;
    if (!loaderFill) return;
    if (loaderStages.length === 0 && !loaderPercent && !loaderBar) return;
    set(loaderFill, { scaleX: 0 });
    setPercent(0);
    lightStages(0);
    if (loaderStatus) loaderStatus.textContent = LOADER_STATUS_LOADING;
    if (reduceMotion) {
      // Nothing moves, so the bar is written straight to its end state.
      set(loaderFill, { scaleX: 1 });
      setPercent(100);
      lightStages(100);
      if (loaderStatus) loaderStatus.textContent = LOADER_STATUS_READY;
      return;
    }
    // One continuous curve, no segments and no stalls: the bar never jumps.
    loaderAnimation = animate(loaderFill, {
      scaleX: [0, 1],
      duration: LOADER_DURATION_MS,
      ease: "inOutSine",
      onUpdate: (self) => {
        const value = Number(self.progress ?? 0) * 100;
        setPercent(value);
        lightStages(value);
      },
      onComplete: () => {
        setPercent(100);
        lightStages(100);
        if (loaderStatus) loaderStatus.textContent = LOADER_STATUS_READY;
      }
    });
    if (paused) loaderAnimation.pause();
  }

  function runEntrance(reduceMotion: boolean): void {
    entrance?.revert();
    entrance = null;
    if (!heading || !card || !description || !loader) return;

    // splitText writes inline styles, so the pre-entrance offset has to be set inline too.
    // `accessible` keeps a readable clone of the whole heading for screen readers.
    split?.revert();
    split = splitText(heading, { chars: { wrap: "clip" }, accessible: true });
    const chars = split.chars;

    if (reduceMotion) {
      set(chars, { y: "0%" });
      set([heading, description, card, loader, ...ridges, ...(sun ? [sun] : [])], {
        opacity: 1,
        y: 0,
        scale: 1
      });
      return;
    }

    set(chars, { y: "110%" });
    // Ridges rise from below the frame, then the title rises character by character. The h1
    // itself is unhidden in the same timeline so there is no frame where it is invisible while
    // its characters sit at their start offset. The backdrop is outside the lobby, so it may
    // be absent (for example when only the shell is mounted); skip the empty steps then.
    const backdrop = createTimeline({ defaults: { ease: "out(3)" } });
    if (ridges.length > 0) {
      backdrop.add(
        ridges,
        { y: [220, 0], opacity: [0, 1], duration: 1300, ease: "out(4)" },
        stagger(130, { start: 0 })
      );
    }
    if (sun) {
      backdrop.add(
        sun,
        { scale: [0.4, 1], opacity: [0, 0.85], duration: 1100, ease: "out(3)" },
        120
      );
    }
    entrance = backdrop
      .add(heading, { opacity: [0, 1], duration: 1 }, 300)
      .add(chars, { y: ["110%", "0%"], duration: 700, ease: "out(4)" }, stagger(28, { start: 320 }))
      .add(description, { opacity: [0, 1], y: [16, 0], duration: 520 }, "-=380")
      .add(card, { opacity: [0, 1], y: [26, 0], duration: 620 }, 380)
      .add(loader, { opacity: [0, 1], y: [14, 0], duration: 480 }, 700)
      .init();
    if (paused) entrance.pause();
  }

  /** Runs both performances inside the scope so anime.js registers them for `revert()`. */
  function perform(): void {
    scope.execute(() => {
      const reduceMotion = Boolean(scope.matches.reduceMotion);
      runEntrance(reduceMotion);
      runLoader(reduceMotion);
    });
  }

  /**
   * The heading is split only once the webfonts have loaded. Splitting earlier measures the
   * character boxes against the fallback font, and they jump when the real font arrives.
   */
  function boot(): void {
    if (disposed || booted) return;
    booted = true;
    window.clearTimeout(fallback);
    // The timeline now owns opacity/transform; drop the pre-paint hiding.
    root.classList.remove("js-boot");
    perform();
  }

  const scope: Scope = createScope({
    root,
    mediaQueries: { reduceMotion: "(prefers-reduced-motion: reduce)" }
  }).add((self) => {
    // The media query can flip while the page is open; rebuild from the top when it does.
    const list = self?.mediaQueryLists.reduceMotion;
    const onChange = (): void => {
      if (!disposed) perform();
    };
    list?.addEventListener("change", onChange);
    return () => list?.removeEventListener("change", onChange);
  });

  // Ask for the subsets explicitly: `document.fonts.ready` only settles once every face the
  // page has requested has loaded, and a face is requested lazily when text first uses it.
  for (const face of document.fonts ?? []) void face.load().catch(() => undefined);
  void (document.fonts?.ready ?? Promise.resolve()).then(boot);
  // Never leave the page blank if `document.fonts.ready` never settles.
  const fallback = window.setTimeout(boot, 1200);

  return {
    reduceMotion: () => Boolean(scope.matches.reduceMotion),
    pause() {
      paused = true;
      if (entrance && !entrance.completed) entrance.pause();
      if (loaderAnimation && !loaderAnimation.completed) loaderAnimation.pause();
    },
    resume() {
      paused = false;
      if (entrance && !entrance.completed) entrance.resume();
      if (loaderAnimation && !loaderAnimation.completed) loaderAnimation.resume();
    },
    selectElement(element) {
      scope.execute(() => {
        // The attribute is set for the CSS fallback; the accent itself is tweened on :root.
        root.dataset.element = element;
        const target = ACCENTS[element];
        if (scope.matches.reduceMotion) {
          set(root, { ...target });
        } else {
          animate(root, { ...target, duration: 450, ease: "inOut(3)" });
        }
        const option = document.querySelector<HTMLElement>(`.element-option.${element}`);
        if (option && !scope.matches.reduceMotion) {
          animate(option, { scale: [1, 1.04, 1], duration: 420, ease: "out(3)" });
        }
      });
    },
    pulseButton(button) {
      if (scope.matches.reduceMotion) return;
      scope.execute(() => {
        animate(button, { scale: [1, 0.97, 1], duration: 180, ease: "out(2)" });
      });
    },
    pulseJoin(button) {
      if (scope.matches.reduceMotion) return;
      scope.execute(() => {
        animate(button, { scale: [1, 1.05, 1], duration: 240, ease: "out(3)" });
      });
    },
    dispose() {
      disposed = true;
      window.clearTimeout(fallback);
      // Reverts every animation, the split heading and the media-query listener.
      scope.revert();
      split?.revert();
      split = null;
      entrance = null;
      loaderAnimation = null;
    }
  };
}

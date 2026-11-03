import "./hero-video";

const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");

const desktopPreview = window.matchMedia(
  "(min-width: 768px) and (min-height: 620px)"
);

const header = document.querySelector<HTMLElement>(".site-header");
const heroTrack = document.querySelector<HTMLElement>(".hero-track");
const featureTrack = document.querySelector<HTMLElement>(".feature-track");
const featureStack = featureTrack?.querySelector<HTMLElement>(".feature-stack");
const chapterCount = featureStack?.children.length ?? 0;
const collage = document.querySelector<HTMLElement>(".pause-section");
const habitCount = collage?.querySelector<HTMLElement>("[data-habit-count]");
const preview = document.querySelector<HTMLElement>(".preview-track");
const previewCount = preview?.querySelectorAll(".preview-card").length ?? 0;
const closing = document.querySelector<HTMLElement>(".closing-section");

const clampProgress = (progress: number) => Math.min(Math.max(progress, 0), 1);

const pinnedProgress = (bounds: DOMRect, frameHeight: number, inset = 0) =>
  clampProgress(
    (inset - bounds.top) / Math.max(bounds.height - frameHeight, 1)
  );

const setProgress = (element: HTMLElement, property: string, value: number) => {
  element.style.setProperty(property, value.toFixed(3));
};

let framePending = false;

const updateScroll = () => {
  framePending = false;
  header?.classList.toggle("is-scrolled", window.scrollY > 24);

  if (motionPreference.matches) {
    return;
  }

  const viewport = window.innerHeight;
  const collageBounds = collage?.getBoundingClientRect();
  const previewBounds = preview?.getBoundingClientRect();
  const closingBounds = closing?.getBoundingClientRect();

  if (featureTrack && featureStack) {
    const bounds = featureTrack.getBoundingClientRect();

    const inset =
      Number(getComputedStyle(featureStack).top.replace(/px$/u, "")) || 0;

    const progress = pinnedProgress(bounds, featureStack.offsetHeight, inset);
    setProgress(featureTrack, "--feature-progress", progress);
  }

  if (heroTrack) {
    setProgress(
      heroTrack,
      "--hero-progress",
      clampProgress(window.scrollY / (viewport * 0.45))
    );
  }

  if (collage && collageBounds && habitCount) {
    const progress = pinnedProgress(collageBounds, viewport);
    setProgress(collage, "--drift-progress", progress);
    habitCount.textContent = String(
      Math.round(clampProgress(progress / 0.62) * chapterCount)
    );
  }

  if (preview && previewBounds && desktopPreview.matches) {
    const progress = pinnedProgress(previewBounds, viewport);

    const position =
      clampProgress((progress - 0.26) / 0.68) * (previewCount + 1.2) - 1.1;

    setProgress(preview, "--preview-position", position);
    setProgress(
      preview,
      "--pattern-progress",
      0.2 + clampProgress(progress / 0.28) * 0.8
    );
  }

  if (closing && closingBounds) {
    const progress =
      (viewport - closingBounds.top) / (viewport + closingBounds.height);

    setProgress(closing, "--closing-progress", clampProgress(progress));
  }
};

const scheduleScrollUpdate = () => {
  if (!framePending) {
    framePending = true;
    window.requestAnimationFrame(updateScroll);
  }
};

document.documentElement.classList.add("has-motion");

window.addEventListener("scroll", scheduleScrollUpdate, { passive: true });

window.addEventListener("resize", scheduleScrollUpdate);

window.addEventListener("pageshow", scheduleScrollUpdate);

motionPreference.addEventListener("change", scheduleScrollUpdate);

updateScroll();

const mobileNavigation =
  document.querySelector<HTMLElement>(".mobile-navigation");

const menu =
  mobileNavigation?.querySelector<HTMLDetailsElement>(".mobile-menu");

if (mobileNavigation && menu) {
  mobileNavigation.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest("a")) {
      menu.open = false;
    }
  });

  mobileNavigation.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && menu.open) {
      menu.open = false;
      menu.querySelector("summary")?.focus();
    }
  });
}

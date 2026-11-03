import "./hero-video";

const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
const tabletViewport = window.matchMedia("(min-width: 1024px)");
const desktopViewport = window.matchMedia("(min-width: 1280px)");

const desktopPreview = window.matchMedia(
  "(min-width: 1024px) and (min-height: 620px)"
);

const header = document.querySelector<HTMLElement>(".site-header");
const heroTrack = document.querySelector<HTMLElement>(".hero-track");
const featureTrack = document.querySelector<HTMLElement>(".feature-track");

const chapterCount =
  featureTrack?.querySelectorAll(".feature-chapter").length ?? 0;

const collage = document.querySelector<HTMLElement>(".pause-section");
const habitCount = collage?.querySelector<HTMLElement>("[data-habit-count]");
const preview = document.querySelector<HTMLElement>(".preview-track");
const previewCount = preview?.querySelectorAll(".preview-card").length ?? 0;
const closing = document.querySelector<HTMLElement>(".closing-section");

const clampProgress = (progress: number) => Math.min(Math.max(progress, 0), 1);

const scrollProgress = (top: number, lead: number, distance: number) =>
  clampProgress((lead - top) / distance);

const easeOut = (progress: number) => 1 - (1 - progress) ** 2;

const setProgress = (element: HTMLElement, property: string, value: number) => {
  element.style.setProperty(property, value.toFixed(5));
};

const updateCollage = (
  element: HTMLElement,
  counter: HTMLElement,
  top: number,
  viewport: number
) => {
  const copySpan = (desktopViewport.matches ? 3 : 1.5) * viewport;
  const driftSpan = copySpan + viewport / 2;
  const drift = scrollProgress(top, viewport, driftSpan);
  const copy = scrollProgress(top, viewport / 2, copySpan);
  setProgress(element, "--drift-progress", drift);
  setProgress(element, "--collage-copy-time", copy * 11.6);

  const count = String(Math.round(clampProgress(copy / 0.48) * chapterCount));

  if (counter.textContent !== count) {
    counter.textContent = count;
  }
};

const updatePreview = (element: HTMLElement, top: number, viewport: number) => {
  const introDuration = 6;
  const cardsDuration = 4 + (previewCount - 1) * 1.5;
  const progress = scrollProgress(top, viewport / 2, 6 * viewport);
  const time = progress * (introDuration + cardsDuration);
  const intro = easeOut(clampProgress(time / introDuration));
  const cardTime = time - introDuration;
  setProgress(element, "--preview-intro", intro);
  setProgress(element, "--preview-card-time", cardTime);
  element.toggleAttribute(
    "data-preview-active",
    cardTime > cardsDuration * 0.1 && cardTime < cardsDuration * 0.9
  );
};

const readScrollLayout = () => {
  const scroll = window.scrollY;

  const measure = (element: HTMLElement | null) => {
    if (!element) {
      return null;
    }

    const { height, top } = element.getBoundingClientRect();

    return { height, top: top + scroll };
  };

  // The hero shares the pinned tracks' stable viewport units on mobile.
  const viewport = heroTrack?.offsetHeight ?? window.innerHeight;

  return {
    closing: measure(closing),
    collage: measure(collage),
    feature: measure(featureTrack),
    preview: measure(preview),
    viewport,
  };
};

let scrollLayout: ReturnType<typeof readScrollLayout> | undefined;
let framePending = false;

const updateScroll = () => {
  framePending = false;

  const scroll = window.scrollY;
  header?.classList.toggle("is-scrolled", scroll > 24);
  heroTrack?.classList.toggle("is-inset", scroll >= 100);

  if (motionPreference.matches) {
    return;
  }

  scrollLayout ??= readScrollLayout();

  const {
    viewport,
    feature,
    collage: collageBounds,
    preview: previewBounds,
    closing: closingBounds,
  } = scrollLayout;

  if (featureTrack && feature) {
    const lead = viewport / 2 + (tabletViewport.matches ? 100 : -100);
    const progress = scrollProgress(feature.top - scroll, lead, 3 * viewport);
    setProgress(featureTrack, "--feature-progress", progress);
  }

  if (collage && collageBounds && habitCount) {
    updateCollage(collage, habitCount, collageBounds.top - scroll, viewport);
  }

  if (preview && previewBounds && desktopPreview.matches) {
    updatePreview(preview, previewBounds.top - scroll, viewport);
  }

  if (closing && closingBounds) {
    const progress = scrollProgress(
      closingBounds.top - scroll,
      viewport,
      viewport + closingBounds.height
    );

    setProgress(closing, "--closing-progress", progress);
  }
};

const scheduleScrollUpdate = () => {
  if (!framePending) {
    framePending = true;
    window.requestAnimationFrame(updateScroll);
  }
};

const invalidateScrollLayout = () => {
  scrollLayout = undefined;
  scheduleScrollUpdate();
};

document.documentElement.classList.add("has-motion");

const layoutObserver = new ResizeObserver(invalidateScrollLayout);

for (const section of document.querySelectorAll(
  "main > section, .feature-track"
)) {
  layoutObserver.observe(section);
}

const layerObserver = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      entry.target.toggleAttribute("data-motion-near", entry.isIntersecting);
    }
  },
  { rootMargin: "360px 0px" }
);

for (const track of document.querySelectorAll(
  ".feature-track, .pause-section, .preview-track"
)) {
  layerObserver.observe(track);
}

window.addEventListener("scroll", scheduleScrollUpdate, { passive: true });

window.addEventListener("resize", invalidateScrollLayout);

window.addEventListener("pageshow", invalidateScrollLayout);

motionPreference.addEventListener("change", invalidateScrollLayout);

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

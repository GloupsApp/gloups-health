import "./hero-video";

const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
const revealElements = document.querySelectorAll<HTMLElement>(".reveal");

const revealObserver = new IntersectionObserver(
  (entries, observer) => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      }
    }
  },
  { rootMargin: "0px 0px -6% 0px", threshold: 0.12 }
);

for (const element of revealElements) {
  revealObserver.observe(element);
}

document.documentElement.classList.add("has-motion");

const header = document.querySelector<HTMLElement>(".site-header");
const heroTrack = document.querySelector<HTMLElement>(".hero-track");
const hero = document.querySelector<HTMLElement>(".hero");
const featureTrack = document.querySelector<HTMLElement>(".feature-track");
const pause = document.querySelector<HTMLElement>(".pause-section");
const preview = document.querySelector<HTMLElement>(".preview-track");
const closing = document.querySelector<HTMLElement>(".closing-section");

const chapterCount =
  featureTrack?.querySelectorAll(".feature-chapter").length ?? 0;

const previewCount = preview?.querySelectorAll(".preview-card").length ?? 0;
let framePending = false;

const clampProgress = (progress: number) => Math.min(Math.max(progress, 0), 1);

const trackProgress = (bounds: DOMRect, viewport: number) =>
  clampProgress(-bounds.top / Math.max(bounds.height - viewport, 1));

const updateScroll = () => {
  framePending = false;
  header?.classList.toggle("is-scrolled", window.scrollY > 24);

  if (motionPreference.matches) {
    return;
  }

  const viewport = window.innerHeight;
  const heroBounds = heroTrack?.getBoundingClientRect();
  const heroHeight = hero?.offsetHeight;
  const featureBounds = featureTrack?.getBoundingClientRect();
  const pauseBounds = pause?.getBoundingClientRect();
  const previewBounds = preview?.getBoundingClientRect();
  const closingBounds = closing?.getBoundingClientRect();

  if (heroTrack && heroBounds && heroHeight) {
    heroTrack.style.setProperty(
      "--hero-progress",
      clampProgress(-heroBounds.top / (heroHeight * 0.9)).toFixed(3)
    );
  }

  if (featureTrack && featureBounds) {
    const chapter = (-featureBounds.top / viewport - 0.18) / 0.72;
    featureTrack.style.setProperty(
      "--chapter-progress",
      Math.min(Math.max(chapter, 0), chapterCount - 1).toFixed(3)
    );
  }

  if (pause && pauseBounds) {
    pause.style.setProperty(
      "--drift-progress",
      trackProgress(pauseBounds, viewport).toFixed(3)
    );
  }

  if (preview && previewBounds) {
    const position =
      trackProgress(previewBounds, viewport) * (previewCount + 1) - 1;

    preview.style.setProperty(
      "--preview-position",
      Math.min(position, previewCount - 1).toFixed(3)
    );
  }

  if (closing && closingBounds) {
    closing.style.setProperty(
      "--closing-progress",
      clampProgress(
        (viewport - closingBounds.top) / (viewport + closingBounds.height)
      ).toFixed(3)
    );
  }
};

const scheduleScrollUpdate = () => {
  if (!framePending) {
    framePending = true;
    window.requestAnimationFrame(updateScroll);
  }
};

window.addEventListener("scroll", scheduleScrollUpdate, { passive: true });

window.addEventListener("resize", scheduleScrollUpdate);

window.addEventListener("pageshow", scheduleScrollUpdate);

motionPreference.addEventListener("change", scheduleScrollUpdate);

updateScroll();

const mobileNavigation =
  document.querySelector<HTMLElement>(".mobile-navigation");

const menu = document.querySelector<HTMLDetailsElement>(".mobile-menu");

if (mobileNavigation && menu) {
  mobileNavigation.addEventListener("click", (event) => {
    const { target } = event;

    if (target instanceof Element && target.closest("a")) {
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

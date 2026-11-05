import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import Lenis from "lenis";

gsap.registerPlugin(ScrollTrigger, SplitText);

const scrub = 0.4;
const insetAfter = 100;
const previewIntroDuration = 6;

const heroTrack = document.querySelector<HTMLElement>(".hero-track");
const featureTrack = document.querySelector<HTMLElement>(".feature-track");
const collage = document.querySelector<HTMLElement>(".pause-section");
const habitCount = collage?.querySelector<HTMLElement>("[data-habit-count]");
const preview = document.querySelector<HTMLElement>(".preview-track");
const closing = document.querySelector<HTMLElement>(".closing-section");

const chapterCount =
  featureTrack?.querySelectorAll(".feature-chapter").length ?? 0;

const previewCount = preview?.querySelectorAll(".preview-card").length ?? 0;

// The hero shares the pinned tracks' stable viewport units on mobile.
const viewport = () => heroTrack?.offsetHeight ?? window.innerHeight;

const clampProgress = gsap.utils.clamp(0, 1);

const copySpan = () =>
  (window.matchMedia("(min-width: 1280px)").matches ? 3 : 1.5) * viewport();

const scrubVariable = (
  element: HTMLElement,
  name: string,
  to: number,
  scrollTrigger: ScrollTrigger.Vars,
  onUpdate?: (progress: number) => void
) => {
  const target = { [name]: to };

  gsap.fromTo(
    element,
    { [name]: 0 },
    {
      ...target,
      ease: "none",
      onUpdate(this: gsap.core.Tween) {
        onUpdate?.(this.progress());
      },
      scrollTrigger: {
        invalidateOnRefresh: true,
        scrub,
        trigger: element,
        ...scrollTrigger,
      },
    }
  );
};

const startSmoothScroll = () => {
  // Touch keeps its native momentum. Lenis smooths wheel input and anchors.
  const lenis = new Lenis({ anchors: true, autoRaf: false, lerp: 0.1 });

  const tick = (time: number) => {
    lenis.raf(time * 1000);
  };

  lenis.on("scroll", ScrollTrigger.update);
  gsap.ticker.add(tick);
  gsap.ticker.lagSmoothing(0);

  return () => {
    gsap.ticker.remove(tick);
    lenis.destroy();
  };
};

const animateHero = (track: HTMLElement) => {
  ScrollTrigger.create({
    end: "max",
    start: insetAfter,
    toggleClass: { className: "is-inset", targets: track },
  });

  gsap.to(".hero-backdrop img, .hero-video", {
    ease: "none",
    scale: 1.1,
    scrollTrigger: {
      end: "bottom top",
      scrub: true,
      start: "top top",
      trigger: track,
    },
  });

  gsap.to(".hero-copy", {
    ease: "none",
    scrollTrigger: {
      end: "bottom top",
      scrub: true,
      start: "top top",
      trigger: track,
    },
    yPercent: -18,
  });
};

const animateFeatures = (track: HTMLElement) => {
  scrubVariable(track, "--feature-progress", 1, {
    end: () => `+=${3 * viewport()}`,
    start: () => {
      const offset = window.matchMedia("(min-width: 1024px)").matches
        ? 100
        : -100;

      return `top ${viewport() / 2 + offset}px`;
    },
  });
};

const animateCollage = (section: HTMLElement, counter: HTMLElement) => {
  scrubVariable(section, "--drift-progress", 1, {
    end: () => `+=${copySpan() + viewport() / 2}`,
    start: () => `top ${viewport()}px`,
  });

  scrubVariable(
    section,
    "--collage-copy-time",
    11.6,
    {
      end: () => `+=${copySpan()}`,
      start: () => `top ${viewport() / 2}px`,
    },
    (progress) => {
      const count = String(
        Math.round(clampProgress(progress / 0.48) * chapterCount)
      );

      if (counter.textContent !== count) {
        counter.textContent = count;
      }
    }
  );
};

const animatePreview = (track: HTMLElement) => {
  const cardsDuration = 4 + (previewCount - 1) * 1.5;
  const totalDuration = previewIntroDuration + cardsDuration;

  gsap.to(
    { time: 0 },
    {
      ease: "none",
      onUpdate(this: gsap.core.Tween) {
        const time = this.progress() * totalDuration;
        const intro = clampProgress(time / previewIntroDuration);
        const cardTime = time - previewIntroDuration;

        track.style.setProperty(
          "--preview-intro",
          String(1 - (1 - intro) ** 2)
        );
        track.style.setProperty("--preview-card-time", String(cardTime));
        track.toggleAttribute(
          "data-preview-active",
          cardTime > cardsDuration * 0.1 && cardTime < cardsDuration * 0.9
        );
      },
      scrollTrigger: {
        end: () => `+=${6 * viewport()}`,
        invalidateOnRefresh: true,
        scrub,
        start: () => `top ${viewport() / 2}px`,
        trigger: track,
      },
      time: 1,
    }
  );
};

const animateHeadings = () => {
  for (const heading of document.querySelectorAll<HTMLElement>(
    "[data-split]"
  )) {
    SplitText.create(heading, {
      autoSplit: true,
      linesClass: "split-line",
      mask: "lines",
      onSplit: (split) => {
        heading.classList.add("is-split");

        return gsap.from(split.lines, {
          duration: 1.2,
          ease: "expo.out",
          scrollTrigger: { once: true, start: "top 88%", trigger: heading },
          stagger: 0.09,
          yPercent: 115,
        });
      },
      type: "lines",
    });
  }
};

const animateReveals = () => {
  gsap.set("[data-reveal]", { autoAlpha: 0, y: 28 });

  ScrollTrigger.batch("[data-reveal]", {
    onEnter: (batch) => {
      gsap.to(batch, {
        autoAlpha: 1,
        duration: 1,
        ease: "expo.out",
        overwrite: true,
        stagger: 0.08,
        y: 0,
      });
    },
    once: true,
    start: "top 90%",
  });
};

const animateSteps = () => {
  for (const art of document.querySelectorAll<HTMLElement>(".habit-art")) {
    gsap
      .timeline({
        defaults: { duration: 0.7, ease: "expo.out" },
        scrollTrigger: { once: true, start: "top 78%", trigger: art },
      })
      .from(art.querySelector(".habit-step"), { autoAlpha: 0, y: -18 })
      .from(
        art.querySelector(".habit-connector"),
        { autoAlpha: 0, scaleY: 0, transformOrigin: "top center" },
        "-=0.45"
      )
      .from(
        art.querySelector(".sample-card"),
        { autoAlpha: 0, scale: 0.94, y: 18 },
        "-=0.4"
      );
  }
};

const animateMarks = () => {
  gsap.fromTo(
    ".intro-mark",
    { rotate: -16, scale: 0.8 },
    {
      ease: "none",
      rotate: 0,
      scale: 1,
      scrollTrigger: {
        end: "center center",
        scrub,
        start: "top bottom",
        trigger: ".intro",
      },
    }
  );
};

const animateClosing = (section: HTMLElement) => {
  scrubVariable(section, "--closing-progress", 1, {
    end: "bottom top",
    start: "top bottom",
  });

  gsap.fromTo(
    ".closing-frame",
    { scale: 0.93 },
    {
      ease: "none",
      scale: 1,
      scrollTrigger: {
        end: "top 25%",
        scrub,
        start: "top bottom",
        trigger: ".closing-frame",
      },
    }
  );
};

const animateWordmark = () => {
  const wordmark = document.querySelector<HTMLElement>(".footer-wordmark span");

  if (wordmark) {
    const { chars } = SplitText.create(wordmark, { type: "chars" });

    gsap.from(chars, {
      ease: "none",
      scrollTrigger: {
        end: "bottom bottom",
        scrub: 0.6,
        start: "top bottom",
        trigger: ".footer-wordmark",
      },
      stagger: 0.06,
      yPercent: 100,
    });
  }
};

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

const motion = gsap.matchMedia();

motion.add("(prefers-reduced-motion: no-preference)", () => {
  const stopSmoothScroll = startSmoothScroll();

  if (heroTrack) {
    animateHero(heroTrack);
  }

  if (featureTrack) {
    animateFeatures(featureTrack);
  }

  if (collage && habitCount) {
    animateCollage(collage, habitCount);
  }

  if (closing) {
    animateClosing(closing);
  }

  animateHeadings();
  animateReveals();
  animateSteps();
  animateMarks();
  animateWordmark();

  return stopSmoothScroll;
});

motion.add(
  "(prefers-reduced-motion: no-preference) and (min-width: 1024px) and (min-height: 620px)",
  () => {
    if (preview) {
      animatePreview(preview);
    }
  }
);

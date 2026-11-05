import { gsap } from "gsap";

// The mark's coordinates, in its 336 × 310 viewBox.
const center = { x: 168, y: 155 };
const mouth = { x: 160, y: 160 };
const ground = 290;

// At 21px wide, one screen pixel is about 16 path units, so motion has to be big.
const breath = 6;
const maxLook = { x: 30, y: 16 };

export const collapseAfter = 400;

interface Creature {
  bulge: number;
  bulgeY: number;
  lookX: number;
  lookY: number;
  mouthX: number;
  mouthY: number;
  speed: number;
  stretchX: number;
  stretchY: number;
  wobble: number;
}

interface Logo {
  destroy: () => void;
  spit: () => void;
  swallow: () => void;
}

const logos: Logo[] = [];
const clampSpeed = gsap.utils.clamp(-0.3, 0.3);
const round = (value: number) => Math.round(value * 10) / 10;

const parsePath = (path: string) =>
  path
    .split("M")
    .filter((part) => part.trim())
    .map((part) => (part.match(/-?\d+(?:\.\d+)?/gu) ?? []).map(Number));

const toPath = (points: number[]) => {
  const [startX, startY, ...curve] = points;

  return `M${startX} ${startY}C${curve.join(" ")}Z`;
};

const warp = (x: number, y: number, state: Creature, time: number) => {
  const dx = x - center.x;
  const dy = y - center.y;
  const angle = Math.atan2(dy, dx);

  const ripple =
    1 +
    ((breath + state.wobble) * Math.sin(angle * 3 + time * 2.4) +
      breath * Math.sin(angle * 2 - time * 1.6)) /
      150;

  // A swallow travels down the body as a swelling band.
  const swell = state.bulge * Math.exp(-(((y - state.bulgeY) / 60) ** 2));
  const stretchX = state.stretchX * (1 - state.speed * 0.7);
  const stretchY = state.stretchY * (1 + state.speed);

  return [
    round(center.x + dx * ripple * stretchX + (dx / center.x) * swell),
    round(ground + (center.y + dy * ripple - ground) * stretchY),
  ];
};

const warpBody = (points: number[], state: Creature, time: number) => {
  const warped: number[] = [];

  for (let index = 0; index < points.length; index += 2) {
    warped.push(
      ...warp(points[index] ?? 0, points[index + 1] ?? 0, state, time)
    );
  }

  return warped;
};

const warpMouth = (points: number[], state: Creature, time: number) => {
  const warped: number[] = [];

  for (let index = 0; index < points.length; index += 2) {
    const x = points[index] ?? 0;
    const y = points[index + 1] ?? 0;

    warped.push(
      ...warp(
        mouth.x + (x - mouth.x) * state.mouthX + state.lookX,
        mouth.y + (y - mouth.y) * state.mouthY + state.lookY,
        state,
        time
      )
    );
  }

  return warped;
};

const burp = (brand: HTMLElement) => {
  for (let index = 0; index < 3; index += 1) {
    const bubble = document.createElement("span");

    bubble.className = "brand-bubble";
    brand.append(bubble);

    gsap.fromTo(
      bubble,
      { autoAlpha: 1, scale: 0.2, x: gsap.utils.random(-3, 3), y: 0 },
      {
        autoAlpha: 0,
        delay: index * 0.09,
        duration: gsap.utils.random(0.6, 0.9),
        ease: "power1.out",
        onComplete: () => {
          bubble.remove();
        },
        scale: gsap.utils.random(0.8, 1.4),
        x: gsap.utils.random(-9, 9),
        y: gsap.utils.random(-20, -32),
      }
    );
  }
};

const createLogo = (brand: HTMLElement): Logo | undefined => {
  const mark = brand.querySelector<SVGElement>(".brand-mark");
  const path = mark?.querySelector("path");
  const letters = [...brand.querySelectorAll<HTMLElement>(".brand-letter")];
  const original = path?.getAttribute("d");
  const [bodyPoints, mouthPoints] = parsePath(original ?? "");

  if (!(mark && path && original && bodyPoints && mouthPoints)) {
    return;
  }

  const state: Creature = {
    bulge: 0,
    bulgeY: 0,
    lookX: 0,
    lookY: 0,
    mouthX: 1,
    mouthY: 1,
    speed: 0,
    stretchX: 1,
    stretchY: 1,
    wobble: 0,
  };

  let action: gsap.core.Timeline | undefined;
  let blink: gsap.core.Tween | undefined;
  let lastScroll = window.scrollY;
  let targetSpeed = 0;
  let swallowed = window.scrollY >= collapseAfter;

  const lookX = gsap.quickTo(state, "lookX", {
    duration: 0.5,
    ease: "power3.out",
  });

  const lookY = gsap.quickTo(state, "lookY", {
    duration: 0.5,
    ease: "power3.out",
  });

  const render = (time: number) => {
    // The mobile and desktop navs each hold a logo; only one is on screen.
    if (mark.getClientRects().length === 0) {
      return;
    }

    state.speed += (targetSpeed - state.speed) * 0.18;
    targetSpeed *= 0.86;

    const body = toPath(warpBody(bodyPoints, state, time));
    const inner = toPath(warpMouth(mouthPoints, state, time));

    path.setAttribute("d", `${body}${inner}`);
  };

  const resetBody = (timeline: gsap.core.Timeline, position: string) => {
    timeline.to(
      state,
      {
        duration: 1,
        ease: "elastic.out(1.1, 0.34)",
        mouthX: 1,
        mouthY: 1,
        stretchX: 1,
        stretchY: 1,
      },
      position
    );

    timeline.to(
      state,
      { duration: 1.1, ease: "power2.out", wobble: 0 },
      position
    );
  };

  const addGulp = (timeline: gsap.core.Timeline) => {
    timeline
      .to(state, {
        duration: 0.16,
        ease: "power2.out",
        mouthX: 1.12,
        mouthY: 1.4,
        stretchX: 0.88,
        stretchY: 1.24,
      })
      .to(state, {
        duration: 0.1,
        ease: "power3.in",
        mouthX: 0.92,
        mouthY: 0.1,
        stretchX: 1.24,
        stretchY: 0.78,
        wobble: 16,
      })
      .fromTo(
        state,
        { bulgeY: 60 },
        { bulgeY: 310, duration: 0.5, ease: "sine.inOut" },
        "swallow"
      )
      .to(
        state,
        {
          bulge: 56,
          duration: 0.25,
          ease: "sine.out",
          repeat: 1,
          yoyo: true,
        },
        "swallow"
      );

    resetBody(timeline, "swallow+=0.14");
    timeline.call(burp, [brand], "swallow+=0.3");
  };

  const play = (timeline: gsap.core.Timeline) => {
    action?.kill();
    action = timeline;
  };

  const isBusy = () => action?.isActive() ?? false;

  const gulp = () => {
    if (isBusy() || swallowed) {
      return;
    }

    const timeline = gsap.timeline();

    addGulp(timeline);

    // The letters lean towards the mouth, then spring back.
    timeline.to(
      letters,
      {
        duration: 0.22,
        ease: "power2.in",
        stagger: 0.025,
        x: -5,
        yoyo: true,
      },
      0
    );

    timeline.to(
      letters,
      { duration: 0.9, ease: "elastic.out(1, 0.4)", stagger: 0.03, x: 0 },
      0.3
    );

    play(timeline);
  };

  const swallow = () => {
    if (swallowed) {
      return;
    }

    swallowed = true;

    const timeline = gsap.timeline();

    addGulp(timeline);

    timeline.to(
      letters,
      {
        autoAlpha: 0,
        duration: 0.3,
        ease: "power3.in",
        rotate: -40,
        scale: 0.3,
        stagger: 0.03,
        x: (_index, letter: HTMLElement) => -letter.offsetLeft - 16,
      },
      0
    );

    play(timeline);
  };

  const spit = () => {
    if (!swallowed) {
      return;
    }

    swallowed = false;

    const timeline = gsap.timeline();

    timeline
      .to(state, {
        duration: 0.12,
        ease: "power2.in",
        mouthY: 0.2,
        stretchX: 1.16,
        stretchY: 0.84,
      })
      .to(state, {
        duration: 0.12,
        ease: "power3.out",
        mouthX: 1.14,
        mouthY: 1.5,
        stretchX: 0.86,
        stretchY: 1.22,
        wobble: 12,
      });

    timeline.fromTo(
      letters,
      {
        autoAlpha: 0,
        rotate: 50,
        scale: 0.2,
        x: (_index, letter: HTMLElement) => -letter.offsetLeft - 16,
      },
      {
        autoAlpha: 1,
        duration: 0.62,
        ease: "back.out(2.4)",
        rotate: 0,
        scale: 1,
        stagger: 0.055,
        x: 0,
      },
      0.14
    );

    resetBody(timeline, "0.3");
    play(timeline);
  };

  const intro = () => {
    swallowed = true;
    gsap.set(letters, { autoAlpha: 0 });

    const timeline = gsap.timeline({ delay: 0.25 });

    timeline
      .fromTo(
        mark,
        { rotate: -30, y: -70 },
        { duration: 0.5, ease: "power2.in", rotate: 0, y: 0 }
      )
      .to(state, {
        duration: 0.09,
        ease: "power2.out",
        mouthY: 0.3,
        stretchX: 1.3,
        stretchY: 0.66,
        wobble: 16,
      })
      .addLabel("landed");

    resetBody(timeline, "landed");
    timeline.call(spit, [], "landed+=0.28");
    action = timeline;
  };

  const scheduleBlink = () => {
    blink = gsap.delayedCall(gsap.utils.random(3.5, 8), () => {
      if (!isBusy()) {
        gsap.to(state, {
          duration: 0.07,
          ease: "power1.inOut",
          mouthY: 0.14,
          repeat: 1,
          yoyo: true,
        });
      }

      scheduleBlink();
    });
  };

  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") {
      return;
    }

    const bounds = mark.getBoundingClientRect();
    const toX = (event.clientX - bounds.left) / (window.innerWidth / 2);
    const toY = (event.clientY - bounds.top) / (window.innerHeight / 2);

    lookX(gsap.utils.clamp(-maxLook.x, maxLook.x, toX * maxLook.x));
    lookY(gsap.utils.clamp(-maxLook.y, maxLook.y, toY * maxLook.y));
  };

  const onScroll = () => {
    const scroll = window.scrollY;

    targetSpeed = clampSpeed((scroll - lastScroll) / 180);
    lastScroll = scroll;
  };

  const onHover = (event: PointerEvent) => {
    if (event.pointerType === "mouse") {
      gulp();
    }
  };

  const onClick = () => {
    gsap.fromTo(
      mark,
      { rotate: 0 },
      { duration: 1, ease: "back.out(1.6)", rotate: 360 }
    );
  };

  gsap.ticker.add(render);
  window.addEventListener("pointermove", onPointerMove, { passive: true });
  window.addEventListener("scroll", onScroll, { passive: true });
  brand.addEventListener("pointerenter", onHover);
  brand.addEventListener("click", onClick);

  if (swallowed) {
    gsap.set(letters, { autoAlpha: 0 });
  } else {
    intro();
  }

  brand.classList.add("is-alive");
  scheduleBlink();

  return {
    destroy: () => {
      gsap.ticker.remove(render);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("scroll", onScroll);
      brand.removeEventListener("pointerenter", onHover);
      brand.removeEventListener("click", onClick);
      action?.kill();
      blink?.kill();
      gsap.set([mark, ...letters], { clearProps: "all" });
      path.setAttribute("d", original);
    },
    spit,
    swallow,
  };
};

export const swallowName = () => {
  for (const logo of logos) {
    logo.swallow();
  }
};

export const spitName = () => {
  for (const logo of logos) {
    logo.spit();
  }
};

const motion = gsap.matchMedia();

motion.add("(prefers-reduced-motion: no-preference)", () => {
  for (const brand of document.querySelectorAll<HTMLElement>(".brand")) {
    const logo = createLogo(brand);

    if (logo) {
      logos.push(logo);
    }
  }

  return () => {
    for (const logo of logos.splice(0)) {
      logo.destroy();
    }
  };
});

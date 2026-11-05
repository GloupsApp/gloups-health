import { gsap } from "gsap";

import { collapseAfter, spitName, swallowName } from "./logo";

const menuDuration = 0.4;

const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
const header = document.querySelector<HTMLElement>(".site-header");

const duration = () => (motionPreference.matches ? 0 : menuDuration);

const setCollapsed = (element: HTMLElement, collapsed: boolean) => {
  if (element.classList.contains("is-collapsed") === collapsed) {
    return;
  }

  element.classList.toggle("is-collapsed", collapsed);

  if (collapsed) {
    swallowName();
  } else {
    spitName();
  }
};

const trackLogo = (element: HTMLElement) => {
  let lastScroll = window.scrollY;

  element.classList.toggle("is-collapsed", lastScroll >= collapseAfter);

  window.addEventListener(
    "scroll",
    () => {
      const scroll = window.scrollY;

      if (scroll > lastScroll && scroll >= collapseAfter) {
        setCollapsed(element, true);
      } else if (scroll < lastScroll) {
        setCollapsed(element, false);
      }

      lastScroll = scroll;
    },
    { passive: true }
  );

  element
    .querySelector(".desktop-nav")
    ?.addEventListener("pointerenter", () => {
      setCollapsed(element, false);
    });
};

const trackFooter = (element: HTMLElement) => {
  const footerPanel = document.querySelector(".footer-panel");

  if (footerPanel) {
    // The nav would otherwise rest on top of the footer links.
    const observer = new IntersectionObserver(
      ([entry]) => {
        element.classList.toggle(
          "is-over-footer",
          entry?.isIntersecting ?? false
        );
      },
      { rootMargin: "0px 0px -88% 0px" }
    );

    observer.observe(footerPanel);
  }
};

const setUpIndicator = (group: HTMLElement) => {
  const indicator = group.querySelector<HTMLElement>(".nav-indicator");
  const items = group.querySelectorAll<HTMLElement>(".nav-item");
  let active: HTMLElement | undefined;

  if (!indicator) {
    return;
  }

  const moveTo = (item: HTMLElement) => {
    indicator.style.width = `${item.offsetWidth}px`;
    indicator.style.translate = `${item.offsetLeft}px 0`;
  };

  const activate = (item: HTMLElement) => {
    // The pill appears under the first link, then slides between the others.
    group.classList.toggle("is-sliding", active !== undefined);
    group.classList.add("is-hovering");
    active?.classList.remove("is-active");
    item.classList.add("is-active");
    active = item;
    moveTo(item);
  };

  const release = () => {
    group.classList.remove("is-hovering", "is-sliding");
    active?.classList.remove("is-active");
    active = undefined;
    indicator.style.width = "0";
  };

  for (const item of items) {
    item.addEventListener("pointerenter", (event) => {
      if (event.pointerType === "mouse") {
        activate(item);
      }
    });

    item.addEventListener("focus", () => {
      if (item.matches(":focus-visible")) {
        activate(item);
      }
    });
  }

  group.addEventListener("pointerleave", release);
  group.addEventListener("focusout", (event) => {
    if (
      !(event.relatedTarget instanceof Node) ||
      !group.contains(event.relatedTarget)
    ) {
      release();
    }
  });

  // The logo resizes the group, so the pill has to follow its link.
  const resizeObserver = new ResizeObserver(() => {
    if (active) {
      group.classList.remove("is-sliding");
      moveTo(active);
    }
  });

  resizeObserver.observe(group);
};

const setUpMenu = (navigation: HTMLElement) => {
  const menu = navigation.querySelector<HTMLDetailsElement>(".mobile-menu");
  const summary = menu?.querySelector("summary");
  const links = menu?.querySelector<HTMLElement>(".mobile-menu-links");
  let closedWidth = 0;
  let closedHeight = 0;

  if (!(menu && summary && links)) {
    return;
  }

  const openMenu = () => {
    closedWidth = navigation.offsetWidth;
    closedHeight = navigation.offsetHeight;
    menu.open = true;
    navigation.classList.add("is-open");

    gsap.to(navigation, {
      duration: duration(),
      ease: "power3.out",
      height: links.offsetHeight,
      overwrite: true,
      width: window.innerWidth - 32,
    });
  };

  const closeMenu = () => {
    gsap.to(navigation, {
      duration: duration(),
      ease: "power3.inOut",
      height: closedHeight,
      onComplete: () => {
        menu.open = false;
        navigation.classList.remove("is-open");
        gsap.set(navigation, { clearProps: "width,height" });
      },
      overwrite: true,
      width: closedWidth,
    });
  };

  summary.addEventListener("click", (event) => {
    event.preventDefault();

    if (navigation.classList.contains("is-open")) {
      closeMenu();
    } else {
      openMenu();
    }
  });

  links.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest("a")) {
      closeMenu();
    }
  });

  document.addEventListener("click", (event) => {
    if (
      navigation.classList.contains("is-open") &&
      event.target instanceof Node &&
      !navigation.contains(event.target)
    ) {
      closeMenu();
    }
  });

  navigation.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && navigation.classList.contains("is-open")) {
      closeMenu();
      summary.focus();
    }
  });

  window.addEventListener("resize", () => {
    if (navigation.classList.contains("is-open")) {
      closeMenu();
    }
  });
};

if (header) {
  trackLogo(header);
  trackFooter(header);
}

for (const group of document.querySelectorAll<HTMLElement>(
  "[data-nav-group]"
)) {
  setUpIndicator(group);
}

const mobileNavigation =
  document.querySelector<HTMLElement>(".mobile-navigation");

if (mobileNavigation) {
  setUpMenu(mobileNavigation);
}

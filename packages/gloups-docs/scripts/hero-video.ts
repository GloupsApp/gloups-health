const hero = document.querySelector<HTMLElement>(".hero");
const video = document.querySelector<HTMLVideoElement>(".hero-video");
const control = document.querySelector<HTMLButtonElement>(".hero-motion");
const label = document.querySelector<HTMLElement>(".hero-motion-label");
const videoSource = video?.dataset["src"];

if (hero && video && control && label && videoSource) {
  const motionPreference = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  );

  let inView = false;
  let manuallyPaused = false;
  let failed = false;

  const updateControl = () => {
    const { paused } = video;
    control.dataset["playback"] = paused ? "paused" : "playing";
    control.setAttribute(
      "aria-label",
      paused ? "Play background video" : "Pause background video"
    );
    label.textContent = paused ? "Play motion" : "Pause motion";
    control.hidden = motionPreference.matches || failed;
    hero.toggleAttribute(
      "data-video-playing",
      !paused && !control.hidden && video.classList.contains("has-frame")
    );
  };

  const syncPlayback = () => {
    const shouldPlay =
      inView &&
      !document.hidden &&
      !motionPreference.matches &&
      !manuallyPaused &&
      !failed;

    video.autoplay = shouldPlay;

    if (!shouldPlay) {
      video.pause();
      updateControl();

      return;
    }

    if (!video.getAttribute("src")) {
      video.src = videoSource;
    }

    void video.play().catch(updateControl);
    updateControl();
  };

  const visibilityObserver = new IntersectionObserver(
    (entries) => {
      const [entry] = entries;

      if (entry) {
        inView = entry.isIntersecting;
        syncPlayback();
      }
    },
    { threshold: 0.01 }
  );

  video.addEventListener("playing", () => {
    video.classList.add("has-frame");
    updateControl();
  });
  video.addEventListener("pause", updateControl);
  video.addEventListener("error", () => {
    failed = true;
    video.autoplay = false;
    video.classList.remove("has-frame");
    updateControl();
  });
  control.addEventListener("click", () => {
    manuallyPaused = !video.paused;
    syncPlayback();
  });
  motionPreference.addEventListener("change", syncPlayback);
  document.addEventListener("visibilitychange", syncPlayback);
  visibilityObserver.observe(hero);
  updateControl();
}

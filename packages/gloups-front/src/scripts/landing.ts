import "./hero-video";
import "./motion";
import "./nav";

const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");

const faqCloseDuration = 480;

const faqItems = [
  ...document.querySelectorAll<HTMLDetailsElement>(".faq-list details"),
];

const closeFaq = (item: HTMLDetailsElement) => {
  item.classList.remove("is-expanded");
  item.classList.add("is-closing");

  window.setTimeout(() => {
    if (item.classList.contains("is-closing")) {
      item.classList.remove("is-closing");
      item.open = false;
    }
  }, faqCloseDuration);
};

const openFaq = (item: HTMLDetailsElement) => {
  item.classList.remove("is-closing");
  item.open = true;

  // The closed height has to paint before the row can animate from it.
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      item.classList.add("is-expanded");
    });
  });
};

if (!motionPreference.matches && CSS.supports("selector(::details-content)")) {
  for (const item of faqItems) {
    // A shared name would close the other rows before they can animate.
    item.removeAttribute("name");

    item.querySelector("summary")?.addEventListener("click", (event) => {
      event.preventDefault();

      const wasExpanded = item.classList.contains("is-expanded");

      for (const other of faqItems) {
        if (other.classList.contains("is-expanded")) {
          closeFaq(other);
        }
      }

      if (!wasExpanded) {
        openFaq(item);
      }
    });

    // Find-in-page opens a row without a click.
    item.addEventListener("toggle", () => {
      if (item.open && !item.classList.contains("is-closing")) {
        item.classList.add("is-expanded");
      }
    });
  }
}

for (const form of document.querySelectorAll<HTMLFormElement>(
  "[data-early-access]"
)) {
  form.addEventListener("submit", (event) => {
    event.preventDefault();

    const email = new FormData(form).get("Reply email");
    const body = `Please add ${String(email)} to the Gloups early access list.`;

    window.location.href = `${form.action}&body=${encodeURIComponent(body)}`;
  });
}

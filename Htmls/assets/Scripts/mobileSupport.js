(() => {
  const INTERACTIVE_SELECTOR = [
    "button",
    "a[href]",
    "input",
    "select",
    "textarea",
    "[role='button']",
    "[role='link']",
    "[data-interactive]",
    ".gc",
    ".gcOptions .more-button",
    ".gcOptions .game-link",
    ".game-detail-play",
    ".game-detail-close",
    ".logout"
  ].join(",");

  const MOBILE_REGEX = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i;

  function detectDevice() {
    const ua = navigator.userAgent || "";
    const hasTouch =
      "ontouchstart" in window ||
      navigator.maxTouchPoints > 0 ||
      navigator.msMaxTouchPoints > 0;

    const coarsePointer =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(pointer: coarse)").matches;

    const narrowViewport = window.innerWidth <= 768;
    const uaMobile = MOBILE_REGEX.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

    const isMobile = uaMobile || (hasTouch && (coarsePointer || narrowViewport));

    return {
      isMobile,
      isDesktop: !isMobile,
      hasTouch,
      coarsePointer,
      width: window.innerWidth,
      height: window.innerHeight
    };
  }

  function applyDeviceClasses(info) {
    const root = document.documentElement;
    root.classList.toggle("device-mobile", info.isMobile);
    root.classList.toggle("device-desktop", info.isDesktop);
    root.classList.toggle("has-touch", info.hasTouch);
    root.dataset.deviceType = info.isMobile ? "mobile" : "desktop";
  }

  function enhanceInteractiveElement(el) {
    if (!(el instanceof Element) || el.dataset.mobileSupportBound === "true") {
      return;
    }

    el.dataset.mobileSupportBound = "true";

    const tag = el.tagName.toLowerCase();
    const isNativeControl = ["a", "button", "input", "select", "textarea"].includes(tag);

    if (!isNativeControl && !el.hasAttribute("tabindex")) {
      el.setAttribute("tabindex", "0");
    }

    if (!isNativeControl && !el.hasAttribute("role")) {
      el.setAttribute("role", "button");
    }

    // Improve tap responsiveness on touch devices
    if (!el.style.touchAction) {
      el.style.touchAction = "manipulation";
    }

    const setPressed = (pressed) => {
      el.classList.toggle("is-pressed", pressed);
    };

    el.addEventListener("pointerdown", () => setPressed(true), { passive: true });
    el.addEventListener("pointerup", () => setPressed(false), { passive: true });
    el.addEventListener("pointercancel", () => setPressed(false), { passive: true });
    el.addEventListener("pointerleave", () => setPressed(false), { passive: true });

    // Allow Enter / Space to activate non-native interactive elements
    if (!isNativeControl) {
      el.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          setPressed(true);
          el.click();
          setTimeout(() => setPressed(false), 120);
        }
      });
    }
  }

  function enhanceAllInteractiveElements(root = document) {
    if (!root || typeof root.querySelectorAll !== "function") {
      return;
    }
    if (root instanceof Element && root.matches(INTERACTIVE_SELECTOR)) {
      enhanceInteractiveElement(root);
    }
    root.querySelectorAll(INTERACTIVE_SELECTOR).forEach(enhanceInteractiveElement);
  }

  function observeDomChanges() {
    if (!document.body || typeof MutationObserver === "undefined") {
      return;
    }

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node instanceof Element) {
            enhanceAllInteractiveElements(node);
          }
        }
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  function syncDeviceState() {
    const info = detectDevice();
    applyDeviceClasses(info);
    window.dispatchEvent(new CustomEvent("mobileSupport:change", { detail: info }));
    return info;
  }

  function init() {
    syncDeviceState();
    enhanceAllInteractiveElements(document);
    observeDomChanges();

    window.addEventListener("resize", syncDeviceState, { passive: true });
    window.addEventListener("orientationchange", syncDeviceState, { passive: true });
  }

  // Expose a helper API on window for your app scripts
  window.MobileSupport = {
    isMobile: () => detectDevice().isMobile,
    isDesktop: () => detectDevice().isDesktop,
    getInfo: detectDevice,
    refresh: () => {
      const info = syncDeviceState();
      enhanceAllInteractiveElements(document);
      return info;
    },
    makeInteractive: enhanceInteractiveElement
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
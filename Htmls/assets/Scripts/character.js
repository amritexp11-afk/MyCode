(() => {
  // --- Device & Touch/Keyboard Support Module (from a1) ---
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

  function parseMobileOverride() {
    try {
      const raw = (new URLSearchParams(window.location.search).get("isMobile") || "")
        .toLowerCase()
        .trim();
      if (["true", "1", "yes", "mobile"].includes(raw)) return true;
      if (["false", "0", "no", "desktop"].includes(raw)) return false;
    } catch (_) {}
    return null;
  }

  function detectDevice(overrideMobile = undefined) {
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

    const paramOverride = overrideMobile !== undefined ? overrideMobile : parseMobileOverride();
    const detectedMobile = uaMobile || (hasTouch && (coarsePointer || narrowViewport));
    const isMobile = typeof paramOverride === "boolean" ? paramOverride : detectedMobile;

    return {
      isMobile,
      isDesktop: !isMobile,
      detectedMobile,
      overridden: typeof paramOverride === "boolean",
      hasTouch,
      coarsePointer,
      width: window.innerWidth,
      height: window.innerHeight
    };
  }

  function withMobileParam(urlOrHref, overrideMobile = undefined) {
    const info = detectDevice(overrideMobile);
    const val = String(info.isMobile);
    try {
      const parsed = new URL(urlOrHref, window.location.href);
      parsed.searchParams.set("isMobile", val);
      return parsed.toString();
    } catch (_) {
      const str = String(urlOrHref || "");
      if (!str) return `?isMobile=${val}`;
      const [base, hash = ""] = str.split("#");
      const [path, query = ""] = base.split("?");
      const params = new URLSearchParams(query);
      params.set("isMobile", val);
      const nextQuery = params.toString();
      return `${path}${nextQuery ? `?${nextQuery}` : ""}${hash ? `#${hash}` : ""}`;
    }
  }

  function ensureMobileParamInAddressBar(isMobileValue) {
    const desired = String(Boolean(isMobileValue));
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get("isMobile") === desired) return;
      url.searchParams.set("isMobile", desired);
      if (window.history && typeof window.history.replaceState === "function") {
        window.history.replaceState(window.history.state, "", url.toString());
      }
    } catch (_) {}
  }

  function applyMobileParamToLinks(root = document, overrideMobile = undefined) {
    if (!root || typeof root.querySelectorAll !== "function") return;
    const targets = [];
    if (root instanceof HTMLAnchorElement && root.hasAttribute("href")) targets.push(root);
    root.querySelectorAll("a[href]").forEach((a) => targets.push(a));

    targets.forEach((anchor) => {
      const rawHref = anchor.getAttribute("href");
      if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("javascript:") || rawHref.startsWith("mailto:")) {
        return;
      }
      anchor.setAttribute("href", withMobileParam(rawHref, overrideMobile));
    });
  }

  function applyDeviceClasses(info) {
    const root = document.documentElement;
    root.classList.toggle("device-mobile", info.isMobile);
    root.classList.toggle("device-desktop", info.isDesktop);
    root.classList.toggle("has-touch", info.hasTouch);
    root.dataset.deviceType = info.isMobile ? "mobile" : "desktop";
    root.dataset.isMobile = String(info.isMobile);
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

    if (tag === "a" && el.hasAttribute("href")) {
      const rawHref = el.getAttribute("href");
      if (rawHref && !rawHref.startsWith("#") && !rawHref.startsWith("javascript:") && !rawHref.startsWith("mailto:")) {
        el.setAttribute("href", withMobileParam(rawHref));
      }
    }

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
    ensureMobileParamInAddressBar(info.isMobile);
    applyDeviceClasses(info);
    applyMobileParamToLinks(document, info.isMobile);
    window.dispatchEvent(new CustomEvent("mobileSupport:change", { detail: info }));
    return info;
  }

  function initDeviceSupport() {
    syncDeviceState();
    enhanceAllInteractiveElements(document);
    observeDomChanges();

    window.addEventListener("resize", syncDeviceState, { passive: true });
    window.addEventListener("orientationchange", syncDeviceState, { passive: true });
  }

  window.MobileSupport = {
    isMobile: () => detectDevice().isMobile,
    isDesktop: () => detectDevice().isDesktop,
    getInfo: detectDevice,
    withMobileParam,
    applyMobileParamToLinks,
    setMobileParamInUrl: (val) => {
      const boolVal = Boolean(val);
      ensureMobileParamInAddressBar(boolVal);
      return syncDeviceState();
    },
    refresh: () => {
      const info = syncDeviceState();
      enhanceAllInteractiveElements(document);
      return info;
    },
    makeInteractive: enhanceInteractiveElement
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initDeviceSupport, { once: true });
  } else {
    initDeviceSupport();
  }

  // --- Theme Management (from a2) ---
  const THEME_STORAGE_KEY = "mycode_theme";
  const systemDarkQuery = window.matchMedia
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : { matches: true, addEventListener() {}, addListener() {} };

  function getThemeMode() {
    const params = new URLSearchParams(window.location.search);
    const rawParam = (params.get("theme") || "").toLowerCase().trim();
    if (["light", "dark", "system"].includes(rawParam)) {
      try { localStorage.setItem(THEME_STORAGE_KEY, rawParam); } catch (_) {}
      return rawParam;
    }
    try {
      const saved = (localStorage.getItem(THEME_STORAGE_KEY) || "system").toLowerCase().trim();
      if (["light", "dark", "system"].includes(saved)) return saved;
    } catch (_) {}
    return "system";
  }

  function resolveIsDark(mode) {
    if (mode === "dark") return true;
    if (mode === "light") return false;
    return Boolean(systemDarkQuery.matches);
  }

  const themeListeners = new Set();
  function applyThemeState() {
    const mode = getThemeMode();
    const isDark = resolveIsDark(mode);
    if (document.body) {
      document.body.classList.toggle("theme-dark", isDark);
      document.body.classList.toggle("theme-light", !isDark);
      document.body.dataset.themeMode = mode;
      document.body.dataset.resolvedTheme = isDark ? "dark" : "light";
    }
    themeListeners.forEach((fn) => fn({ mode, isDark }));
    return { mode, isDark };
  }

  function onThemeChange(callback) {
    themeListeners.add(callback);
    callback(applyThemeState());
  }

  if (typeof systemDarkQuery.addEventListener === "function") {
    systemDarkQuery.addEventListener("change", () => {
      if (getThemeMode() === "system") applyThemeState();
    });
  } else if (typeof systemDarkQuery.addListener === "function") {
    systemDarkQuery.addListener(() => {
      if (getThemeMode() === "system") applyThemeState();
    });
  }

  window.addEventListener("storage", (event) => {
    if (event.key === THEME_STORAGE_KEY) applyThemeState();
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", applyThemeState, { once: true });
  } else {
    applyThemeState();
  }

  // --- Character & Avatar Module (from a2) ---
  const SLOT_ALIASES = {
    HD: ["HD", "head"],
    head: ["head", "HD"],
    RA: ["RA", "rightArm"],
    rightArm: ["rightArm", "RA"],
    LA: ["LA", "leftArm"],
    leftArm: ["leftArm", "LA"],
    BD: ["BD", "torso"],
    torso: ["torso", "BD"],
    LL: ["LL", "leftLeg"],
    leftLeg: ["leftLeg", "LL"],
    RL: ["RL", "rightLeg"],
    rightLeg: ["rightLeg", "RL"]
  };

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function degToRad(degrees) {
    if (typeof THREE !== "undefined") {
      if (THREE.MathUtils && typeof THREE.MathUtils.degToRad === "function") {
        return THREE.MathUtils.degToRad(degrees);
      }
      if (THREE.Math && typeof THREE.Math.degToRad === "function") {
        return THREE.Math.degToRad(degrees);
      }
    }
    return (Number(degrees) * Math.PI) / 180;
  }

  function createPartMesh(width, height, depth, color, name, bodyPart) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth),
      new THREE.MeshStandardMaterial({ color, roughness: 0.75 })
    );
    mesh.name = name;
    mesh.userData.bodyPart = bodyPart;
    return mesh;
  }

  function buildAvatarMesh(optionsOrColor = 0x222222) {
    const opts = typeof optionsOrColor === "object" && optionsOrColor !== null
      ? optionsOrColor
      : { shirtColor: optionsOrColor };

    const shirtColor = opts.shirtColor ?? opts.color ?? 0x3498db;
    const skinColor = opts.skinColor ?? 0xf1c27d;
    const pantsColor = opts.pantsColor ?? 0x2c3e50;
    const parts = opts.parts || {};

    const group = new THREE.Group();
    group.name = "MyCodeCharacter";

    function makePart(name, bodyPart, size, color, pos) {
      const partCfg = parts[name] || {};
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(size[0], size[1], size[2]),
        new THREE.MeshStandardMaterial({
          color: partCfg.color ?? color,
          roughness: 0.75
        })
      );
      mesh.name = name;
      mesh.userData.bodyPart = bodyPart;
      const p = partCfg.position || pos;
      mesh.position.set(p[0], p[1], p[2]);
      return mesh;
    }

    const body = makePart("Avatar_Body", "torso", [1.1, 1.3, 0.55], shirtColor, [0, 1.85, 0]);
    const head = makePart("Avatar_Head", "head", [0.85, 0.85, 0.85], skinColor, [0, 2.95, 0]);
    const rightArm = makePart("Avatar_RightArm", "rightArm", [0.4, 1.25, 0.45], shirtColor, [0.8, 1.875, 0]);
    const leftArm = makePart("Avatar_LeftArm", "leftArm", [0.4, 1.25, 0.45], shirtColor, [-0.8, 1.875, 0]);
    const rightLeg = makePart("Avatar_RightLeg", "rightLeg", [0.45, 1.2, 0.5], pantsColor, [0.26, 0.6, 0]);
    const leftLeg = makePart("Avatar_LeftLeg", "leftLeg", [0.45, 1.2, 0.5], pantsColor, [-0.26, 0.6, 0]);

    group.add(body, head, rightArm, leftArm, rightLeg, leftLeg);
    return group;
  }

  function buildSavedProfileMesh(profile) {
    if (!profile || !Array.isArray(profile.parts) || !profile.parts.length) return null;

    const group = new THREE.Group();
    group.name = "MyCodeSavedAvatar";

    for (const part of profile.parts) {
      if (!part || !Array.isArray(part.size) || part.size.length !== 3) continue;

      let geometry = null;
      if (part.shape === "cylinder") {
        const rTop = Math.max(0.01, Number(part.size[0]) || 0.5);
        const rBot = Math.max(0.01, Number(part.size[1]) || 0.5);
        const height = Math.max(0.01, Number(part.size[2]) || 1);
        const segs = Math.max(3, Math.min(64, Math.floor(Number(part.radialSegments) || 16)));
        geometry = new THREE.CylinderGeometry(rTop, rBot, height, segs);
      } else {
        const w = Math.max(0.01, Number(part.size[0]) || 1);
        const h = Math.max(0.01, Number(part.size[1]) || 1);
        const d = Math.max(0.01, Number(part.size[2]) || 1);
        geometry = new THREE.BoxGeometry(w, h, d);
      }

      const opacity = Number.isFinite(part.opacity) ? part.opacity : 1;
      const material = new THREE.MeshStandardMaterial({
        color: part.color || 0x3498db,
        roughness: 0.75,
        transparent: opacity < 1,
        opacity
      });

      const mesh = new THREE.Mesh(geometry, material);
      if (part.name) mesh.name = part.name;
      if (Array.isArray(part.position) && part.position.length === 3) {
        mesh.position.set(part.position[0], part.position[1], part.position[2]);
      }
      if (Array.isArray(part.rotation) && part.rotation.length === 3) {
        mesh.rotation.set(part.rotation[0], part.rotation[1], part.rotation[2]);
      }
      if (Array.isArray(part.scale) && part.scale.length === 3) {
        mesh.scale.set(part.scale[0], part.scale[1], part.scale[2]);
      }
      if (part.bodyPart) {
        mesh.userData.bodyPart = part.bodyPart;
      }
      group.add(mesh);
    }

    return group.children.length ? group : null;
  }

  function createAvatarAnimator(mesh, profile) {
    const parts = new Map();
    mesh?.traverse((object) => {
      const bodyPart = object.userData?.bodyPart;
      if (bodyPart) {
        const entry = {
          mesh: object,
          position: object.position.clone(),
          rotation: object.rotation.clone()
        };
        const keys = SLOT_ALIASES[bodyPart] || [bodyPart];
        keys.forEach((key) => {
          if (!parts.has(key)) parts.set(key, entry);
        });
      }
    });
    const walkAnimation = profile?.walkAnimation || profile?.animations || {};
    let walkElapsed = 0;
    let activeEmote = null;
    let emoteElapsed = 0;

    function resetPose() {
      const seen = new Set();
      parts.forEach((part) => {
        if (seen.has(part.mesh)) return;
        seen.add(part.mesh);
        part.mesh.position.copy(part.position);
        part.mesh.rotation.copy(part.rotation);
      });
    }

    function resolvePart(partKey) {
      if (parts.has(partKey)) return parts.get(partKey);
      const aliases = SLOT_ALIASES[partKey] || [];
      for (const alias of aliases) {
        if (parts.has(alias)) return parts.get(alias);
      }
      return null;
    }

    function applyAnimation(animation, elapsed, loop) {
      let duration = 0;
      Object.entries(animation || {}).forEach(([bodyPart, tracks]) => {
        const part = resolvePart(bodyPart);
        if (!part) return;
        Object.entries(tracks || {}).forEach(([property, track]) => {
          if (!track || !Array.isArray(track.from) || !Array.isArray(track.to)
            || track.from.length !== 3 || track.to.length !== 3
            || !Number.isFinite(track.duration) || track.duration <= 0) return;
          duration = Math.max(duration, track.duration);
          const time = elapsed % track.duration;
          const progress = loop
            ? (Math.floor(elapsed / track.duration) % 2 === 0
              ? time / track.duration
              : 1 - time / track.duration)
            : Math.min(1, elapsed / track.duration);
          const base = property === "Pos"
            ? part.position.toArray()
            : [part.rotation.x, part.rotation.y, part.rotation.z];
          const values = track.from.map((value, index) =>
            base[index] + (track.to[index] - value) * progress + value
          );
          if (property === "Pos") part.mesh.position.set(...values);
          if (property === "Rot") part.mesh.rotation.set(...values);
        });
      });
      return duration;
    }

    return {
      update(deltaSeconds, moving) {
        const delta = clamp(Number(deltaSeconds) || 0, 0, 0.1) * 1000;
        if (activeEmote) {
          emoteElapsed += delta;
          if (emoteElapsed >= activeEmote.duration) {
            activeEmote = null;
            resetPose();
          } else {
            applyAnimation(activeEmote.animation, emoteElapsed, false);
          }
          return;
        }
        if (moving && Object.keys(walkAnimation).length) {
          walkElapsed += delta;
          applyAnimation(walkAnimation, walkElapsed, true);
        } else {
          walkElapsed = 0;
          resetPose();
        }
      },
      playEmote(emote) {
        const animation = emote?.animation || emote?.tracks;
        if (!animation || typeof animation !== "object") return false;
        let duration = 0;
        Object.values(animation).forEach((tracks) => {
          Object.values(tracks || {}).forEach((track) => {
            if (Number.isFinite(track?.duration)) duration = Math.max(duration, track.duration);
          });
        });
        if (!duration) return false;
        resetPose();
        activeEmote = { animation, duration };
        emoteElapsed = 0;
        return true;
      },
      stopEmote() {
        activeEmote = null;
        emoteElapsed = 0;
        resetPose();
      },
      get isPlayingEmote() {
        return activeEmote !== null;
      }
    };
  }

  function createHud() {
    if (!document || !document.body) return null;

    const hud = document.createElement("div");
    hud.id = "mycode-character-hud";
    hud.style.position = "fixed";
    hud.style.left = "16px";
    hud.style.bottom = "16px";
    hud.style.zIndex = "999";
    hud.style.pointerEvents = "none";
    hud.style.color = "#fff";
    hud.style.fontFamily = "sans-serif";
    hud.style.fontSize = "12px";
    hud.style.display = "grid";
    hud.style.gap = "8px";

    const healthBar = document.createElement("div");
    healthBar.style.width = "180px";
    healthBar.style.height = "12px";
    healthBar.style.border = "1px solid rgba(255,255,255,0.4)";
    healthBar.style.background = "rgba(0,0,0,0.5)";
    healthBar.style.borderRadius = "6px";
    healthBar.style.overflow = "hidden";

    const healthFill = document.createElement("div");
    healthFill.style.width = "100%";
    healthFill.style.height = "100%";
    healthFill.style.background = "linear-gradient(90deg, #ff3b30, #ff9f43)";
    healthBar.appendChild(healthFill);

    const staminaBar = document.createElement("div");
    staminaBar.style.width = "180px";
    staminaBar.style.height = "10px";
    staminaBar.style.border = "1px solid rgba(255,255,255,0.4)";
    staminaBar.style.background = "rgba(0,0,0,0.5)";
    staminaBar.style.borderRadius = "6px";
    staminaBar.style.overflow = "hidden";

    const staminaFill = document.createElement("div");
    staminaFill.style.width = "100%";
    staminaFill.style.height = "100%";
    staminaFill.style.background = "linear-gradient(90deg, #00d084, #7df9ff)";
    staminaBar.appendChild(staminaFill);

    const healthLabel = document.createElement("div");
    healthLabel.textContent = "Health: 100";
    healthLabel.style.marginBottom = "-6px";
    const staminaLabel = document.createElement("div");
    staminaLabel.textContent = "Stamina: 100%";
    staminaLabel.style.marginBottom = "-6px";
    hud.appendChild(healthLabel);
    hud.appendChild(healthBar);
    hud.appendChild(staminaLabel);
    hud.appendChild(staminaBar);
    document.body.appendChild(hud);

    onThemeChange(({ isDark }) => {
      hud.style.color = isDark ? "#ffffff" : "#0f172a";
      hud.style.textShadow = isDark ? "none" : "0 1px 2px rgba(255, 255, 255, 0.85)";
      healthBar.style.borderColor = isDark ? "rgba(255,255,255,0.4)" : "rgba(15,23,42,0.35)";
      healthBar.style.background = isDark ? "rgba(0,0,0,0.5)" : "rgba(255,255,255,0.75)";
      staminaBar.style.borderColor = isDark ? "rgba(255,255,255,0.4)" : "rgba(15,23,42,0.35)";
      staminaBar.style.background = isDark ? "rgba(0,0,0,0.5)" : "rgba(255,255,255,0.75)";
    });

    return { hud, healthFill, staminaFill, healthLabel, staminaLabel };
  }

  function createCameraRig(options = {}) {
    const config = {
      camera: null,
      target: null,
      scene: null,
      getYaw: () => 0,
      height: 7,
      distance: 20,
      smoothing: 0.1,
      lookAtY: 1.5,
      domElement: null,
      initialYaw: 0,
      initialPitch: 0.18,
      minPitch: -1.1,
      maxPitch: 1.2,
      minDistance: 6,
      maxDistance: 35,
      invertY: false,
      ...options
    };

    const tempTarget = new THREE.Vector3();
    const raycaster = new THREE.Raycaster();
    const element = config.domElement || document.body;
    const keys = {};

    const state = {
      baseYaw: Number(config.getYaw()) || 0,
      orbitYaw: 0,
      orbitPitch: Number(config.initialPitch) || 0.18,
      currentYaw: Number(config.initialYaw) || 0,
      currentPitch: Number(config.initialPitch) || 0.18,
      currentDistance: Number(config.distance) || 20,
      baseFov: (config.camera && Number(config.camera.fov)) || 60,
      sprinting: false,
      dragging: false,
      pointerId: null,
      lastX: 0,
      lastY: 0,
      targetDistance: Number(config.distance) || 20
    };

    function getRaycastTargets() {
      if (!config.scene) return [];
      const results = [];
      config.scene.traverse((obj) => {
        if (obj.isMesh && obj !== config.target) {
          results.push(obj);
        }
      });
      return results;
    }

    function resolveCameraDistance(targetPos) {
      if (!config.camera || !config.target) return null;

      const playerForward = new THREE.Vector3(Math.sin(state.currentYaw), 0, Math.cos(state.currentYaw));
      const desired = playerForward.clone().multiplyScalar(-state.currentDistance);
      desired.y = Math.sin(state.currentPitch) * state.currentDistance;

      const candidate = targetPos.clone().add(desired);
      const obstacles = getRaycastTargets();
      if (!obstacles.length) return candidate;

      raycaster.set(targetPos, desired.clone().normalize());
      const hits = raycaster.intersectObjects(obstacles, false);
      if (!hits.length) return candidate;

      const hit = hits[0];
      const distanceToHit = hit.distance;

      if (distanceToHit > 0 && distanceToHit < desired.length() - 0.35) {
        const reduced = Math.max(config.minDistance, distanceToHit - 0.65);
        state.currentDistance = Math.min(state.currentDistance, reduced);
        state.targetDistance = Math.min(state.targetDistance, reduced);
      }

      return candidate;
    }

    element.addEventListener("contextmenu", (event) => {
      event.preventDefault();
    });

    element.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "mouse" && event.button !== 2) return;
      state.dragging = true;
      state.pointerId = event.pointerId;
      state.lastX = event.clientX;
      state.lastY = event.clientY;
      event.preventDefault();
    });

    window.addEventListener("pointermove", (event) => {
      if (!state.dragging || event.pointerId !== state.pointerId) return;

      const dx = event.clientX - state.lastX;
      const dy = event.clientY - state.lastY;
      state.lastX = event.clientX;
      state.lastY = event.clientY;

      state.orbitYaw -= dx * 0.006;
      const yFactor = config.invertY ? 1 : -1;
      state.orbitPitch = clamp(state.orbitPitch + yFactor * dy * 0.004, config.minPitch, config.maxPitch);
    });

    function releasePointer() {
      state.dragging = false;
      state.pointerId = null;
    }

    window.addEventListener("pointerup", releasePointer);
    window.addEventListener("pointercancel", releasePointer);

    element.addEventListener("wheel", (event) => {
      event.preventDefault();
      state.targetDistance = clamp(state.targetDistance + event.deltaY * 0.01, config.minDistance, config.maxDistance);
    }, { passive: false });

    window.addEventListener("keydown", (event) => {
      const key = event.key.toLowerCase();
      if (key === "i" || key === "o" || key === "shift") {
        keys[key] = true;
      }
    });

    window.addEventListener("keyup", (event) => {
      const key = event.key.toLowerCase();
      if (key === "i" || key === "o" || key === "shift") {
        keys[key] = false;
      }
    });

    return {
      setSprinting(active) {
        state.sprinting = Boolean(active);
      },
      update() {
        if (!config.camera) return;
        if (!config.target || !config.target.position) {
          config.camera.position.set(0, 8, 18);
          config.camera.lookAt(0, 3, 0);
          return;
        }

        if (!Number.isFinite(state.currentYaw) || !Number.isFinite(state.currentPitch) || !Number.isFinite(state.currentDistance)) {
          state.currentYaw = Number(config.initialYaw) || 0;
          state.currentPitch = Number(config.initialPitch) || 0.18;
          state.currentDistance = Number(config.distance) || 20;
          state.targetDistance = state.currentDistance;
        }

        if (!state.dragging) {
          state.baseYaw = Number(config.getYaw()) || state.baseYaw;
          state.orbitYaw *= 0.92;
          state.orbitPitch *= 0.92;
        }

        if (keys.i) state.targetDistance = clamp(state.targetDistance - 0.6, config.minDistance, config.maxDistance);
        if (keys.o) state.targetDistance = clamp(state.targetDistance + 0.6, config.minDistance, config.maxDistance);

        const sprintZoomOffset = state.sprinting ? 8 : 0;
        const desiredDistance = clamp(
          state.targetDistance + sprintZoomOffset,
          config.minDistance,
          config.maxDistance
        );
        state.currentDistance += (desiredDistance - state.currentDistance) * 0.12;
        const targetFov = state.baseFov + (state.sprinting ? 15 : 0);
        const nextFov = config.camera.fov + (targetFov - config.camera.fov) * 0.12;
        if (Math.abs(nextFov - config.camera.fov) > 0.01) {
          config.camera.fov = nextFov;
          config.camera.updateProjectionMatrix();
        }
        state.currentYaw += ((state.baseYaw + state.orbitYaw) - state.currentYaw) * 0.12;
        state.currentPitch += (state.orbitPitch - state.currentPitch) * 0.12;
        state.currentPitch = clamp(state.currentPitch, config.minPitch, config.maxPitch);

        tempTarget.copy(config.target.position);
        tempTarget.y += config.lookAtY;

        const angle = state.currentYaw;
        const playerForward = new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle));
        const desiredOffset = playerForward.clone().multiplyScalar(-state.currentDistance);
        desiredOffset.y = Math.sin(state.currentPitch) * state.currentDistance;

        const targetPos = tempTarget.clone().add(desiredOffset);
        const adjusted = resolveCameraDistance(tempTarget.clone()) || targetPos;
        config.camera.position.lerp(adjusted, config.smoothing);
        config.camera.lookAt(tempTarget);
      }
    };
  }

  function createCharacterRuntime(options = {}) {
    const cfg = {
      scene: null,
      camera: null,
      world: null,
      playerMat: null,
      body: null,
      mesh: null,
      color: 0x3498db,
      getYaw: () => 0,
      spawnPosition: { x: 0, y: 5, z: 0 },
      domElement: null,
      initialYaw: 0,
      initialPitch: 0.18,
      invertY: false,
      minPitch: -1.1,
      maxPitch: 1.2,
      minDistance: 6,
      maxDistance: 35,
      sprintMultiplier: 30,
      ...options
    };

    let runtimeBody = cfg.body;
    if (!runtimeBody && cfg.world && typeof CANNON !== "undefined") {
      runtimeBody = new CANNON.Body({
        mass: 12,
        fixedRotation: true,
        material: cfg.playerMat || null
      });
      runtimeBody.addShape(new CANNON.Box(new CANNON.Vec3(0.5, 1.5, 0.5)));
      runtimeBody.position.set(cfg.spawnPosition.x, cfg.spawnPosition.y, cfg.spawnPosition.z);
      cfg.world.addBody(runtimeBody);
    }

    const runtimeMesh = cfg.mesh || buildAvatarMesh({ shirtColor: cfg.color });
    if (cfg.scene && runtimeMesh.parent !== cfg.scene) {
      cfg.scene.add(runtimeMesh);
    }
    runtimeMesh.position.set(cfg.spawnPosition.x, cfg.spawnPosition.y, cfg.spawnPosition.z);

    const hud = createHud();
    let health = 100;
    let stamina = 100;
    let sprinting = false;
    const sprintMultiplier = Number(cfg.sprintMultiplier) || 30;
    const staminaDrainPerSecond = 30;
    const staminaRegenPerSecond = 20;

    const cameraRig = createCameraRig({
      camera: cfg.camera,
      target: runtimeMesh,
      scene: cfg.scene,
      getYaw: cfg.getYaw,
      height: 7,
      distance: 20,
      smoothing: 0.1,
      lookAtY: 1.5,
      domElement: cfg.domElement,
      initialYaw: cfg.initialYaw,
      initialPitch: cfg.initialPitch,
      invertY: cfg.invertY,
      minPitch: cfg.minPitch,
      maxPitch: cfg.maxPitch,
      minDistance: cfg.minDistance,
      maxDistance: cfg.maxDistance
    });

    function updateHud() {
      if (!hud) return;
      hud.healthFill.style.width = `${health}%`;
      hud.staminaFill.style.width = `${stamina}%`;
      hud.healthLabel.textContent = `Health: ${Math.ceil(health)}`;
      hud.staminaLabel.textContent = `Stamina: ${Math.ceil(stamina)}%`;
    }

    const characterStats = {};
    Object.defineProperties(characterStats, {
      health: { enumerable: true, get: () => health },
      stamina: { enumerable: true, get: () => `${Math.ceil(stamina)}%` },
      sprinting: { enumerable: true, get: () => sprinting }
    });
    window.MyCodeCharacterStats = characterStats;
    Object.defineProperties(window, {
      health: { configurable: true, get: () => health },
      stamina: { configurable: true, get: () => `${Math.ceil(stamina)}%` }
    });
    updateHud();

    return {
      body: runtimeBody,
      mesh: runtimeMesh,
      cameraRig,
      hud,
      get health() {
        return health;
      },
      get stamina() {
        return stamina;
      },
      get speedMultiplier() {
        return sprinting ? sprintMultiplier : 1;
      },
      takeDamage(amount) {
        if (!Number.isFinite(amount) || amount <= 0) return false;
        const previousHealth = health;
        health = clamp(health - amount, 0, 100);
        updateHud();
        return health < previousHealth;
      },
      restoreHealth() {
        health = 100;
        updateHud();
        return health;
      },
      updateStamina(deltaSeconds, sprintRequested) {
        const elapsed = clamp(Number(deltaSeconds) || 0, 0, 0.1);
        sprinting = Boolean(sprintRequested) && stamina > 0;
        if (sprinting) {
          stamina = clamp(stamina - staminaDrainPerSecond * elapsed, 0, 100);
          if (stamina === 0) sprinting = false;
        } else {
          stamina = clamp(stamina + staminaRegenPerSecond * elapsed, 0, 100);
        }
        cameraRig.setSprinting(sprinting);
        updateHud();
        return sprinting;
      },
      update() {
        if (runtimeBody) {
          runtimeMesh.position.copy(runtimeBody.position);
        }
        cameraRig.update();

        if (window.MyScript2Presence) {
          window.MyScript2Presence.setPosition(
            runtimeMesh.position.x,
            runtimeMesh.position.y,
            runtimeMesh.position.z
          );
        }
      }
    };
  }

  async function createPlayerIcon(options = {}) {
    let saved = {};
    let savedProfile = null;

    try {
      const rawProfile = localStorage.getItem("myscript2_avatar");
      if (rawProfile) {
        const parsedProfile = JSON.parse(rawProfile);
        if (parsedProfile && Array.isArray(parsedProfile.parts) && parsedProfile.parts.length > 0) {
          savedProfile = parsedProfile;
        }
      }
    } catch (_) {}

    try {
      for (const key of ["mycode_avatar_config", "avatar_config", "character_config"]) {
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === "object") {
            saved = parsed;
            break;
          }
        }
      }
    } catch (_) {}

    const {
      size = 96,
      color = saved.shirtColor ?? saved.color ?? 0x3498db,
      skinColor = saved.skinColor ?? 0xf1c27d,
      pantsColor = saved.pantsColor ?? 0x2c3e50,
      parts = saved.parts ?? {},
      profile = options.profile ?? savedProfile ?? saved.profile ?? null,
      yaw = 0.35
    } = options;

    if (typeof THREE === "undefined" || !document || !document.createElement) {
      return { blob: null, url: "" };
    }

    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;

    let renderer = null;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        preserveDrawingBuffer: true
      });
      renderer.setSize(size, size, false);
      renderer.setPixelRatio(1);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);

      const avatar = buildSavedProfileMesh(profile) || buildAvatarMesh({
        shirtColor: color,
        skinColor,
        pantsColor,
        parts
      });
      avatar.rotation.y = yaw;
      avatar.updateMatrixWorld(true);

      const box = new THREE.Box3().setFromObject(avatar);
      const center = box.isEmpty() ? new THREE.Vector3(0, 1.5, 0) : box.getCenter(new THREE.Vector3());
      const sphere = box.isEmpty()
        ? { radius: 2.2 }
        : box.getBoundingSphere(new THREE.Sphere());
      const fovRad = degToRad(camera.fov);
      const fitDist = (sphere.radius / Math.sin(fovRad / 2)) * 1.15;

      camera.position.set(center.x + fitDist * 0.35, center.y + fitDist * 0.18, center.z + fitDist);
      camera.lookAt(center);

      const ambient = new THREE.AmbientLight(0xffffff, 1.1);
      const dirLight = new THREE.DirectionalLight(0xffffff, 1.4);
      dirLight.position.set(3, 5, 4);
      scene.add(ambient, dirLight, avatar);

      const animator = createAvatarAnimator(avatar, profile);
      animator.update(0.05, true);
      avatar.updateMatrixWorld(true);
      renderer.render(scene, camera);

      const blob = await new Promise((resolve) => {
        try {
          if (typeof canvas.toBlob !== "function") {
            resolve(null);
            return;
          }
          canvas.toBlob((result) => resolve(result), "image/png");
        } catch (_) {
          resolve(null);
        }
      });

      let url = "";
      if (blob) {
        url = URL.createObjectURL(blob);
      } else {
        try {
          url = canvas.toDataURL("image/png");
        } catch (_) {
          url = "";
        }
      }

      return { blob, url };
    } catch (err) {
      console.warn("[character.js] Failed to create player icon:", err && err.message ? err.message : err, err);
      return { blob: null, url: "" };
    } finally {
      if (renderer) renderer.dispose();
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  async function applyPlayerIcon(imgOrSelector, options = {}) {
    const img = typeof imgOrSelector === "string"
      ? document.querySelector(imgOrSelector)
      : imgOrSelector;

    if (!(img instanceof HTMLImageElement)) return null;

    const prevUrl = img.dataset.iconBlobUrl;
    const { url } = await createPlayerIcon(options);
    if (url) {
      img.src = url;
      img.style.display = "inline-block";
      if (prevUrl && prevUrl.startsWith("blob:") && prevUrl !== url) {
        URL.revokeObjectURL(prevUrl);
      }
      if (url.startsWith("blob:")) {
        img.dataset.iconBlobUrl = url;
      } else {
        delete img.dataset.iconBlobUrl;
      }
    }
    return img;
  }

  window.MyCodeCharacter = {
    createPartMesh,
    buildAvatarMesh,
    buildSavedProfileMesh,
    createCameraRig,
    createCharacterRuntime,
    createAvatarAnimator,
    createPlayerIcon,
    applyPlayerIcon,
    getThemeMode,
    applyTheme: applyThemeState
  };

  if (!document || !document.body) return;

  // --- Shared Theme Styles for Presence, Chat & Mobile Controls ---
  const themeStyle = document.createElement("style");
  themeStyle.id = "myscript2-ui-theme-styles";
  themeStyle.textContent = `
    #myscript2-presence {
      --panel-bg: rgba(15, 23, 42, 0.96);
      --panel-text: #f8fafc;
      --panel-muted: #cbd5e1;
      --panel-border: #475569;
      --btn-bg: #0f172a;
      --btn-hover: #1e293b;
      --input-bg: #1e293b;
      --log-bg: #020617;
      --log-text: #e2e8f0;
      --death-text: #fca5a5;
      --shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
      position: fixed;
      left: 16px;
      bottom: 30px;
      z-index: 2147483000;
      color: var(--panel-text);
      font: 14px/1.4 system-ui, sans-serif;
    }
    body.theme-light #myscript2-presence {
      --panel-bg: rgba(248, 250, 252, 0.97);
      --panel-text: #0f172a;
      --panel-muted: #475569;
      --panel-border: #94a3b8;
      --btn-bg: rgba(255, 255, 255, 0.94);
      --btn-hover: #e2e8f0;
      --input-bg: #ffffff;
      --log-bg: #f1f5f9;
      --log-text: #0f172a;
      --death-text: #b91c1c;
      --shadow: 0 10px 26px rgba(15, 23, 42, 0.16);
    }
    #myscript2-presence * { box-sizing: border-box; }
    #myscript2-presence button {
      position: relative;
      bottom: 55px;
      min-height: 36px;
      min-width: 14vh;
      border: 1px solid var(--panel-border);
      border-radius: 7px;
      color: var(--panel-text);
      background: var(--btn-bg);
      font: inherit;
      cursor: pointer;
    }
    #myscript2-presence button:hover { background: var(--btn-hover); }
    #myscript2-presence .presence-toggle { box-shadow: 0 4px 18px rgba(0, 0, 0, 0.35); }
    #myscript2-presence .presence-panel {
      width: min(300px, calc(100vw - 32px));
      max-height: 55vh;
      overflow: auto;
      margin-bottom: 8px;
      padding: 14px;
      border: 1px solid var(--panel-border);
      border-radius: 10px;
      background: var(--panel-bg);
      box-shadow: var(--shadow);
    }
    #myscript2-presence .presence-panel[hidden] { display: none; }
    #myscript2-presence .presence-title { margin-bottom: 7px; font-weight: 700; }
    #myscript2-presence .presence-status,
    #myscript2-presence .presence-help { color: var(--panel-muted); font-size: 12px; }
    #myscript2-presence .presence-list {
      display: grid;
      gap: 4px;
      max-height: 150px;
      margin: 8px 0 12px;
      padding: 0;
      overflow: auto;
      list-style: none;
    }
    #myscript2-presence .presence-list li {
      display: grid;
      grid-template-columns: 8px minmax(0, 1fr);
      align-items: start;
      column-gap: 8px;
      overflow-wrap: anywhere;
    }
    #myscript2-presence .presence-dot {
      width: 8px;
      height: 8px;
      flex: 0 0 8px;
      border-radius: 50%;
      background: #22c55e;
      margin-top: 6px;
    }
    #myscript2-presence .presence-player-name { font-weight: 650; }
    #myscript2-presence .presence-player-location {
      grid-column: 2;
      color: var(--panel-muted);
      font-size: 12px;
    }
    #myscript2-presence .presence-name-form label { display: block; margin-bottom: 4px; font-size: 12px; }
    #myscript2-presence .presence-name-row { display: flex; gap: 6px; }
    #myscript2-presence input {
      width: 100%;
      min-width: 0;
      padding: 7px;
      border: 1px solid var(--panel-border);
      border-radius: 6px;
      color: var(--panel-text);
      background: var(--input-bg);
      font: inherit;
    }
    #myscript2-presence .presence-help { margin-top: 9px; }

    #myscript2-chat {
      --panel-bg: rgba(15, 23, 42, 0.96);
      --panel-text: #f8fafc;
      --panel-muted: #94a3b8;
      --panel-border: #475569;
      --btn-bg: #0f172a;
      --btn-hover: #1e293b;
      --input-bg: #1e293b;
      --log-bg: #020617;
      --log-text: #e2e8f0;
      --death-text: #fca5a5;
      --shadow: 0 12px 32px rgba(0, 0, 0, 0.58);
      position: fixed;
      right: 16px;
      bottom: 16px;
      z-index: 2147483000;
      color: var(--panel-text);
      font: 14px/1.4 system-ui, sans-serif;
    }
    body.theme-light #myscript2-chat {
      --panel-bg: rgba(248, 250, 252, 0.97);
      --panel-text: #0f172a;
      --panel-muted: #475569;
      --panel-border: #94a3b8;
      --btn-bg: rgba(255, 255, 255, 0.94);
      --btn-hover: #e2e8f0;
      --input-bg: #ffffff;
      --log-bg: #f1f5f9;
      --log-text: #0f172a;
      --death-text: #b91c1c;
      --shadow: 0 10px 26px rgba(15, 23, 42, 0.16);
    }
    #myscript2-chat * { box-sizing: border-box; }
    #myscript2-chat button {
      padding: 7px 11px;
      border: 1px solid var(--panel-border);
      border-radius: 6px;
      color: var(--panel-text);
      background: var(--btn-bg);
      font: inherit;
      cursor: pointer;
    }
    #myscript2-chat button:hover { background: var(--btn-hover); }
    #myscript2-chat .chat-toggle { float: right; box-shadow: 0 4px 18px rgba(0, 0, 0, 0.35); }
    #myscript2-chat .chat-panel {
      clear: both;
      display: flex;
      flex-direction: column;
      gap: 8px;
      width: min(360px, calc(100vw - 32px));
      height: min(460px, calc(100vh - 100px));
      overflow-y: auto;
      margin-bottom: 9px;
      padding: 10px;
      border: 1px solid var(--panel-border);
      border-radius: 9px;
      background: var(--panel-bg);
      box-shadow: var(--shadow);
    }
    #myscript2-chat .chat-panel[hidden] { display: none; }
    #myscript2-chat header { display: flex; justify-content: space-between; align-items: center; }
    #myscript2-chat .chat-status { color: var(--panel-muted); font-size: 11px; }
    #myscript2-chat .chat-scope-tabs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; }
    #myscript2-chat .chat-scope-tab { padding: 5px 4px; font-size: 11px; }
    #myscript2-chat .chat-scope-tab[aria-selected="true"] { border-color: #38bdf8; box-shadow: inset 0 0 0 1px #38bdf8; }
    #myscript2-chat .chat-scope-hint { color: var(--panel-muted); font-size: 10px; }
    #myscript2-chat .chat-history-tools { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
    #myscript2-chat .chat-history-tools label { display: flex; align-items: center; gap: 4px; color: var(--panel-muted); font-size: 11px; }
    #myscript2-chat .chat-history-tools input { width: 54px; padding: 5px; }
    #myscript2-chat .chat-history-tools button { padding: 5px 7px; font-size: 11px; }
    #myscript2-chat .chat-history-status { flex: 1 1 100%; color: var(--panel-muted); font-size: 10px; }
    #myscript2-chat .chat-messages {
      display: flex;
      flex: 1;
      min-height: 48px;
      flex-direction: column;
      gap: 5px;
      overflow: auto;
      overflow-wrap: anywhere;
      padding: 6px;
      border-radius: 5px;
      background: var(--log-bg);
    }
    #myscript2-chat .chat-message { color: var(--log-text); }
    #myscript2-chat .chat-message.chat-death { color: var(--death-text); font-weight: 700; }
    #myscript2-chat .chat-whisper { border: 1px solid var(--panel-border); border-radius: 6px; padding: 5px 7px; }
    #myscript2-chat .chat-whisper summary { color: var(--panel-text); cursor: pointer; font-size: 11px; font-weight: 650; }
    #myscript2-chat .chat-whisper-fields { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; margin-top: 6px; }
    #myscript2-chat .chat-whisper-fields label { display: flex; flex-direction: column; gap: 3px; color: var(--panel-muted); font-size: 10px; }
    #myscript2-chat .chat-whisper-fields select { width: 100%; min-width: 0; padding: 5px; border: 1px solid var(--panel-border); border-radius: 5px; color: var(--panel-text); background: var(--input-bg); font: inherit; }
    #myscript2-chat .chat-whisper-status { grid-column: 1 / -1; margin: 0; color: var(--panel-muted); font-size: 10px; }
    #myscript2-chat .chat-safe-picker { display: flex; flex-direction: column; gap: 4px; }
    #myscript2-chat .chat-search-label { color: var(--panel-muted); font-size: 11px; }
    #myscript2-chat .chat-search {
      width: 100%;
      min-width: 0;
      padding: 7px 8px;
      border: 1px solid var(--panel-border);
      border-radius: 6px;
      color: var(--panel-text);
      background: var(--input-bg);
      font: inherit;
    }
    #myscript2-chat .chat-phrase-list {
      display: grid;
      gap: 3px;
      max-height: 82px;
      overflow: auto;
      padding-right: 2px;
    }
    #myscript2-chat .chat-phrase {
      width: 100%;
      min-height: 28px;
      padding: 4px 7px;
      overflow-wrap: anywhere;
      text-align: left;
      font-size: 12px;
    }
    #myscript2-chat .chat-phrase[aria-pressed="true"] {
      border-color: #38bdf8;
      box-shadow: inset 0 0 0 1px #38bdf8;
    }
    #myscript2-chat .chat-phrase-help {
      margin: 0;
      color: var(--panel-muted);
      font-size: 11px;
    }
    #myscript2-chat .chat-form { display: flex; gap: 6px; }
    #myscript2-chat .chat-input {
      flex: 1;
      min-width: 0;
      padding: 8px;
      border: 1px solid var(--panel-border);
      border-radius: 6px;
      color: var(--panel-text);
      background: var(--input-bg);
      font: inherit;
    }
    #myscript2-chat .chat-form button:disabled {
      cursor: not-allowed;
      opacity: 0.55;
    }
    .is-pressed {
      transform: scale(0.97);
      opacity: 0.9;
    }
    html.device-mobile #myscript2-presence .presence-panel,
    html.device-mobile #myscript2-chat .chat-panel {
      max-height: 75vh;
    }
  `;
  document.head.appendChild(themeStyle);

  // --- Presence Module ---
  const presenceScript = document.querySelector("script[data-game]");
  const game = presenceScript?.dataset.game || "3d-world";
  const requestedServer = new URLSearchParams(location.search).get("server") || presenceScript?.dataset.server || "main";
  const gameServer = /^[A-Za-z0-9_-]{1,48}$/.test(requestedServer) ? requestedServer : "main";
  const apiBase = "https://mycode.mycode-web.workers.dev";
  const storage = window.localStorage;
  const playerIdKey = "myscript2_player_id";
  const playerId = sessionStorage.getItem(playerIdKey)
    || (crypto.randomUUID ? crypto.randomUUID() : `player_${Date.now()}_${Math.random().toString(36).slice(2)}`);
  sessionStorage.setItem(playerIdKey, playerId);
  const playerKeyStorageKey = `myscript2_player_key:${playerId}`;
  const playerKey = sessionStorage.getItem(playerKeyStorageKey)
    || Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  sessionStorage.setItem(playerKeyStorageKey, playerKey);
  let currentPosition = null;

  const getAvatar = () => {
    const savedAvatar = storage.getItem("myscript2_avatar");
    if (!savedAvatar) return null;
    try {
      return JSON.parse(savedAvatar);
    } catch (error) {
      console.error("Saved avatar data could not be read.", error);
      return null;
    }
  };

  window.MyScript2Presence = {
    setPosition(x, y, z) {
      if (![x, y, z].every(Number.isFinite)) return;
      currentPosition = { x, y, z };
    },
    setPlayers(players) {
      if (game === "3d-world" && typeof window.updateRemotePlayers === "function") {
        window.updateRemotePlayers(players, playerId);
      }
    },
    getAvatar,
  };

  const widget = document.createElement("aside");
  widget.id = "myscript2-presence";
  widget.innerHTML = `
    <button class="presence-toggle" type="button" aria-expanded="false">Players <span class="presence-count">…</span></button>
    <section class="presence-panel" hidden>
      <div class="presence-title">Players online</div>
      <div class="presence-status" role="status">Connecting to server…</div>
      <ul class="presence-list"></ul>
      <form class="presence-name-form">
        <label for="presence-name">Display name</label>
        <div class="presence-name-row">
          <input id="presence-name" maxlength="40" autocomplete="nickname">
          <button type="submit">Save</button>
        </div>
      </form>
      <div class="presence-help">Live session presence via ${apiBase}.</div>
    </section>`;
  document.body.appendChild(widget);

  const presenceToggle = widget.querySelector(".presence-toggle");
  const presencePanel = widget.querySelector(".presence-panel");
  const presenceStatus = widget.querySelector(".presence-status");
  const presenceCount = widget.querySelector(".presence-count");
  const presenceList = widget.querySelector(".presence-list");
  const nameInput = widget.querySelector("#presence-name");
  const nameForm = widget.querySelector(".presence-name-form");
  let activePlayers = [];
  const savedName = storage.getItem("player_name") || storage.getItem("current_user") || "";
  const urlName = new URLSearchParams(location.search).get("username12")?.trim().slice(0, 40);
  const lockedName = game === "3d-world" ? (urlName || "Player") : null;
  nameInput.value = lockedName ?? (savedName || `Player ${playerId.slice(0, 4)}`);
  if (lockedName !== null) {
    nameInput.readOnly = true;
    nameForm.querySelector("button[type=submit]").hidden = true;
    nameForm.querySelector("label").textContent = "Display name (from link)";
  }

  presenceToggle.addEventListener("click", () => {
    presencePanel.hidden = !presencePanel.hidden;
    presenceToggle.setAttribute("aria-expanded", String(!presencePanel.hidden));
  });

  const playerName = () => {
    if (lockedName !== null) return lockedName;
    const name = (storage.getItem("player_name") || storage.getItem("current_user") || nameInput.value).trim();
    return name.slice(0, 40) || `Player ${playerId.slice(0, 4)}`;
  };
  const presenceApiUrl = `${apiBase}/api/players`;
  const sendPresence = (payload) => fetch(presenceApiUrl, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=UTF-8" },
    body: JSON.stringify(payload),
    cache: "no-store",
  });
  const refreshPlayers = async () => {
    const response = await fetch(presenceApiUrl, { cache: "no-store" });
    if (!response.ok) throw new Error(`Presence server returned ${response.status}.`);
    const data = await response.json();
    const players = Array.isArray(data.players) ? data.players : [];
    window.MyScript2Chat?.updatePlayers(players);
    activePlayers = players;
    window.MyScript2Presence.setPlayers(activePlayers);
    presenceList.replaceChildren();
    activePlayers.forEach((player) => {
      const item = document.createElement("li");
      const dot = document.createElement("span");
      dot.className = "presence-dot";
      const label = document.createElement("span");
      label.className = "presence-player-name";
      label.textContent = `${player.name}${player.id === playerId ? " (you)" : ""}`;
      const loc = document.createElement("span");
      loc.className = "presence-player-location";
      const gameNames = {
        "3d-world": "3D World",
        "3d-maker": "3D Game Maker",
        snake: "Snake",
        pong: "Pong",
        lobby: "Home",
      };
      const position = player.position;
      loc.textContent = position
        ? `${gameNames[player.game] || player.game} · X ${position.x.toFixed(1)}, Y ${position.y.toFixed(1)}, Z ${position.z.toFixed(1)}`
        : gameNames[player.game] || player.game;
      item.append(dot, label, loc);
      presenceList.appendChild(item);
    });
    presenceCount.textContent = String(activePlayers.length);
    presenceStatus.textContent = `${activePlayers.length} player${activePlayers.length === 1 ? "" : "s"} connected`;
  };
  const heartbeat = async () => {
    const response = await sendPresence({
      action: "heartbeat",
      id: playerId,
      playerKey,
      name: playerName(),
      game,
      server: gameServer,
      isMobile: detectDevice().isMobile,
      position: game === "3d-world" ? currentPosition : null,
      avatar: game === "3d-world" ? getAvatar() : null,
    });
    if (!response.ok) throw new Error(`Presence server returned ${response.status}.`);
    await refreshPlayers();
  };

  nameForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (lockedName !== null) return;
    const name = nameInput.value.trim().slice(0, 40);
    if (!name) {
      presenceStatus.textContent = "Enter a display name first.";
      nameInput.focus();
      return;
    }
    storage.setItem("player_name", name);
    try {
      await heartbeat();
    } catch (error) {
      presenceStatus.textContent = `Presence server unavailable: ${error.message}`;
    }
  });

  const connect = async () => {
    try {
      await heartbeat();
    } catch (_) {
      presenceCount.textContent = "!";
      presenceStatus.textContent = "Presence server unavailable. Start PlayerPresenceServer.py.";
    }
  };
  if (game === "3d-world") {
    window.updateLocalAvatar?.(getAvatar());
    window.addEventListener("storage", (event) => {
      if (event.key !== "myscript2_avatar") return;
      window.updateLocalAvatar?.(getAvatar());
      connect();
    });
  }
  connect();
  const heartbeatTimer = window.setInterval(connect, game === "3d-world" ? 250 : 10000);
  window.addEventListener("pagehide", () => {
    window.clearInterval(heartbeatTimer);
    const body = JSON.stringify({ action: "leave", id: playerId, playerKey });
    navigator.sendBeacon?.(presenceApiUrl, new Blob([body], { type: "text/plain" }));
  }, { once: true });

  // --- Chat Module ---
  const chatToggle = window.MyScript2ChatToggle ?? true;
  if (!chatToggle) {
    enhanceAllInteractiveElements(widget);
    return;
  }

  const chatPlayerName = new URLSearchParams(location.search).get("username12")?.trim().slice(0, 40)
    || storage.getItem("player_name")
    || storage.getItem("current_user")
    || "Player";
  const chatApiUrl = `${apiBase}/api/chat`;
  const gameNames = {
    "3d-world": "3D Game",
    "3d-maker": "3D Studio",
    snake: "Snake",
    pong: "Pong",
    lobby: "Home",
  };
  const scopeNames = { server: "Game Server", game: "Game Global", platform: "Platform" };
  const safeChatPhrases = [
    "Hello!",
    "Hi there!",
    "Good morning!",
    "Good afternoon!",
    "Good evening!",
    "How are you?",
    "I'm doing well!",
    "Nice to meet you!",
    "Welcome!",
    "Good to see you!",
    "Want to play?",
    "Let's play!",
    "Are you ready?",
    "Let's go!",
    "Follow me!",
    "Wait for me!",
    "Over here!",
    "Come this way!",
    "Can you help me?",
    "I can help!",
    "Thank you!",
    "You're welcome!",
    "Please.",
    "Sorry about that.",
    "No problem!",
    "Yes.",
    "No.",
    "Maybe later.",
    "Okay!",
    "Good game!",
    "That was fun!",
    "Nice work!",
    "Great job!",
    "Good luck!",
    "Have fun!",
    "We can do it!",
    "Let's try again!",
    "Your turn!",
    "Watch out!",
    "I found it!",
    "I need a break.",
    "See you later!",
    "Bye!"
  ];
  const seenMessages = new Set();
  let lastSequence = 0;
  let firstSequence = null;
  let historyLoaded = false;
  let historyLimit = 50;
  let activeScope = "game";
  let scopeGeneration = 0;
  let pollInFlight = false;
  let selectedPhrase = "";
  let whisperCommand = null;
  let channel = null;

  const root = document.createElement("aside");
  root.id = "myscript2-chat";
  root.innerHTML = `
    <button class="chat-toggle" type="button" aria-expanded="false">Chat (T)</button>
    <section class="chat-panel" aria-label="Game chat" hidden>
      <header><strong>Chat</strong><span class="chat-status" role="status">Connecting…</span></header>
      <nav class="chat-scope-tabs" role="tablist" aria-label="Chat scope">
        <button class="chat-scope-tab" type="button" role="tab" data-scope="server" aria-selected="false">Server</button>
        <button class="chat-scope-tab" type="button" role="tab" data-scope="game" aria-selected="true">Game Global</button>
        <button class="chat-scope-tab" type="button" role="tab" data-scope="platform" aria-selected="false">Platform</button>
      </nav>
      <div class="chat-scope-hint">Server room: ${gameServer}</div>
      <div class="chat-history-tools">
        <label>Load <input class="chat-history-limit" type="number" min="1" max="500" value="50" aria-label="Number of messages to load"> messages</label>
        <button class="chat-history-load" type="button">Load</button>
        <button class="chat-history-all" type="button">Load all</button>
        <button class="chat-history-older" type="button">Older</button>
        <span class="chat-history-status" role="status">Up to 500 recent messages are available.</span>
      </div>
      <div class="chat-messages" role="log" aria-live="polite"></div>
      <details class="chat-whisper">
        <summary>Whisper (/Whisper [Player] [Platform, Game, or Game Server] M: [Message])</summary>
        <div class="chat-whisper-fields">
          <label>Player<select class="chat-whisper-player" aria-label="Whisper recipient"><option value="">Choose an online player</option></select></label>
          <label>Where<select class="chat-whisper-scope" aria-label="Whisper destination">
            <option value="server">Game Server</option>
            <option value="game">Game Global</option>
            <option value="platform">Platform</option>
          </select></label>
          <p class="chat-whisper-status" role="status">Whispers are returned only in the sender's and recipient's feeds.</p>
        </div>
      </details>
      <div class="chat-safe-picker">
        <label class="chat-search-label" for="myscript2-chat-search">Find a safe message or enter a whisper command</label>
        <input class="chat-search" id="myscript2-chat-search" type="search" autocomplete="off" aria-label="Search safe messages or enter a whisper command" placeholder="Search phrases or /Whisper name Game M: Hi!">
        <div class="chat-phrase-list" role="group" aria-label="Safe chat message options"></div>
        <p class="chat-phrase-help" aria-live="polite">Choose a phrase to send.</p>
      </div>
      <form class="chat-form">
        <input class="chat-input" maxlength="240" autocomplete="off" aria-label="Selected chat message" placeholder="Choose a message above" readonly>
        <button class="chat-send" type="submit" disabled>Send</button>
      </form>
    </section>`;
  document.body.appendChild(root);

  const toggle = root.querySelector(".chat-toggle");
  const panel = root.querySelector(".chat-panel");
  const status = root.querySelector(".chat-status");
  const messages = root.querySelector(".chat-messages");
  const form = root.querySelector(".chat-form");
  const input = root.querySelector(".chat-input");
  const search = root.querySelector(".chat-search");
  const phraseList = root.querySelector(".chat-phrase-list");
  const phraseHelp = root.querySelector(".chat-phrase-help");
  const sendButton = root.querySelector(".chat-send");
  const scopeTabs = [...root.querySelectorAll(".chat-scope-tab")];
  const historyLimitInput = root.querySelector(".chat-history-limit");
  const historyStatus = root.querySelector(".chat-history-status");
  const historyLoadButton = root.querySelector(".chat-history-load");
  const historyAllButton = root.querySelector(".chat-history-all");
  const historyOlderButton = root.querySelector(".chat-history-older");
  const whisperDetails = root.querySelector(".chat-whisper");
  const whisperPlayer = root.querySelector(".chat-whisper-player");
  const whisperScope = root.querySelector(".chat-whisper-scope");
  const whisperStatus = root.querySelector(".chat-whisper-status");
  whisperScope.value = activeScope;

  function displayGameName(gameId) {
    return gameNames[gameId] || gameId.replace(/-/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
  }

  function renderWhisperPlayers(players = activePlayers) {
    const previousId = whisperPlayer.value;
    const selectedScope = whisperScope.value;
    const availablePlayers = players.filter((player) => (
      player.id !== playerId
      && (
        selectedScope === "platform"
        || (player.game === game && (selectedScope !== "server" || (player.server ?? "main") === gameServer))
      )
    ));
    whisperPlayer.replaceChildren(new Option("Choose an online player", ""));
    availablePlayers.forEach((player) => {
      const option = new Option(`${player.name} · ${displayGameName(player.game)}`, player.id);
      whisperPlayer.appendChild(option);
    });
    if (availablePlayers.some((player) => player.id === previousId)) whisperPlayer.value = previousId;
    whisperStatus.textContent = availablePlayers.length
      ? `${availablePlayers.length} player${availablePlayers.length === 1 ? "" : "s"} online in this destination.`
      : "No other players are online in this destination.";
  }

  function updateSendButton() {
    const hasWhisperTarget = whisperCommand !== null || !whisperDetails.open || Boolean(whisperPlayer.value);
    sendButton.disabled = !selectedPhrase || !hasWhisperTarget;
  }

  function renderSafePhrases() {
    const query = search.value.trim().toLocaleLowerCase();
    const matches = safeChatPhrases.filter((phrase) => phrase.toLocaleLowerCase().includes(query));
    phraseList.replaceChildren();

    if (!matches.length) {
      phraseHelp.textContent = "No safe messages found. Try another search.";
      return;
    }

    for (const phrase of matches) {
      const option = document.createElement("button");
      option.className = "chat-phrase";
      option.type = "button";
      option.setAttribute("aria-pressed", String(phrase === selectedPhrase));
      option.textContent = phrase;
      option.addEventListener("click", () => {
        selectedPhrase = phrase;
        whisperCommand = null;
        input.value = phrase;
        phraseHelp.textContent = `Selected: ${phrase}`;
        updateSendButton();
        phraseList.querySelectorAll(".chat-phrase").forEach((item) => {
          item.setAttribute("aria-pressed", String(item === option));
        });
      });
      phraseList.appendChild(option);
    }
  }

  function handleSearchInput() {
    selectedPhrase = "";
    whisperCommand = null;
    input.value = "";
    phraseHelp.textContent = "Choose a phrase to send.";
    renderSafePhrases();

    if (/^\/whisper\b/i.test(search.value.trim())) {
      const match = search.value.trim().match(/^\/whisper\s+(.+?)\s+(platform|game|game\s+server)\s+m:\s*(.+)$/i);
      if (!match) {
        phraseHelp.textContent = "Use /Whisper [online player] [Platform, Game, or Game Server] M: [safe phrase].";
      } else {
        const phrase = safeChatPhrases.find((item) => item.toLocaleLowerCase() === match[3].trim().toLocaleLowerCase());
        const scopeText = match[2].toLocaleLowerCase().replace(/\s+/g, " ");
        const scope = scopeText === "game server" ? "server" : scopeText === "platform" ? "platform" : "game";
        const target = activePlayers.find((player) => {
          const nameMatches = player.name.toLocaleLowerCase() === match[1].trim().toLocaleLowerCase();
          const inDestination = scope === "platform"
            || (player.game === game && (scope !== "server" || (player.server ?? "main") === gameServer));
          return player.id !== playerId && nameMatches && inDestination;
        });
        if (target && phrase) {
          selectedPhrase = phrase;
          input.value = phrase;
          whisperCommand = { scope, recipientId: target.id, recipientName: target.name };
          phraseHelp.textContent = `/Whisper ${target.name} ${scopeNames[scope]} M: ${phrase}`;
        } else {
          phraseHelp.textContent = "Choose an online player in that destination and use one of the approved phrases.";
        }
      }
    }
    updateSendButton();
  }

  function setOpen(open, focusSearch = false) {
    panel.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    if (open) {
      toggle.removeAttribute("aria-label");
      messages.scrollTop = messages.scrollHeight;
      if (focusSearch) search.focus();
    }
  }

  function appendMessage(message, notify = false, prepend = false) {
    const key = message.sequence ?? message.id;
    if (key !== undefined && seenMessages.has(key)) return;
    if (key !== undefined) seenMessages.add(key);

    const item = document.createElement("div");
    item.className = `chat-message${message.kind === "death" ? " chat-death" : ""}`;
    const senderName = message.playerId === playerId ? "Me" : message.name;
    if (message.kind === "death") {
      item.textContent = message.text;
    } else if (message.recipientId) {
      const direction = message.playerId === playerId
        ? `to ${message.recipientName || "player"}`
        : `from ${message.name}`;
      item.textContent = `Whisper ${direction} (${scopeNames[message.scope] || "Game Global"}): ${message.text}`;
    } else {
      const gamePrefix = message.scope === "platform" ? `[${displayGameName(message.game)}] ` : "";
      item.textContent = `${gamePrefix}${senderName}: ${message.text}`;
    }
    if (prepend) messages.prepend(item);
    else messages.appendChild(item);
    while (messages.childElementCount > 500) {
      if (prepend) messages.lastElementChild.remove();
      else messages.firstElementChild.remove();
    }
    if (Number.isSafeInteger(message.sequence)) {
      firstSequence = firstSequence === null ? message.sequence : Math.min(firstSequence, message.sequence);
    }
    if (panel.hidden) toggle.setAttribute("aria-label", "New chat message");
    if (!prepend) messages.scrollTop = messages.scrollHeight;
    if (notify && message.kind === "death") setOpen(true);
  }

  async function request(url, options = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);
    try {
      return await fetch(url, { ...options, signal: controller.signal, cache: "no-store" });
    } finally {
      clearTimeout(timeout);
    }
  }

  function createMessagesUrl({ after = null, before = null, limit = historyLimit, latest = false } = {}) {
    const params = new URLSearchParams({
      game,
      scope: activeScope,
      server: gameServer,
      playerId,
      limit: String(limit),
    });
    if (after !== null) params.set("after", String(after));
    if (before !== null) params.set("before", String(before));
    if (latest) params.set("latest", "1");
    return `${chatApiUrl}?${params}`;
  }

  async function loadLatestMessages(limit = historyLimit) {
    if (pollInFlight) return false;
    pollInFlight = true;
    const generation = scopeGeneration;
    try {
      const response = await request(createMessagesUrl({ limit, latest: true }), {
        headers: { "X-Player-Key": playerKey },
      });
      if (!response.ok) throw new Error(`Chat server returned ${response.status}.`);
      const data = await response.json();
      if (generation !== scopeGeneration) return false;
      messages.replaceChildren();
      seenMessages.clear();
      firstSequence = null;
      lastSequence = 0;
      for (const message of data.messages || []) {
        appendMessage(message);
        if (Number.isSafeInteger(message.sequence)) lastSequence = Math.max(lastSequence, message.sequence);
      }
      historyLoaded = true;
      status.textContent = "Connected";
      historyStatus.textContent = `${data.messages?.length || 0} ${data.messages?.length === 1 ? "message" : "messages"} loaded.`;
      return true;
    } catch (error) {
      if (generation === scopeGeneration) {
        status.textContent = "Chat unavailable";
        historyStatus.textContent = error.message;
      }
      return false;
    } finally {
      pollInFlight = false;
    }
  }

  async function loadOlderMessages() {
    if (firstSequence === null) {
      historyStatus.textContent = "There are no older messages to load.";
      return;
    }
    if (pollInFlight) return;
    const count = Number(historyLimitInput.value);
    if (!Number.isSafeInteger(count) || count < 1 || count > 500) {
      historyStatus.textContent = "Enter a number from 1 to 500.";
      return;
    }
    pollInFlight = true;
    const generation = scopeGeneration;
    const previousHeight = messages.scrollHeight;
    const previousTop = messages.scrollTop;
    try {
      const response = await request(createMessagesUrl({ before: firstSequence, limit: count }), {
        headers: { "X-Player-Key": playerKey },
      });
      if (!response.ok) throw new Error(`Chat server returned ${response.status}.`);
      const data = await response.json();
      if (generation !== scopeGeneration) return;
      for (const message of [...(data.messages || [])].reverse()) appendMessage(message, false, true);
      messages.scrollTop = messages.scrollHeight - previousHeight + previousTop;
      historyStatus.textContent = data.messages?.length
        ? `${data.messages.length} older ${data.messages.length === 1 ? "message" : "messages"} loaded.`
        : "There are no older messages to load.";
    } catch (error) {
      if (generation === scopeGeneration) historyStatus.textContent = error.message;
    } finally {
      pollInFlight = false;
    }
  }

  async function pollMessages() {
    if (pollInFlight) return;
    if (!historyLoaded) {
      await loadLatestMessages();
      return;
    }
    pollInFlight = true;
    const generation = scopeGeneration;
    const scope = activeScope;
    try {
      const response = await request(createMessagesUrl({ after: lastSequence, limit: 100 }), {
        headers: { "X-Player-Key": playerKey },
      });
      if (!response.ok) throw new Error(`Chat server returned ${response.status}.`);
      const data = await response.json();
      if (generation !== scopeGeneration || scope !== activeScope) return;
      for (const message of data.messages || []) {
        appendMessage(message, true);
        if (Number.isSafeInteger(message.sequence)) lastSequence = Math.max(lastSequence, message.sequence);
      }
      status.textContent = "Connected";
    } catch {
      if (generation === scopeGeneration) status.textContent = "Chat unavailable";
    } finally {
      pollInFlight = false;
    }
  }

  function setScope(scope, load = true) {
    if (!["server", "game", "platform"].includes(scope) || scope === activeScope) return;
    activeScope = scope;
    scopeGeneration += 1;
    historyLoaded = false;
    firstSequence = null;
    lastSequence = 0;
    seenMessages.clear();
    messages.replaceChildren();
    scopeTabs.forEach((tab) => tab.setAttribute("aria-selected", String(tab.dataset.scope === scope)));
    if (whisperScope.value !== scope) whisperScope.value = scope;
    renderWhisperPlayers();
    historyStatus.textContent = "Loading messages…";
    if (load) pollMessages();
  }

  async function sendMessage(text, kind = "chat", route = {}) {
    const cleanText = String(text).trim().slice(0, 240);
    if (!cleanText) return false;
    const payload = {
      id: playerId,
      name: chatPlayerName,
      game,
      server: gameServer,
      scope: route.scope || "game",
      text: cleanText,
      kind,
    };
    if (route.recipientId) {
      payload.recipientId = route.recipientId;
      payload.playerKey = playerKey;
    }
    try {
      const response = await request(chatApiUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=UTF-8" },
        body: JSON.stringify(payload)
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || `Chat server returned ${response.status}.`);
      }
      const data = await response.json();
      appendMessage(data.message, kind === "death");
      if (Number.isSafeInteger(data.message?.sequence)) {
        lastSequence = Math.max(lastSequence, data.message.sequence);
      }
      status.textContent = "Connected";
    } catch (error) {
      if (route.recipientId) {
        status.textContent = `Whisper failed: ${error.message}`;
        return false;
      }
      appendMessage({
        id: `local-${Date.now()}-${Math.random()}`,
        playerId,
        name: chatPlayerName,
        game,
        server: gameServer,
        scope: payload.scope,
        text: cleanText,
        kind,
      }, kind === "death");
      status.textContent = `Offline · ${error.message}`;
      try {
        channel?.postMessage({ ...payload, playerId });
      } catch {}
    }
    return true;
  }

  if ("BroadcastChannel" in window) {
    channel = new BroadcastChannel("myscript2-game-chat");
    channel.addEventListener("message", (event) => {
      const message = event.data;
      if (!message?.name || !message?.text || message.recipientId) return;
      const matchesScope = message.scope === activeScope
        && (activeScope === "platform"
          || (message.game === game && (activeScope !== "server" || (message.server ?? "main") === gameServer)));
      if (matchesScope) appendMessage({
        ...message,
        id: `broadcast-${Date.now()}-${Math.random()}`,
      }, true);
    });
  }

  scopeTabs.forEach((tab) => tab.addEventListener("click", () => setScope(tab.dataset.scope)));
  whisperScope.addEventListener("change", () => renderWhisperPlayers());
  whisperPlayer.addEventListener("change", updateSendButton);
  whisperDetails.addEventListener("toggle", updateSendButton);
  historyLoadButton.addEventListener("click", async () => {
    const count = Number(historyLimitInput.value);
    if (!Number.isSafeInteger(count) || count < 1 || count > 500) {
      historyStatus.textContent = "Enter a number from 1 to 500.";
      return;
    }
    historyLimit = count;
    historyStatus.textContent = "Loading messages…";
    await loadLatestMessages(count);
  });
  historyAllButton.addEventListener("click", async () => {
    if (!window.confirm("Load up to 500 recent messages? Loading all at once may slow or freeze the game. Continue?")) return;
    historyLimitInput.value = "500";
    historyLimit = 500;
    historyStatus.textContent = "Loading up to 500 messages…";
    await loadLatestMessages(500);
  });
  historyOlderButton.addEventListener("click", loadOlderMessages);
  toggle.addEventListener("click", () => setOpen(panel.hidden, true));
  search.addEventListener("input", handleSearchInput);
  search.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      if (whisperCommand && selectedPhrase) form.requestSubmit();
      else phraseList.querySelector(".chat-phrase")?.click();
    }
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const text = selectedPhrase;
    if (!text) return;

    let route = { scope: activeScope };
    if (whisperCommand) {
      route = whisperCommand;
    } else if (whisperDetails.open) {
      if (!whisperPlayer.value) {
        whisperStatus.textContent = "Choose an online player first.";
        return;
      }
      const recipient = activePlayers.find((player) => player.id === whisperPlayer.value);
      if (!recipient) {
        whisperStatus.textContent = "That player is no longer online. Choose another player.";
        renderWhisperPlayers();
        return;
      }
      route = {
        scope: whisperScope.value,
        recipientId: recipient.id,
        recipientName: recipient.name,
      };
    }
    setScope(route.scope, false);
    sendButton.disabled = true;
    input.value = "";
    selectedPhrase = "";
    whisperCommand = null;
    phraseHelp.textContent = "Choose a phrase to send.";
    renderSafePhrases();
    await sendMessage(text, "chat", route);
    if (!historyLoaded) pollMessages();
    search.focus();
  });
  window.addEventListener("keydown", (event) => {
    if (event.key.toLowerCase() !== "t" || event.ctrlKey || event.altKey || event.metaKey) return;
    const target = event.target;
    if (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
    event.preventDefault();
    setOpen(panel.hidden, true);
  });

  window.MyScript2Chat = {
    send: sendMessage,
    reportDeath(message) {
      return sendMessage(message, "death");
    },
    updatePlayers(players) {
      const nextPlayers = Array.isArray(players) ? players : [];
      const previousSignature = activePlayers.map((player) => `${player.id}:${player.name}:${player.game}:${player.server ?? "main"}`).join("|");
      const nextSignature = nextPlayers.map((player) => `${player.id}:${player.name}:${player.game}:${player.server ?? "main"}`).join("|");
      activePlayers = nextPlayers;
      if (previousSignature !== nextSignature) renderWhisperPlayers(nextPlayers);
    },
    open() {
      setOpen(true, true);
    }
  };

  renderWhisperPlayers();
  renderSafePhrases();
  enhanceAllInteractiveElements(widget);
  enhanceAllInteractiveElements(root);
  applyThemeState();
  pollMessages();
  window.setInterval(pollMessages, 1500);
})();
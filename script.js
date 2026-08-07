(function(){
  "use strict";

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------------- Math helpers ---------------- */
  function clamp(v, min, max){ return Math.min(max, Math.max(min, v)); }
  function lerp(a, b, t){ return a + (b - a) * t; }
  function mapRange(v, inMin, inMax, outMin, outMax){
    const t = clamp((v - inMin) / (inMax - inMin), 0, 1);
    return lerp(outMin, outMax, t);
  }
  function smoothstep(edge0, edge1, x){
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }
  function getSectionProgress(startY, endY, scrollY){
    if (endY <= startY) return 0;
    return clamp((scrollY - startY) / (endY - startY), 0, 1);
  }

  /* ---------------- State ---------------- */
  let scrollY = window.scrollY || window.pageYOffset;
  let viewportH = window.innerHeight;
  let ticking = false;

  /* ---------------- Elements ---------------- */
  const navbar = document.getElementById("navbar");
  const progressBar = document.getElementById("progressBar");
  const hero = document.getElementById("hero");
  const statement = document.getElementById("statement");
  const cinematic = document.getElementById("cinematic");
  const cinematicSticky = cinematic ? cinematic.querySelector(".cinematic-sticky") : null;
  const cinematicFrame = cinematic ? cinematic.querySelector(".cinematic-frame") : null;
  const cinematicImage = cinematic ? cinematic.querySelector(".cinematic-image") : null;
  const cinematicOverlay = cinematic ? cinematic.querySelector(".cinematic-overlay") : null;
  const maskEls = Array.from(document.querySelectorAll("[data-mask]"));
  const layerStack = document.getElementById("layerStack");
  const marqueeTrack = document.getElementById("marqueeTrack");
  const coreSection = document.getElementById("systems");
  const coreTitle = document.getElementById("coreTitle");
  const coreVisual = document.getElementById("coreVisual");
  const horizontalSection = document.getElementById("horizontalSection");
  const horizontalTrack = document.getElementById("horizontalTrack");
  const pressureSection = document.getElementById("pressureSection");
  const numbersBig = document.getElementById("numbersBig");
  const fullscreenReveal = document.getElementById("fullscreenReveal");
  const revealTexts = fullscreenReveal ? Array.from(fullscreenReveal.querySelectorAll(".reveal-text")) : [];
  const finalInner = document.getElementById("finalInner");
  const statementLines = Array.from(document.querySelectorAll(".stline"));
  const cursorFollower = document.getElementById("cursorFollower");
  const cursorLabel = document.getElementById("cursorLabel");

  /* ---------------- Cached bounds (computed on load/resize) ---------------- */
  let bounds = {};

  function computeBounds(){
    viewportH = window.innerHeight;
    const abs = (el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top + scrollY, bottom: r.bottom + scrollY, height: r.height };
    };

    bounds.hero = hero ? abs(hero) : null;
    bounds.cinematic = cinematic ? abs(cinematic) : null;
    bounds.layerStack = layerStack ? abs(layerStack) : null;
    bounds.marquee = marqueeTrack ? abs(marqueeTrack.closest(".marquee-section")) : null;
    bounds.core = coreSection ? abs(coreSection) : null;
    bounds.horizontal = horizontalSection ? abs(horizontalSection) : null;
    bounds.pressure = pressureSection ? abs(pressureSection) : null;
    bounds.numbers = numbersBig ? abs(numbersBig.closest(".numbers-section")) : null;
    bounds.reveal = fullscreenReveal ? abs(fullscreenReveal) : null;
    bounds.final = finalInner ? abs(finalInner.closest(".final-section")) : null;

    if (maskEls.length){
      bounds.masks = maskEls.map(abs);
    }
  }

  /* ---------------- IntersectionObserver for simple reveals ---------------- */
  const revealTargets = Array.from(document.querySelectorAll(".reveal-line"));
  if ("IntersectionObserver" in window && !reducedMotion){
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry, i) => {
        if (entry.isIntersecting){
          const el = entry.target;
          const delay = Array.from(el.parentElement ? el.parentElement.children : []).indexOf(el);
          setTimeout(() => el.classList.add("is-visible"), Math.max(0, delay) * 90);
          io.unobserve(el);
        }
      });
    }, { threshold: 0.2 });
    revealTargets.forEach(el => io.observe(el));
  } else {
    revealTargets.forEach(el => el.classList.add("is-visible"));
  }

  /* ---------------- Hero load animation ---------------- */
  window.addEventListener("load", () => {
    requestAnimationFrame(() => {
      if (hero) hero.classList.add("loaded");
    });
    computeBounds();
  });

  /* ---------------- Scroll / resize listeners ---------------- */
  window.addEventListener("scroll", () => {
    scrollY = window.scrollY || window.pageYOffset;
    requestTick();
  }, { passive: true });

  window.addEventListener("resize", () => {
    computeBounds();
  });

  function requestTick(){
    if (!ticking){
      requestAnimationFrame(update);
      ticking = true;
    }
  }

  /* ---------------- Main update loop ---------------- */
  function update(){
    ticking = false;
    const docH = document.documentElement.scrollHeight - viewportH;
    const totalProgress = docH > 0 ? clamp(scrollY / docH, 0, 1) : 0;
    if (progressBar) progressBar.style.transform = `scaleX(${totalProgress})`;

    /* Navbar state */
    if (navbar){
      navbar.classList.toggle("scrolled", scrollY > 40);
      let onLight = false;
      if (bounds.hero && scrollY > bounds.hero.bottom - viewportH * 0.6) {
        // check statement / light-section presence roughly using document flow
      }
      const lightSections = document.querySelectorAll(".statement, .light-section");
      lightSections.forEach(sec => {
        const r = sec.getBoundingClientRect();
        if (r.top < 90 && r.bottom > 0) onLight = true;
      });
      navbar.classList.toggle("on-light", onLight);
    }

    /* Statement lines parallax-ish stagger via scroll (in addition to IO reveal) */
    if (statement && statementLines.length && !reducedMotion){
      const r = statement.getBoundingClientRect();
      const p = smoothstep(viewportH * 0.85, viewportH * 0.2, r.top);
      statementLines.forEach((line, i) => {
        const speed = parseFloat(line.dataset.speed) || 1;
        const extra = (1 - p) * 20 * speed;
        if (line.classList.contains("is-visible")){
          line.style.transform = `translateY(${extra}px)`;
        }
      });
    }

    /* 03 Cinematic scene */
    if (cinematic && bounds.cinematic && !reducedMotion){
      const start = bounds.cinematic.top;
      const end = bounds.cinematic.top + bounds.cinematic.height - viewportH;
      const p = getSectionProgress(start, end, scrollY);

      const scale = mapRange(p, 0, 0.6, 1, 2.6) * (p > 0.6 ? mapRange(p, 0.6, 1, 1, 1.15) : 1);
      const overlay = mapRange(p, 0, 0.35, 1, 0);
      const parallax = mapRange(p, 0, 1, -6, 6);

      cinematicSticky.style.setProperty("--cin-scale", scale.toFixed(4));
      cinematicSticky.style.setProperty("--cin-overlay", overlay.toFixed(3));
      cinematicSticky.style.setProperty("--cin-parallax", parallax.toFixed(2) + "%");

      const t1y = mapRange(p, 0, 1, 0, -60) + "px";
      const t2y = mapRange(p, 0, 1, 0, 10) + "px";
      const t3y = mapRange(p, 0, 1, 0, 60) + "px";
      cinematicSticky.style.setProperty("--cin-t1y", t1y);
      cinematicSticky.style.setProperty("--cin-t2y", t2y);
      cinematicSticky.style.setProperty("--cin-t3y", t3y);
    }

    /* 04 Image masks (clip-path reveal) */
    if (maskEls.length && bounds.masks && !reducedMotion){
      maskEls.forEach((el, i) => {
        const b = bounds.masks[i];
        const start = b.top - viewportH * 0.8;
        const end = b.top - viewportH * 0.25;
        const p = smoothstep(0, 1, getSectionProgress(start, end, scrollY));
        const inset = mapRange(p, 0, 1, 30, 0);
        el.style.clipPath = `inset(${inset}% ${inset * 0.6}% ${inset}% ${inset * 0.6}%)`;
        const inner = el.querySelector(".img-inner");
        if (inner){
          const ty = mapRange(p, 0, 1, 6, -6);
          inner.style.transform = `scale(1.15) translateY(${ty}%)`;
        }
      });
    } else if (maskEls.length){
      maskEls.forEach(el => { el.style.clipPath = "inset(0% 0% 0% 0%)"; });
    }

    /* 05 Layer stack parallax */
    if (layerStack && bounds.layerStack && !reducedMotion){
      const items = layerStack.querySelectorAll(".layer-item");
      const itemH = viewportH;
      items.forEach((item, i) => {
        const img = item.querySelector(".layer-image");
        const localStart = bounds.layerStack.top + i * itemH;
        const p = getSectionProgress(localStart - itemH, localStart + itemH, scrollY);
        const ty = mapRange(p, 0, 1, -6, 6);
        if (img) img.style.transform = `scale(1.05) translateY(${ty}%)`;
      });
    }

    /* 06 Marquee driven by scroll */
    if (marqueeTrack && bounds.marquee){
      const p = mapRange(scrollY, bounds.marquee.top - viewportH, bounds.marquee.top + bounds.marquee.height, 0, 1);
      const shift = -10 + p * -25;
      marqueeTrack.style.transform = `translateX(${shift}%)`;
    }

    /* 07 Core section */
    if (coreSection && bounds.core && !reducedMotion){
      const start = bounds.core.top - viewportH;
      const end = bounds.core.top + viewportH * 0.4;
      const p = getSectionProgress(start, end, scrollY);
      const scale = mapRange(p, 0, 1, 0.85, 1);
      coreVisual.style.setProperty("--core-scale", scale.toFixed(3));
      const shift = mapRange(p, 0, 1, 0, 14);
      coreTitle.style.setProperty("--core-shift", shift + "px");
    }

    /* 08 Horizontal scroll */
    if (horizontalSection && horizontalTrack && bounds.horizontal && !reducedMotion && window.innerWidth > 900){
      const start = bounds.horizontal.top;
      const end = bounds.horizontal.top + bounds.horizontal.height - viewportH;
      const p = getSectionProgress(start, end, scrollY);
      const maxScroll = horizontalTrack.scrollWidth - window.innerWidth;
      const x = -1 * maxScroll * p;
      horizontalTrack.style.transform = `translate3d(${x}px,0,0)`;
    }

    /* 09 Pressure section */
    if (pressureSection && bounds.pressure && !reducedMotion){
      const sticky = pressureSection.querySelector(".pressure-sticky");
      const start = bounds.pressure.top;
      const end = bounds.pressure.top + bounds.pressure.height - viewportH;
      const p = getSectionProgress(start, end, scrollY);
      const scale = mapRange(p, 0, 0.5, 1.12, 1);
      const overlay = mapRange(p, 0, 0.5, 0.6, 0.15);
      const ty = mapRange(p, 0, 0.4, 100, 0) - mapRange(p, 0.4, 1, 0, 40);
      sticky.style.setProperty("--press-scale", scale.toFixed(3));
      sticky.style.setProperty("--press-overlay", overlay.toFixed(3));
      sticky.style.setProperty("--press-ty", ty.toFixed(1) + "px");
    }

    /* 11 Numbers scale */
    if (numbersBig && bounds.numbers && !reducedMotion){
      const start = bounds.numbers.top - viewportH * 0.9;
      const end = bounds.numbers.top - viewportH * 0.2;
      const p = smoothstep(0, 1, getSectionProgress(start, end, scrollY));
      numbersBig.style.setProperty("--num-scale", mapRange(p, 0, 1, 0.85, 1).toFixed(3));
    }

    /* 12 Fullscreen reveal */
    if (fullscreenReveal && bounds.reveal && !reducedMotion){
      const sticky = fullscreenReveal.querySelector(".reveal-sticky");
      const image = fullscreenReveal.querySelector(".reveal-image");
      const start = bounds.reveal.top;
      const end = bounds.reveal.top + bounds.reveal.height - viewportH;
      const p = getSectionProgress(start, end, scrollY);
      const inset = mapRange(p, 0, 1, 15, 0);
      const insetH = mapRange(p, 0, 1, 25, 0);
      image.style.clipPath = `inset(${inset}% ${insetH}% ${inset}% ${insetH}%)`;

      revealTexts.forEach((t) => {
        const at = parseFloat(t.dataset.at) || 0;
        const local = smoothstep(at, at + 0.12, p) - smoothstep(at + 0.22, at + 0.3, p);
        t.style.opacity = clamp(local, 0, 1).toFixed(3);
      });
    }

    /* 14 Final scale */
    if (finalInner && bounds.final && !reducedMotion){
      const start = bounds.final.top - viewportH * 0.8;
      const end = bounds.final.top - viewportH * 0.1;
      const p = smoothstep(0, 1, getSectionProgress(start, end, scrollY));
      finalInner.style.setProperty("--final-scale", mapRange(p, 0, 1, 0.92, 1).toFixed(3));
    }
  }

  /* ---------------- Cursor follower (desktop only) ---------------- */
  const isDesktop = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  if (isDesktop && cursorFollower){
    let mx = 0, my = 0, cx = 0, cy = 0;
    window.addEventListener("mousemove", (e) => {
      mx = e.clientX; my = e.clientY;
    });
    const hoverables = document.querySelectorAll(".cinematic-frame, .core-visual-wrap, .h-visual, .layer-image, .img-mask");
    hoverables.forEach(el => {
      el.addEventListener("mouseenter", () => {
        cursorFollower.classList.add("active");
        cursorLabel.textContent = "VIEW";
      });
      el.addEventListener("mouseleave", () => {
        cursorFollower.classList.remove("active");
      });
    });

    function cursorLoop(){
      cx = lerp(cx, mx, 0.18);
      cy = lerp(cy, my, 0.18);
      cursorFollower.style.transform = `translate(${cx}px, ${cy}px) translate(-50%,-50%)`;
      requestAnimationFrame(cursorLoop);
    }
    requestAnimationFrame(cursorLoop);
  }

  /* ---------------- Magnetic buttons ---------------- */
  if (isDesktop){
    document.querySelectorAll(".magnetic").forEach(btn => {
      btn.addEventListener("mousemove", (e) => {
        const r = btn.getBoundingClientRect();
        const relX = e.clientX - r.left - r.width / 2;
        const relY = e.clientY - r.top - r.height / 2;
        btn.style.transform = `translate(${relX * 0.25}px, ${relY * 0.25}px)`;
      });
      btn.addEventListener("mouseleave", () => {
        btn.style.transform = "translate(0,0)";
      });
    });
  }

  /* ---------------- Hover on project visuals (image scale + caption shift) ---------------- */
  document.querySelectorAll(".layer-item, .h-panel").forEach(el => {
    const img = el.querySelector(".layer-image, .h-visual");
    if (!img) return;
    el.addEventListener("mouseenter", () => {
      img.style.transition = "transform .5s var(--ease)";
      img.style.transform = (img.style.transform || "").replace(/scale\([^)]*\)/, "") + " scale(1.04)";
    });
    el.addEventListener("mouseleave", () => {
      img.style.transform = (img.style.transform || "").replace(/scale\([^)]*\)/, "");
    });
  });

  /* ---------------- Init ---------------- */
  computeBounds();
  update();
})();

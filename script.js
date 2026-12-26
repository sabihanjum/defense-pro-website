const menuToggle = document.querySelector(".menu-toggle");
const primaryNav = document.querySelector(".primary-nav");
const contactForm = document.querySelector(".contact-form");
const formNote = document.querySelector(".form-note");
const featuredVideo = document.querySelector(".prefooter-film video");
const featuredVideoToggle = document.querySelector("#film-video-toggle");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const loadVideo = (video) => {
  const source = video.querySelector("source[data-src]");
  if (!source) return;
  source.src = source.dataset.src;
  source.removeAttribute("data-src");
  video.removeAttribute("data-lazy");
  video.load();
};

if (reducedMotion) {
  document.querySelectorAll("video[autoplay]").forEach((video) => video.removeAttribute("autoplay"));
} else {
  const lazyVideos = document.querySelectorAll("video[data-lazy]");
  if ("IntersectionObserver" in window) {
    const videoObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          loadVideo(entry.target);
          observer.unobserve(entry.target);
        }
      });
    }, { rootMargin: "200px" });
    lazyVideos.forEach((video) => videoObserver.observe(video));
  } else {
    lazyVideos.forEach(loadVideo);
  }
}

if (featuredVideo && featuredVideoToggle) {
  if (reducedMotion) {
    featuredVideoToggle.setAttribute("aria-label", "Play featured video");
    featuredVideoToggle.setAttribute("aria-pressed", "true");
    featuredVideoToggle.querySelector("span").textContent = "▶";
  }

  featuredVideoToggle.addEventListener("click", () => {
    if (featuredVideo.querySelector("source[data-src]")) {
      loadVideo(featuredVideo);
    }
    if (featuredVideo.paused) {
      featuredVideo.play().catch(() => {});
      featuredVideoToggle.setAttribute("aria-label", "Pause featured video");
      featuredVideoToggle.setAttribute("aria-pressed", "false");
      featuredVideoToggle.querySelector("span").textContent = "Ⅱ";
    } else {
      featuredVideo.pause();
      featuredVideoToggle.setAttribute("aria-label", "Play featured video");
      featuredVideoToggle.setAttribute("aria-pressed", "true");
      featuredVideoToggle.querySelector("span").textContent = "▶";
    }
  });
}

if (menuToggle && primaryNav) {
  const closeNav = () => {
    menuToggle.setAttribute("aria-expanded", "false");
    primaryNav.classList.remove("is-open");
  };

  menuToggle.addEventListener("click", () => {
    const isExpanded = menuToggle.getAttribute("aria-expanded") === "true";
    menuToggle.setAttribute("aria-expanded", String(!isExpanded));
    primaryNav.classList.toggle("is-open", !isExpanded);
  });

  primaryNav.addEventListener("click", (event) => {
    if (event.target.closest("a")) {
      closeNav();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeNav();
  });

  document.addEventListener("click", (event) => {
    if (!event.target.closest(".site-header")) closeNav();
  });
}

const prefillEnquiry = (interest, service) => {
  const interestEl = document.querySelector("#interest");
  const serviceEl = document.querySelector("#service-detail");
  if (interest && interestEl) {
    const match = Array.from(interestEl.options).find(
      (opt) => opt.value.toLowerCase() === interest.toLowerCase() || opt.textContent.toLowerCase() === interest.toLowerCase()
    );
    if (match) interestEl.value = match.value;
  }
  if (service && serviceEl) {
    serviceEl.value = service;
  }
};

// Pre-fill enquiry form from URL params (?interest=...&service=...)
if (contactForm) {
  const urlParams = new URLSearchParams(window.location.search);
  const urlInterest = urlParams.get("interest");
  const urlService = urlParams.get("service");
  if (urlInterest || urlService) {
    prefillEnquiry(urlInterest, urlService);
  }
}

// Pre-fill enquiry form when clicking any data-interest / data-service button
document.addEventListener("click", (event) => {
  const trigger = event.target.closest("[data-interest], [data-service]");
  if (!trigger || !contactForm) return;
  prefillEnquiry(trigger.dataset.interest, trigger.dataset.service);
  const nameInput = document.querySelector("#name");
  if (nameInput) {
    window.setTimeout(() => nameInput.focus({ preventScroll: true }), 450);
  }
});

if (contactForm && formNote) {
  const submitBtn = contactForm.querySelector(".form-submit");
  const defaultBtnHTML = submitBtn ? submitBtn.innerHTML : "";

  const setFormStatus = (text, kind = "") => {
    formNote.textContent = text;
    formNote.classList.remove("is-success", "is-error", "is-pending");
    if (kind) formNote.classList.add(kind);
  };

  contactForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!contactForm.reportValidity()) return;

    const payload = {
      name: (contactForm.querySelector("#name")?.value || "").trim(),
      phone: (contactForm.querySelector("#phone")?.value || "").trim(),
      email: (contactForm.querySelector("#email")?.value || "").trim(),
      interest: (contactForm.querySelector("#interest")?.value || "").trim(),
      serviceDetail: (contactForm.querySelector("#service-detail")?.value || "").trim(),
      message: (contactForm.querySelector("#message")?.value || "").trim(),
      website: (contactForm.querySelector("#website")?.value || "").trim(),
      sourcePage: `${window.location.pathname}${window.location.search}`
    };

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Sending request...";
    }
    setFormStatus("Saving your enquiry...", "is-pending");

    try {
      const response = await fetch("/api/enquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.ok) {
        setFormStatus(result.error || "Could not submit your enquiry. Please check your details or call us directly.", "is-error");
        return;
      }
      contactForm.reset();
      setFormStatus(result.message || `Thank you! Your reference number is ${result.reference}.`, "is-success");
    } catch {
      setFormStatus("Unable to reach the server right now. Please try again or call +91 81239 22936.", "is-error");
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = defaultBtnHTML;
      }
    }
  });
}

if (document.body.dataset.page === "solution") {
  const solutions = {
    automotive: {
      title: "Automotive",
      emphasis: "protection",
      eyebrow: "FOR THE ROAD AHEAD",
      category: "AUTOMOTIVE · FILM PROTECTION",
      lead: "Keep the look you love, with carefully chosen film protection for your vehicle.",
      heading: "Protection tailored to your vehicle.",
      description: "From paintwork to windows, the right solution depends on your vehicle, how you use it and the finish you want. We’ll talk through your priorities and recommend suitable options before work begins.",
      poster: "automotive-card.jpg?v=3",
      video: "Automotive-20261204T162033Z-1-001/Automotive/Video%20Project%2061.mp4",
      videoType: "video/mp4",
      gallery: [
        { src: "auto-ceramic-shield.jpg", alt: "Defense Pro Ceramic Shield coating application on a dark grey SUV", layout: "wide" },
        {
          src: "auto-ppf-fender.jpg?v=2",
          alt: "Defense Pro Paint Protection Film installation on a black car fender",
          layout: "split",
          imageSide: "left",
          theme: "charcoal",
          eyebrow: "PAINT PROTECTION FILM",
          title: "Paint Protection Film",
          description: "Invisible clear film saves your car paint from scratches, sunlight, dust and road debris and heals itself to keep your car looking brand new.",
          points: [
            "Self-healing clear top coat",
            "Scratch, stain & debris defense",
            "Detail-led edge-aligned installation"
          ],
          ctaLabel: "Find the right fit",
          ctaHref: "index.html#contact"
        },
        {
          src: "auto-leather-protection.jpg",
          alt: "Defense Pro Leather protection application on a perforated car seat",
          layout: "split",
          imageSide: "right",
          theme: "charcoal",
          wideImage: true,
          coverImage: true,
          eyebrow: "LEATHER PROTECTION",
          title: "Advanced protection for Car Seat Leather.",
          description: "It creates an invisible shield that repels water, oil & stains, prevents cracking & colour fading & keeps your leather soft, smooth & luxurious for years.",
          tagline: "Luxury deserves protection.",
          ctaLabel: "Enquire now",
          ctaHref: "index.html#contact"
        },
        {
          src: "auto-window-protection.jpg",
          alt: "Defense Pro Inorganic Constant Color Classic Nano Ceramic Window Film — VK Series",
          layout: "split",
          imageSide: "right",
          theme: "black",
          wideImage: true,
          eyebrow: "CAR WINDOW FILM",
          title: "Premium Car Window Protection.",
          description: "Luxury comfort on every drive. Keeps heat & UV out. Keeps coolness & clarity in.",
          tagline: "Beat the Heat · Block the UV · Drive in comfort.",
          ctaLabel: "Enquire now",
          ctaHref: "index.html#contact"
        }
      ],
      offerings: [
        ["Paint protection film", "Invisible, self-healing clear film protecting painted panels from scratches, rock chips, sunlight, dust and road debris."],
        ["Ceramic shield coating", "Hydrophobic nano-ceramic coating that deepens colour, boosts gloss and makes routine cleaning effortless."],
        ["Coverage & finish consultation", "Plan full-body or high-impact coverage, gloss or satin finishes and window comfort options around how you drive."]
      ]
    },
    home: {
      title: "Home &",
      emphasis: "lifestyle",
      eyebrow: "COMFORT IN YOUR SPACE",
      category: "HOME & LIFESTYLE · WINDOW FILM",
      lead: "Thoughtful film options for brighter, more comfortable homes and everyday spaces.",
      heading: "Make your space feel more like yours.",
      description: "Window film can support privacy, reduce glare and help manage sunlight. We’ll learn about your rooms and priorities, then help you explore suitable film choices for your space.",
      poster: "home-lifestyle-card.jpg",
      video: "Home%20Lifestyle-20261204T162030Z-1-001/Home%20Lifestyle/Defense%20LifeStyle.mov",
      videoType: "",
      gallery: [
        { src: "home-marble-ppf.jpg", alt: "Defense Pro Paint Protection surface film installation on a marble table", layout: "tall" },
        { src: "home-nano-coating.jpg", alt: "Defense Pro nano coating water resistance on sofa fabric", layout: "tall" },
        {
          src: "Home%20Lifestyle-20261204T162030Z-1-001/Home%20Lifestyle/sofa-web.mp4",
          videoType: "video/mp4",
          poster: "Home%20Lifestyle-20261204T162030Z-1-001/Home%20Lifestyle/sofa1.png",
          mediaType: "video",
          portraitVideo: true,
          alt: "Defense Pro Leather protection application on a leather sofa",
          layout: "split",
          imageSide: "left",
          theme: "charcoal",
          eyebrow: "LEATHER PROTECTION · LIFESTYLE",
          title: "Advanced protection for Sofa, Bags & Shoes.",
          description: "An advanced protection engineered for genuine & premium leather for Sofa, Bags & Shoes. It penetrates deep into the leather fibres to create a breathable, invisible barrier that repels water, oil, sweat & stains, resists UV damage, prevents drying, cracking & colour fading & preserves the natural softness, texture & luxury finish.",
          tagline: "Ideal for Sofa, Bags, Shoes & designer leather goods.",
          ctaLabel: "Enquire now",
          ctaHref: "index.html#contact"
        }
      ],
      offerings: [
        ["Window film", "Explore film options for home and lifestyle spaces, selected around your windows and goals."],
        ["Privacy & daylight", "Find a balance between privacy, natural light and the look you want in each room."],
        ["A space-by-space plan", "Talk through the windows, rooms and surfaces you want to improve before choosing a solution."]
      ]
    },
    motorcycle: {
      title: "Motorcycle",
      emphasis: "protection",
      eyebrow: "MADE FOR THE RIDE",
      category: "MOTORCYCLE · FILM PROTECTION",
      lead: "Keep your motorcycle looking its best with protection planned around your ride.",
      heading: "Protection for every journey.",
      description: "Two wheels deserve detail-led care. We’ll look at your motorcycle, identify the areas you’d like to protect and discuss the film and coverage options that suit your riding routine.",
      poster: "motorcycle-card.jpg",
      video: "Motorcycle-20261204T162027Z-1-001/Motorcycle/IMG_6741%20%281%29.MOV",
      videoType: "",
      gallery: [
        {
          src: "motorcycle-ppf.jpg?v=2",
          alt: "Defense Pro Motorcycle Premium Paint Protection Film installation",
          layout: "split",
          imageSide: "left",
          theme: "charcoal",
          eyebrow: "MOTORCYCLE PPF",
          title: "Motorcycle Premium Paint Protection Film",
          description: "Ride fearless. Defense Pro paint protection film shields your bike from scratches, scuffs, road debris & keeps your bike new-looking.",
          points: [
            "Guards against scratches, scuffs & road debris",
            "Precision fit for fairings & high-impact panels",
            "Built for city traffic and long highway rides"
          ],
          tagline: "Ride worry-free → from busy city traffic to long highway rides.",
          ctaLabel: "Find the right fit",
          ctaHref: "index.html#contact"
        }
      ],
      offerings: [
        ["Motorcycle paint protection", "Discuss film options for painted panels and exposed areas that matter to you."],
        ["Coverage planning", "Choose a coverage approach based on your motorcycle’s shape, finish and how you ride."],
        ["Care & installation", "Get clear guidance on installation and caring for your motorcycle after the work is done."]
      ]
    }
  };

  const category = new URLSearchParams(window.location.search).get("category");
  const solution = Object.prototype.hasOwnProperty.call(solutions, category) ? solutions[category] : undefined;

  if (solution) {
    document.title = `Defense Pro | ${solution.title.replace(/&$/, "&")} ${solution.emphasis}`;
    document.querySelector("#detail-title span").textContent = solution.title;
    document.querySelector("#detail-title em").textContent = solution.emphasis;
    document.querySelector("#detail-eyebrow").textContent = solution.eyebrow;
    document.querySelector("#detail-category").textContent = solution.category;
    document.querySelector("#detail-lead").textContent = solution.lead;
    document.querySelector("#detail-heading").textContent = solution.heading;
    document.querySelector("#detail-description").textContent = solution.description;

    const heroVideo = document.querySelector(".detail-hero video");
    const videoSource = document.querySelector("#solution-video-source");
    heroVideo.poster = solution.poster;
    heroVideo.setAttribute("aria-label", `${solution.title} ${solution.emphasis} video`);
    videoSource.src = solution.video;
    if (solution.videoType) {
      videoSource.type = solution.videoType;
    } else {
      videoSource.removeAttribute("type");
    }
    heroVideo.load();
    if (!reducedMotion) {
      heroVideo.play().catch(() => {});
    }

    const categoryLabelMap = {
      automotive: "Automotive",
      home: "Home & lifestyle",
      motorcycle: "Motorcycle"
    };
    const interestValue = categoryLabelMap[category] || "";
    const makeContactUrl = (serviceTitle = "") => {
      const qs = new URLSearchParams();
      if (interestValue) qs.set("interest", interestValue);
      if (serviceTitle) qs.set("service", serviceTitle);
      return `index.html?${qs.toString()}#contact`;
    };
    document.querySelectorAll('.detail-hero-content a[href="index.html#contact"], .detail-overview a[href="index.html#contact"], .detail-cta a[href="index.html#contact"]').forEach((link) => {
      link.href = makeContactUrl(`${solution.title} ${solution.emphasis}`.trim());
    });

    const gallerySection = document.querySelector("#detail-gallery");
    const galleryGrid = document.querySelector("#detail-gallery-grid");
    if (solution.gallery && solution.gallery.length && gallerySection && galleryGrid) {
      gallerySection.hidden = false;
      document.querySelector("#offerings-step").textContent = "03";
      document.querySelector("#cta-step").textContent = "04";
      solution.gallery.forEach((item) => {
        if (item.layout === "split") {
          const article = document.createElement("article");
          const classes = ["detail-gallery-split", `detail-gallery-split-${item.theme || "charcoal"}`];
          if (item.imageSide === "right") classes.push("is-media-right");
          if (item.wideImage) classes.push("is-media-wide");
          if (item.coverImage) classes.push("is-media-cover");
          if (item.portraitVideo) classes.push("is-video-portrait");
          article.className = classes.join(" ");

          let media;
          if (item.mediaType === "video") {
            media = document.createElement("div");
            media.className = "detail-split-media";
            const video = document.createElement("video");
            video.muted = true;
            video.defaultMuted = true;
            video.setAttribute("muted", "");
            video.loop = true;
            video.playsInline = true;
            video.setAttribute("playsinline", "");
            video.autoplay = !reducedMotion;
            video.preload = "auto";
            if (item.poster) video.poster = item.poster;
            video.setAttribute("aria-label", item.alt);
            const source = document.createElement("source");
            source.src = item.src;
            if (item.videoType) source.type = item.videoType;
            video.append(source);
            media.append(video);
            video.load();
            if (!reducedMotion) {
              video.play().catch(() => {});
            }
          } else {
            media = document.createElement("a");
            media.href = item.ctaHref && item.ctaHref !== "index.html#contact" ? item.ctaHref : makeContactUrl(item.title || item.eyebrow || "");
            media.className = "detail-split-media";
            const img = document.createElement("img");
            img.src = item.src;
            img.alt = item.alt;
            img.loading = "lazy";
            media.append(img);
          }

          const copy = document.createElement("div");
          copy.className = "detail-split-copy";
          if (item.eyebrow) {
            const eyebrow = document.createElement("p");
            eyebrow.className = "eyebrow";
            eyebrow.append(document.createElement("span"), item.eyebrow);
            copy.append(eyebrow);
          }
          if (item.title) {
            const heading = document.createElement("h3");
            heading.textContent = item.title;
            copy.append(heading);
          }
          if (item.description) {
            const desc = document.createElement("p");
            desc.className = "detail-split-desc";
            desc.textContent = item.description;
            copy.append(desc);
          }
          if (item.tagline) {
            const tagline = document.createElement("p");
            tagline.className = "detail-split-tagline";
            tagline.textContent = item.tagline;
            copy.append(tagline);
          }
          if (item.points && item.points.length) {
            const list = document.createElement("ul");
            list.className = "detail-split-points";
            item.points.forEach((point) => {
              const li = document.createElement("li");
              li.textContent = point;
              list.append(li);
            });
            copy.append(list);
          }
          if (item.ctaLabel) {
            const cta = document.createElement("a");
            cta.href = item.ctaHref && item.ctaHref !== "index.html#contact" ? item.ctaHref : makeContactUrl(item.title || item.eyebrow || "");
            cta.className = "underlined-link detail-split-cta";
            const arrow = document.createElement("span");
            arrow.setAttribute("aria-hidden", "true");
            arrow.textContent = "↗";
            cta.append(`${item.ctaLabel} `, arrow);
            copy.append(cta);
          }

          if (item.imageSide === "right") {
            article.append(copy, media);
          } else {
            article.append(media, copy);
          }
          galleryGrid.append(article);
          return;
        }

        const link = document.createElement("a");
        link.href = makeContactUrl(item.alt || "");
        link.className = `detail-gallery-card detail-gallery-${item.layout}`;
        const img = document.createElement("img");
        img.src = item.src;
        img.alt = item.alt;
        img.loading = "lazy";
        link.append(img);
        galleryGrid.append(link);
      });
    }

    const offerings = document.querySelector("#detail-offerings");
    solution.offerings.forEach(([title, description], index) => {
      const card = document.createElement("article");
      card.className = "detail-offering";
      const number = document.createElement("span");
      number.className = "detail-offering-number";
      number.textContent = `0${index + 1}`;
      const heading = document.createElement("h3");
      heading.textContent = title;
      const copy = document.createElement("p");
      copy.textContent = description;
      card.append(number, heading, copy);
      offerings.append(card);
    });
  } else {
    document.querySelector(".detail-hero-content").innerHTML = '<a class="detail-back" href="index.html#solutions">← All solutions</a><p class="eyebrow"><span></span>DEFENSE PRO SOLUTIONS</p><h1>Choose a protection<br><em>solution.</em></h1><p class="hero-copy">Explore the solutions available for your vehicle, home or motorcycle.</p><div class="detail-quick-categories"><a class="button button-light" href="solution.html?category=automotive">Automotive <span aria-hidden="true">↗</span></a><a class="text-link" href="solution.html?category=home">Home &amp; lifestyle <span aria-hidden="true">↗</span></a><a class="text-link" href="solution.html?category=motorcycle">Motorcycle <span aria-hidden="true">↗</span></a></div>';
    document.querySelector(".detail-overview").hidden = true;
    document.querySelector("#detail-gallery").hidden = true;
    document.querySelector(".detail-offerings").hidden = true;
    document.querySelector(".detail-cta").hidden = true;
  }
}

document.querySelector("#year").textContent = new Date().getFullYear();

const workCarousel = document.querySelector(".work-carousel");
if (workCarousel) {
  const track = workCarousel.querySelector(".work-track");
  const viewport = workCarousel.querySelector(".work-viewport");
  const slides = Array.from(workCarousel.querySelectorAll(".work-slide"));
  const dots = Array.from(workCarousel.querySelectorAll(".work-dot"));
  const counter = workCarousel.querySelector(".work-counter");
  const prevBtn = workCarousel.querySelector("[data-work-prev]");
  const nextBtn = workCarousel.querySelector("[data-work-next]");
  const toggleBtn = workCarousel.querySelector("[data-work-toggle]");
  const total = slides.length;
  let index = 0;
  let timer = null;
  let isPaused = reducedMotion;
  let isHovered = false;
  let touchStartX = null;

  const syncPauseState = () => {
    workCarousel.classList.toggle("is-paused", isPaused || isHovered);
  };

  const renderSlide = (nextIndex) => {
    index = (nextIndex + total) % total;
    track.style.transform = `translate3d(-${index * 100}%, 0, 0)`;
    slides.forEach((slide, i) => {
      slide.classList.toggle("is-active", i === index);
    });
    dots.forEach((dot, i) => {
      const active = i === index;
      dot.classList.remove("is-active");
      dot.setAttribute("aria-selected", String(active));
      if (active) {
        void dot.offsetWidth;
        dot.classList.add("is-active");
      }
    });
    if (counter) {
      counter.textContent = `0${index + 1} / 0${total}`;
    }
  };

  const stopAuto = () => {
    if (timer) {
      window.clearInterval(timer);
      timer = null;
    }
  };

  const startAuto = () => {
    stopAuto();
    syncPauseState();
    if (isPaused || isHovered || total < 2) return;
    timer = window.setInterval(() => renderSlide(index + 1), 4200);
  };

  if (toggleBtn) {
    const updateToggleUI = () => {
      toggleBtn.setAttribute("aria-label", isPaused ? "Play autoplay" : "Pause autoplay");
      toggleBtn.setAttribute("aria-pressed", String(isPaused));
      toggleBtn.querySelector("span").textContent = isPaused ? "▶" : "Ⅱ";
    };
    updateToggleUI();
    toggleBtn.addEventListener("click", () => {
      isPaused = !isPaused;
      updateToggleUI();
      startAuto();
    });
  }

  prevBtn?.addEventListener("click", () => {
    renderSlide(index - 1);
    startAuto();
  });
  nextBtn?.addEventListener("click", () => {
    renderSlide(index + 1);
    startAuto();
  });
  dots.forEach((dot, i) => {
    dot.addEventListener("click", () => {
      renderSlide(i);
      startAuto();
    });
  });

  viewport.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft") {
      renderSlide(index - 1);
      startAuto();
    } else if (event.key === "ArrowRight") {
      renderSlide(index + 1);
      startAuto();
    }
  });

  viewport.addEventListener("pointerdown", (event) => {
    touchStartX = event.clientX;
  });
  viewport.addEventListener("pointerup", (event) => {
    if (touchStartX === null) return;
    const dx = event.clientX - touchStartX;
    touchStartX = null;
    if (Math.abs(dx) > 45) {
      renderSlide(dx < 0 ? index + 1 : index - 1);
      startAuto();
    }
  });

  workCarousel.addEventListener("mouseenter", () => {
    isHovered = true;
    stopAuto();
    syncPauseState();
  });
  workCarousel.addEventListener("mouseleave", () => {
    isHovered = false;
    startAuto();
  });
  workCarousel.addEventListener("focusin", () => {
    isHovered = true;
    stopAuto();
    syncPauseState();
  });
  workCarousel.addEventListener("focusout", () => {
    isHovered = false;
    startAuto();
  });

  renderSlide(0);
  startAuto();
}

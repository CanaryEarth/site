(function(){
  "use strict";
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)");

  /* iOS Safari applies :active (the buttons' pressed look) only when the page listens for touches. */
  document.addEventListener("touchstart", function(){}, { passive:true });

  /* ---------- year ---------- */
  var yearEl = document.getElementById("year");
  if(yearEl){ yearEl.textContent = new Date().getFullYear(); }

  /* ---------- header over the sunbeam ----------
     On the home page the header sits on the top of the hero's picture (its
     dust is assets/dust.js), with no frosted ground and light words, and
     scrolls away with it (.is-over). Once the hero has gone it slides back
     down with its ground (.is-back); heading back into the hero, it slides
     up and away first (.is-going), unless its place on the picture is
     still in view. .hero-end marks the hero's bottom less the header's
     height; while it is on screen, or still below it, the hero is not yet
     gone. */
  var header = document.querySelector(".header"), heroEnd = document.querySelector(".hero-end");
  /* The hero fills the screen below the announcement bar, which wraps to
     two lines on a phone: its real height goes into --announce-h, so the
     bottom of the picture, with the reflections, lands on the screen's. */
  var announce = document.querySelector(".announce");
  if(heroEnd && announce){
    var barHeight = function(){
      document.documentElement.style.setProperty("--announce-h", announce.offsetHeight + "px");
    };
    barHeight();
    if("ResizeObserver" in window){ new ResizeObserver(barHeight).observe(announce); }
    else { window.addEventListener("resize", barHeight); }
  }
  if(header && heroEnd && "IntersectionObserver" in window){
    header.classList.add("is-over");
    var settle = function(e){
      if(e.target !== header){ return; }
      if(header.classList.contains("is-going")){
        header.classList.remove("is-going");
        header.classList.add("is-over");
      }
      header.classList.remove("is-back");
    };
    header.addEventListener("animationend", settle);
    new IntersectionObserver(function(en){
      var e = en[0], over = e.isIntersecting || e.boundingClientRect.top > 0;
      if(!over){
        if(!header.classList.contains("is-over") && !header.classList.contains("is-going")){ return; }
        header.classList.remove("is-over", "is-going");
        if(!reduce.matches){ header.classList.add("is-back"); }
      } else if(!header.classList.contains("is-over") && !header.classList.contains("is-going")){
        header.classList.remove("is-back");
        var home = (announce ? announce.offsetHeight : 0) + header.offsetHeight;
        if(reduce.matches || window.scrollY < home){ header.classList.add("is-over"); }
        else { header.classList.add("is-going"); }
      }
    }).observe(heroEnd);
  }

  /* ---------- the six measurements on the device ----------
     (from the redesign) The frame stands still; the pages move behind its
     window, and the two either side stay in view. Every change writes each
     card's final place, so hammering the buttons cannot strand one half
     way. It turns by itself every 7 seconds while on screen (longer on a
     page whose units line drifts, below), and stops for a pointer, focus,
     the pause button or reduced motion. A sideways swipe on the screens, or
     by touch on the words under them, turns it (user, 3 December: "the way
     it works for 'What's inside.'"). */
  document.querySelectorAll("[data-flow]").forEach(function(root){
    var cards = [].slice.call(root.querySelectorAll("[data-slide]"));
    var caps  = [].slice.call(root.querySelectorAll("[data-cap]"));
    var dots  = [].slice.call(root.querySelectorAll("[data-dot]"));
    var prev = root.querySelector("[data-prev]"), next = root.querySelector("[data-next]");
    var play = root.querySelector("[data-play]"), playLabel = root.querySelector("[data-play-label]");
    var iPause = root.querySelector("[data-icon-pause]"), iPlay = root.querySelector("[data-icon-play]");
    var status = root.querySelector("[data-status]"), count = root.querySelector("[data-count]");
    var n = cards.length;
    if(n < 5){ return; }
    var active = 0, timer = null, userPaused = false, onScreen = false, REACH = 2, DELAY = 7000;

    function offset(i){ var d = ((i - active) % n + n) % n; return d > n / 2 ? d - n : d; }
    function park(card, pos){
      card.classList.add("is-parked");
      card.setAttribute("data-pos", String(pos));
      void card.offsetHeight;                 // flush, so the next change animates
      card.classList.remove("is-parked");
    }
    function place(dir, first){
      cards.forEach(function(card, i){
        var o = offset(i), was = parseInt(card.getAttribute("data-pos"), 10);
        var hiddenNow = Math.abs(o) > REACH, wasHidden = isNaN(was) || Math.abs(was) > REACH;
        var to;
        if(hiddenNow){
          // leave on the side it was on; if it was already away, wait where it will come in
          to = wasHidden ? (dir >= 0 ? REACH + 1 : -REACH - 1) : (was < 0 || (was === 0 && dir > 0) ? -REACH - 1 : REACH + 1);
          if(wasHidden || first){ park(card, to); } else { card.setAttribute("data-pos", String(to)); }
        } else {
          if(first){ park(card, o); }
          else {
            if(wasHidden){ park(card, o < 0 ? -REACH - 1 : REACH + 1); }
            card.setAttribute("data-pos", String(o));
          }
        }
        card.setAttribute("aria-hidden", o === 0 ? "false" : "true");
      });
      caps.forEach(function(c, k){ if(k === active){ c.setAttribute("data-active", ""); } else { c.removeAttribute("data-active"); } });
      dots.forEach(function(d, k){ d.setAttribute("aria-current", k === active ? "true" : "false"); });
      if(count){ count.textContent = (active + 1) + " / " + n; }
      drift();
    }

    /* The units line under the screen (user, 3 December: "It should scroll slowly on its own"): when it is longer
       than its box (on a phone only the particle sizes are) it drifts slowly to its end and back, resting at each
       end ("Let it drift back. I like that effect."), and the carousel waits on that page until the end has been
       shown once. It jumps back to its start only once the reader has moved on: "More than a monitor" up the screen,
       or the page back at the top ("The scroll resets too easily"). Turning pages, the pause button and a phone's
       address bar leave it where it is; off screen it holds. Under reduced motion it does not move and wraps
       instead (site.css). */
    var SPEED = 28, REST = 1500, drifts = [];
    function overBy(c){
      var u = c && c.querySelector(".cap-units"), dl = u && u.querySelector("dl");
      return dl ? Math.max(0, Math.round(dl.getBoundingClientRect().width - u.clientWidth)) : 0;
    }
    function dwell(i){
      var a = drifts[i], o = reduce.matches ? 0 : overBy(caps[i]);
      if(o <= 1){ return DELAY; }
      var shown = 2 * REST + o / SPEED * 1000, t = a ? (a.currentTime || 0) : 0;   // until the end has rested once
      return t >= shown ? DELAY : Math.max(DELAY, shown - t);
    }
    function sync(){
      // only the line on the page in view moves; the others hold wherever they are
      drifts.forEach(function(a, k){
        if(!a){ return; }
        if(k === active && onScreen){ a.play(); } else { a.pause(); }
      });
    }
    function drift(){
      var c = caps[active], dl = c && c.querySelector(".cap-units dl"), o = overBy(c);
      if(!drifts[active] && dl && dl.animate && o > 1 && !reduce.matches){
        var m = o / SPEED * 1000, T = 2 * (REST + m), x = "translateX(" + (-o) + "px)";
        drifts[active] = dl.animate([
          { transform: "translateX(0)", offset: 0 },
          { transform: "translateX(0)", offset: REST / T, easing: "ease-in-out" },
          { transform: x, offset: (REST + m) / T },
          { transform: x, offset: (2 * REST + m) / T, easing: "ease-in-out" },
          { transform: "translateX(0)", offset: 1 }
        ], { duration: T, iterations: Infinity });
        drifts[active].over = o;
      }
      sync();
    }
    function reset(){ drifts.forEach(function(a){ if(a){ a.cancel(); } }); drifts = []; drift(); }
    function refit(){
      // a line whose length changed (the web font arriving, the phone turned) starts again; the rest stay put
      drifts.forEach(function(a, k){ if(a && a.over !== overBy(caps[k])){ a.cancel(); drifts[k] = null; } });
      drift();
    }
    function show(i, dir, announceIt){
      i = ((i % n) + n) % n;
      if(i === active){ return; }
      active = i;
      place(dir, false);
      if(announceIt && status){
        var tag = caps[active] && caps[active].querySelector(".sensor-tag");
        status.textContent = (active + 1) + " of " + n + ": " + (tag ? tag.textContent : "");
      }
    }
    function stop(){ window.clearTimeout(timer); timer = null; }
    function start(){
      stop();
      if(userPaused || reduce.matches || !onScreen){ return; }
      timer = window.setTimeout(function(){ show(active + 1, 1, false); start(); }, dwell(active));
    }
    function setPaused(p){
      userPaused = p;
      play.setAttribute("aria-pressed", String(p));
      playLabel.textContent = p ? "Play the carousel" : "Pause the carousel";
      iPause.style.display = p ? "none" : ""; iPlay.style.display = p ? "" : "none";
      start();
    }

    // the captions take their places without fading over each other on load
    root.classList.add("is-live", "is-settling");
    place(1, true);
    window.requestAnimationFrame(function(){ window.requestAnimationFrame(function(){ root.classList.remove("is-settling"); }); });

    prev.addEventListener("click", function(){ show(active - 1, -1, true); start(); });
    next.addEventListener("click", function(){ show(active + 1, 1, true); start(); });
    dots.forEach(function(d, k){ d.addEventListener("click", function(){ show(k, offset(k) < 0 ? -1 : 1, true); start(); }); });
    cards.forEach(function(card, k){
      card.addEventListener("click", function(){ var o = offset(k); if(o){ show(k, o < 0 ? -1 : 1, true); start(); } });
    });
    play.addEventListener("click", function(){ setPaused(!userPaused); });

    root.addEventListener("mouseenter", stop);
    root.addEventListener("mouseleave", start);
    root.addEventListener("focusin", stop);
    root.addEventListener("focusout", function(e){ if(!root.contains(e.relatedTarget)){ start(); } });
    root.addEventListener("keydown", function(e){
      if(e.key === "ArrowLeft"){ e.preventDefault(); show(active - 1, -1, true); }
      else if(e.key === "ArrowRight"){ e.preventDefault(); show(active + 1, 1, true); }
    });

    // a sideways swipe turns the page: on the screens by any pointer, on the words under them by touch only, so a
    // mouse can still select the text
    function swipe(el, touchOnly){
      var x0 = null;
      if(!el){ return; }
      el.addEventListener("pointerdown", function(e){ x0 = touchOnly && e.pointerType === "mouse" ? null : e.clientX; });
      el.addEventListener("pointerup", function(e){
        if(x0 === null){ return; }
        var dx = e.clientX - x0; x0 = null;
        if(Math.abs(dx) > 40){ show(active + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1, true); start(); }
      });
      el.addEventListener("pointercancel", function(){ x0 = null; });
    }
    var stage = root.querySelector(".flow-stage");
    swipe(stage, false);
    swipe(root.querySelector(".flow-caps"), true);

    if("IntersectionObserver" in window){
      new IntersectionObserver(function(en){ onScreen = en[0].isIntersecting; start(); sync(); }, { threshold: 0.5 }).observe(stage);
    } else { onScreen = true; start(); sync(); }
    if(reduce.addEventListener){ reduce.addEventListener("change", function(){ reset(); start(); }); }
    // the line's length changes with the web font and the width of the screen, not its height
    if(document.fonts && document.fonts.ready){ document.fonts.ready.then(refit); }
    var resized = null, lastW = window.innerWidth;
    window.addEventListener("resize", function(){
      window.clearTimeout(resized);
      resized = window.setTimeout(function(){ if(window.innerWidth !== lastW){ lastW = window.innerWidth; refit(); } }, 250);
    });
    // back to the start once the reader has moved on: "More than a monitor" up in the top half of the screen (or
    // jumped past), or the page back at the top, the hero three quarters in view. On a phone the heading peeks in at
    // the bottom as soon as the carousel is left, which is too soon.
    if("IntersectionObserver" in window){
      var onward = document.querySelector("#product .section-head") || document.getElementById("product");
      var hero = document.getElementById("top");
      if(onward){
        new IntersectionObserver(function(en){
          var e = en[0];
          if(e.isIntersecting || (e.rootBounds && e.boundingClientRect.bottom <= e.rootBounds.top)){ reset(); }
        }, { rootMargin: "0px 0px -50% 0px" }).observe(onward);
      }
      if(hero){
        new IntersectionObserver(function(en){ if(en[0].intersectionRatio >= 0.75){ reset(); } }, { threshold: 0.75 }).observe(hero);
      }
    }
  });

  /* ---------- mobile menu ---------- */
  var menu = document.getElementById("mobileMenu");
  var openBtn = document.getElementById("menuOpen");
  var closeBtn = document.getElementById("menuClose");
  if(!menu || !openBtn || !closeBtn){ menu = null; }

  function setMenu(open){
    if(!menu) return;
    menu.dataset.open = String(open);
    openBtn.setAttribute("aria-expanded", String(open));
    document.body.style.overflow = open ? "hidden" : "";
    if(open){ menu.scrollTop = 0; closeBtn.focus(); } else { openBtn.focus(); }
  }
  if(menu){
  openBtn.addEventListener("click", function(){ setMenu(true); });
  closeBtn.addEventListener("click", function(){ setMenu(false); });
  menu.addEventListener("click", function(e){
    if(e.target.tagName === "A"){ setMenu(false); }
  });
  document.addEventListener("keydown", function(e){
    if(e.key === "Escape" && menu.dataset.open === "true"){ setMenu(false); }
  });
  /* keep focus inside the open menu */
  menu.addEventListener("keydown", function(e){
    if(e.key !== "Tab" || menu.dataset.open !== "true") return;
    var f = menu.querySelectorAll("a[href], button");
    if(!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if(e.shiftKey && document.activeElement === first){ e.preventDefault(); last.focus(); }
    else if(!e.shiftKey && document.activeElement === last){ e.preventDefault(); first.focus(); }
  });
  }

  /* ---------- waitlist forms ---------- */
  /* The optional feedback dialog (index.html). Browsers without <dialog>
     support simply never show its invitation. */
  var fb = document.getElementById("feedback");
  if(fb && typeof fb.showModal !== "function"){ fb = null; }

  document.querySelectorAll("form[data-waitlist]").forEach(function(form){
    var input  = form.querySelector('input[type="email"]');
    var btn    = form.querySelector('button[type="submit"]');
    var label  = btn.querySelector("[data-label]");
    var status = form.querySelector(".form-status");
    var idle   = label.textContent;

    function say(msg, tone){
      status.textContent = msg;
      if(tone){ status.dataset.tone = tone; } else { delete status.dataset.tone; }
    }
    function busy(on){
      btn.disabled = on;
      label.textContent = on ? "Sending" : idle;
      var sp = btn.querySelector(".spinner");
      if(on && !sp){
        sp = document.createElement("span");
        sp.className = "spinner";
        sp.setAttribute("aria-hidden","true");
        btn.insertBefore(sp, label);
      } else if(!on && sp){ sp.remove(); }
    }

    input.addEventListener("input", function(){
      if(status.textContent){ say(""); }
      input.setAttribute("aria-invalid","false");
    });

    form.addEventListener("submit", function(e){
      var action = form.getAttribute("action") || "";

      /* Not wired up: say so plainly instead of failing silently. */
      if(!/^https?:\/\//.test(action)){
        e.preventDefault();
        say("This form is not connected yet. See EDIT-ME FORMS in index.html.", "err");
        return;
      }
      if(!input.value || !input.checkValidity()){
        e.preventDefault();
        input.setAttribute("aria-invalid","true");
        say("Please enter a valid email address.", "err");
        input.focus();
        return;
      }
      /* fetch submit so the page never navigates away */
      e.preventDefault();
      busy(true);
      say("");
      fetch(action, {
        method: "POST",
        body: new FormData(form),
        headers: { Accept: "application/json" }
      }).then(function(res){
        if(res.ok){
          form.querySelector(".field-row").style.display = "none";
          var note = form.querySelector(".form-note");
          if(note){ note.style.display = "none"; }
          say("You are on the list. We will email you once, when the founding batch opens.", "ok");
          var invite = form.querySelector(".fb-invite");
          if(invite && fb){
            fb.querySelector('input[name="email"]').value = input.value.trim();
            invite.hidden = false;
          }
        } else {
          return res.json().then(function(d){
            throw new Error((d.errors && d.errors[0] && d.errors[0].message) || "Something went wrong.");
          });
        }
      }).catch(function(err){
        busy(false);
        say(err.message + " Please try again, or email us directly.", "err");
      });
    });
  });

  /* ---------- business floor plan ----------
     The dashboard's floor plan view, rebuilt for business.html. Six Canaries
     sit where they sit in the demo, and a slider moves through the working
     day.

     The readings are simulated the way the demo does it, by distance from a
     single source, except that here the source moves. It is never drawn. It
     is the crowd in the conference room, the smoker by the copier, the
     window somebody opened, and when the office is empty it sits far off the
     plan, where it reaches nothing and every Canary settles back to its
     floor. One moving point gives every room a believable relationship with
     every other: the far office is always quieter than the room the source
     is in, and readings rise and fall in order as it crosses the floor. */
  var plan = document.querySelector("[data-plan]");
  if(plan){
    /* Positions are fractions of the plan image, from the demo. `bias` is each
       unit's own standing error, inside the +/- 2% these sensors are specified
       to, and `phase` staggers the slow drift on top of it, so no two Canaries
       ever report exactly the same number. */
    var ROOMS = [
      { name:"Lena’s Canary",  x:.08, y:.29, bias:-.012, phase:0.4 },
      { name:"Rooster",        x:.82, y:.16, bias: .016, phase:2.2 },
      { name:"Tom’s Canary",   x:.45, y:.47, bias:-.007, phase:3.9 },
      { name:"Renée’s Canary", x:.59, y:.57, bias: .011, phase:1.3 },
      { name:"Small Room",     x:.40, y:.86, bias:-.018, phase:5.1 },
      { name:"Conference",     x:.76, y:.87, bias: .006, phase:0.9 }
    ];

    /* Three sources, because the readings are not the same story. People make
       the carbon dioxide, machines and the outdoors make the particles, and
       the sun makes the heat, which drags humidity along with it: those two
       are genuinely correlated, so they share a source. The rest must not
       rise and fall together, or the plan looks like one number in four
       costumes.

       Each is a day of waypoints: where it is, and how strong. Anything
       outside 0 to 1 is off the plan, and far enough out it reaches nothing
       at all. Strength matters as much as position, because a room that has
       just filled has not loaded up yet: a meeting an hour old is worse than
       the same meeting in its first minute. */
    var SOURCES = {
      /* people */
      breath: [
        { h:8,     x:2.60, y:-1.40, s:0    },  /* empty: nobody in yet */
        { h:9,     x:0.46, y:0.52,  s:0.35 },  /* the floor fills up */
        { h:10,    x:0.40, y:0.86,  s:0.7  },  /* stand-up in the small meeting room */
        { h:11.25, x:0.52, y:0.05,  s:0.6  },  /* a huddle by the copier */
        { h:12.5,  x:2.20, y:1.90,  s:0.15 },  /* lunch: the floor empties */
        { h:13.75, x:0.76, y:0.87,  s:0.55 },  /* the conference room fills */
        { h:15,    x:0.76, y:0.87,  s:1    },  /* still in there, ninety minutes on */
        { h:16,    x:0.86, y:0.12,  s:0.7  },  /* it breaks up into the corner office */
        { h:17,    x:0.50, y:0.50,  s:0.5  },  /* the last of the desks */
        { h:18,    x:-1.60, y:2.40, s:0    }   /* empty again */
      ],
      /* the copier, the toaster, and the street outside */
      dust: [
        { h:8,     x:0.52, y:0.05,  s:0.25 },  /* first print run of the day */
        { h:9.5,   x:0.52, y:0.05,  s:0.75 },  /* the copier, going all morning */
        { h:11,    x:0.08, y:0.62,  s:0.45 },  /* someone burns toast by the door */
        { h:13,    x:0.86, y:0.12,  s:0.8  },  /* a window open onto the street */
        { h:14.5,  x:0.86, y:0.12,  s:0.55 },
        { h:16,    x:0.52, y:0.05,  s:0.6  },  /* the afternoon print run */
        { h:18,    x:0.52, y:0.05,  s:0.2  }   /* settling after everyone leaves */
      ],
      /* the sun crossing the building, with humidity in tow */
      sun: [
        { h:8,     x:-0.45, y:0.30, s:0.3  },  /* low on the east side */
        { h:10.5,  x:0.10,  y:0.20, s:0.55 },  /* into the private offices */
        { h:13,    x:0.50,  y:0.02, s:0.75 },  /* overhead, along the top wall */
        { h:15.5,  x:0.95,  y:0.35, s:1    },  /* west face, the hottest hour */
        { h:17,    x:1.25,  y:0.60, s:0.7  },
        { h:18,    x:1.70,  y:0.85, s:0.45 }   /* off the west corner, still warm */
      ]
    };

    /* floor: the reading with the source out of range. peak: the reading
       standing on top of it. ok/warn: where the colour changes, from the WHO
       guideline for PM2.5 and the usual comfort bands for the rest. */
    var CHANNELS = {
      co2:  { src:"breath", unit:"parts per million", short:"ppm",     dp:0, floor:430,  peak:1750, ok:800,  warn:1200 },
      pm25: { src:"dust",   unit:"micrograms per cubic metre", short:"µg/m³", dp:1, floor:3.2, peak:26, ok:8, warn:15 },
      temp: { src:"sun",    unit:"degrees Celsius", short:"°C",   dp:1, floor:20.6, peak:26.4, ok:24.5, warn:26 },
      rh:   { src:"sun",    unit:"percent relative humidity", short:"%", dp:0, floor:34, peak:58, ok:60,   warn:70 }
    };
    /* How far the source carries, and how sharply it fades. The pair is
       chosen so that with the source in the conference room at 3pm the
       boardroom reads its peak and the far private office reads 681 ppm,
       the two numbers the paragraph beside the plan quotes. */
    var REACH = 1.5, FALLOFF = 1.83;
    var OPEN = 8, CLOSE = 18;
    var RIPPLE_COUNT = 10, RIPPLE_GAP = 0.6;   /* rings per sensor, seconds apart */
    var DAY_SECONDS = 40;                      /* a working day, played through */

    /* Where a source is at a given hour, eased between its waypoints so it
       drifts rather than jumps. */
    function sourceAt(key, hour){
      var path = SOURCES[key];
      var a = path[0], b = path[path.length - 1];
      for(var i = 0; i < path.length - 1; i++){
        if(hour >= path[i].h && hour <= path[i + 1].h){ a = path[i]; b = path[i + 1]; break; }
      }
      var span = b.h - a.h;
      var t = span > 0 ? (hour - a.h) / span : 0;
      var ease = t * t * (3 - 2 * t);
      return {
        x:a.x + (b.x - a.x) * ease,
        y:a.y + (b.y - a.y) * ease,
        s:a.s + (b.s - a.s) * ease
      };
    }

    function reading(room, channel, hour){
      var c = CHANNELS[channel];
      var src = sourceAt(c.src, hour);
      var dist = Math.sqrt(Math.pow(room.x - src.x, 2) + Math.pow(room.y - src.y, 2));
      var pull = Math.pow(Math.max(1 - dist / REACH, 0), FALLOFF) * src.s;
      var clean = c.floor + (c.peak - c.floor) * pull;
      /* No sensor reads its quantity exactly. Each unit keeps its own standing
         error and drifts slowly around it, within the +/- 2% these parts are
         specified to, so an empty floor reads six believable numbers rather
         than the same one six times. The drift is a slow wave rather than
         fresh randomness, or the digits would flicker as the day plays. */
      var drift = Math.sin(hour * 1.7 + room.phase) * 0.006;
      return { value: clean * (1 + room.bias + drift), pull: pull };
    }

    var stage    = plan.querySelector(".plan-stage");
    var controls = plan.querySelector(".plan-controls");
    var slider   = plan.querySelector("[data-plan-time]");
    var clockEl  = plan.querySelector("[data-plan-clock]");
    var unitEl   = plan.querySelector("[data-plan-unit]");
    var channel  = "co2";

    var points = ROOMS.map(function(room){
      var el = document.createElement("span");
      el.className = "plan-pt";
      el.style.left = (room.x * 100) + "%";
      el.style.top  = (room.y * 100) + "%";
      /* The demo's ripple: a stack of identical circles on one long loop,
         each starting a little after the last, so rings leave the sensor
         continuously. Ten circles at 0.6s apart fill a 6s animation. */
      var rings = "";
      for(var i = 0; i < RIPPLE_COUNT; i++){
        rings += '<span class="plan-ring" style="animation-delay:' + (i * RIPPLE_GAP) + 's"></span>';
      }
      el.innerHTML = '<span class="plan-ripple" aria-hidden="true">' + rings + '</span>'
                   + '<span class="plan-val" aria-hidden="true"></span>'
                   + '<span class="visually-hidden"></span>';
      stage.appendChild(el);
      return { el:el, room:room, val:el.querySelector(".plan-val"),
               say:el.querySelector(".visually-hidden"), ripple:el.querySelector(".plan-ripple") };
    });

    function clock(hour){
      var h = Math.floor(hour), m = Math.round((hour - h) * 60);
      var suffix = h < 12 ? "am" : "pm";
      return ((h % 12) || 12) + ":" + (m < 10 ? "0" : "") + m + " " + suffix;
    }

    function draw(){
      var hour = parseFloat(slider.value);
      var c = CHANNELS[channel];
      clockEl.textContent = clock(hour);
      /* say what the colours mean, in the channel's own units */
      /* "800 ppm" but "60%" and "26°C": symbols sit against the number */
      var scale = function(v){
        var s = v.toLocaleString("en") + (/^[%°]/.test(c.short) ? "" : " ") + c.short;
        /* Celsius leads everywhere on the site, Fahrenheit follows in brackets */
        if(c.short === "°C"){ s += " (" + Math.round(v * 1.8 + 32) + "°F)"; }
        return s;
      };
      unitEl.textContent = c.unit + ". Green to " + scale(c.ok)
                         + ", red past " + scale(c.warn) + ".";
      points.forEach(function(p){
        var r = reading(p.room, channel, hour);
        var shown = r.value.toFixed(c.dp);
        p.val.textContent = shown;
        p.say.textContent = p.room.name + ": " + shown + " " + c.short;
        p.el.title = p.room.name;
        p.el.dataset.level = r.value >= c.warn ? "high" : r.value >= c.ok ? "warn" : "ok";
        /* the ripple grows with how much of the source a room is catching,
           so the worst room is the one you notice from across the page */
        p.ripple.style.setProperty("--ripple", (2.6 + r.pull * 5.2).toFixed(2) + "em");
      });
    }

    plan.querySelectorAll(".plan-chip").forEach(function(chip){
      chip.addEventListener("click", function(){
        channel = chip.dataset.channel;
        plan.querySelectorAll(".plan-chip").forEach(function(other){
          other.setAttribute("aria-pressed", String(other === chip));
        });
        draw();
      });
    });
    slider.addEventListener("input", function(){
      play(false);           /* taking the slider means taking over */
      draw();
    });

    /* The day plays itself, so the section shows its argument to someone who
       only scrolls past. It stops when it is off screen, when the reader
       takes the slider, and for anyone who asks their system for less
       animation. */
    var playBtn  = plan.querySelector("[data-plan-play]");
    var iconPlay = playBtn.querySelector("[data-icon-play]");
    var iconStop = playBtn.querySelector("[data-icon-pause]");
    var still    = window.matchMedia("(prefers-reduced-motion: reduce)");
    var wanted   = !still.matches;   /* what the reader wants */
    var onScreen = true;
    var timer    = null;
    var last     = 0;

    /* A timer rather than requestAnimationFrame: the clock decides how far
       the day moves, so a browser that throttles callbacks slows the picture
       down instead of stopping it. */
    function tick(){
      var now = Date.now();
      var hour = parseFloat(slider.value) + (now - last) / 1000 * (CLOSE - OPEN) / DAY_SECONDS;
      last = now;
      slider.value = hour > CLOSE ? OPEN : hour;
      draw();
    }
    function play(on){
      wanted = on;
      playBtn.setAttribute("aria-label", on ? "Pause the day" : "Play the day");
      /* setAttribute, not .hidden: the hidden property belongs to HTML
         elements, and these two icons are SVG. */
      iconPlay.toggleAttribute("hidden", on);
      iconStop.toggleAttribute("hidden", !on);
      if(on && onScreen && !timer){
        last = Date.now();
        timer = setInterval(tick, 70);
      } else if((!on || !onScreen) && timer){
        clearInterval(timer);
        timer = null;
      }
    }
    playBtn.addEventListener("click", function(){ play(!wanted); });

    /* Off screen it should not tick, but a browser without
       IntersectionObserver simply keeps playing. */
    if(window.IntersectionObserver){
      new IntersectionObserver(function(entries){
        onScreen = entries[entries.length - 1].isIntersecting;
        play(wanted);
      }, { threshold:0, rootMargin:"0px 0px -15% 0px" }).observe(plan);
    }

    controls.hidden = false;
    draw();
    play(wanted);
  }

  /* ---------- feedback dialog ----------
     Opened from the invitation under a successful signup. The signup's
     email rides along in a hidden field so the answers can be matched to
     it. Closing the dialog keeps what was typed; sending replaces the
     invitation with a thank-you and closes it. */
  if(fb){
    var fbForm   = fb.querySelector("form");
    var fbBtn    = fbForm.querySelector('button[type="submit"]');
    var fbLabel  = fbBtn.querySelector("[data-label]");
    var fbStatus = fbForm.querySelector(".form-status");
    var fbIdle   = fbLabel.textContent;
    var fbSay = function(msg, tone){
      fbStatus.textContent = msg;
      if(tone){ fbStatus.dataset.tone = tone; } else { delete fbStatus.dataset.tone; }
    };

    document.addEventListener("click", function(e){
      if(e.target.closest && e.target.closest("[data-open-feedback]")){ fbSay(""); fb.showModal(); }
      if(e.target.closest && e.target.closest("[data-close-feedback]")){ fb.close(); }
    });
    /* A click on the dimmed backdrop lands on the <dialog> itself. Checking
       where the press started stops a text selection dragged out of a
       field from closing it. */
    var fbPressedBackdrop = false;
    fb.addEventListener("pointerdown", function(e){ fbPressedBackdrop = e.target === fb; });
    fb.addEventListener("click", function(e){ if(fbPressedBackdrop && e.target === fb){ fb.close(); } });

    /* Typing an "Other" answer ticks its box. */
    fbForm.addEventListener("input", function(e){
      var other = e.target.type === "text" && e.target.closest(".fb-other");
      if(other && e.target.value.trim()){
        other.querySelector('input[type="radio"], input[type="checkbox"]').checked = true;
      }
    });

    fbForm.addEventListener("submit", function(e){
      e.preventDefault();
      fbBtn.disabled = true;
      fbLabel.textContent = "Sending";
      fbSay("");
      fetch(fbForm.getAttribute("action"), {
        method: "POST",
        body: new FormData(fbForm),
        headers: { Accept: "application/json" }
      }).then(function(res){
        if(res.ok){
          fb.close();
          document.querySelectorAll(".fb-invite:not([hidden])").forEach(function(invite){
            var btn = invite.querySelector("[data-open-feedback]");
            if(btn){ btn.remove(); }
            var p = invite.querySelector("p");
            p.textContent = "Thank you. Your answers are in, and we will remember you when we pack your box.";
            p.setAttribute("tabindex", "-1");
            p.focus();
          });
        } else {
          return res.json().then(function(d){
            throw new Error((d.errors && d.errors[0] && d.errors[0].message) || "Something went wrong.");
          });
        }
      }).catch(function(err){
        fbSay(err.message + " Please try again.", "err");
      }).then(function(){
        fbBtn.disabled = false;
        fbLabel.textContent = fbIdle;
      });
    });
  }

  /* ---------- waitlist attribution ----------
     The bottom form's hidden `source` field records how a signup reached
     it, so the signup export shows which links earn their place. Values are
     page-element: "index-header", "science-bar", "history-footer".

     Links on this page carry data-source and set the field on click.
     Links on the other pages cannot reach this form, so they carry ?from=
     and it is read here on arrival, then dropped from the address bar so a
     shared URL does not pass on someone else's attribution. The same
     parameter works for outside campaigns: index.html?from=instagram#waitlist

     Last click wins. With no click and no parameter the field keeps its
     default, "index-scroll", or "direct-link" when the page was opened
     straight onto #waitlist. ---------- */
  var srcField = document.querySelector('#waitlist input[name="source"]');
  if(srcField){
    var tidySource = function(v){
      return String(v || "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40);
    };
    var fromParam = "";
    try{ fromParam = tidySource(new URLSearchParams(location.search).get("from")); }catch(e){}
    if(fromParam){
      srcField.value = fromParam;
      try{
        var cleanUrl = new URL(location.href);
        cleanUrl.searchParams.delete("from");
        history.replaceState(history.state, "", cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
      }catch(e){}
    } else if(location.hash === "#waitlist"){
      srcField.value = "direct-link";
    }
    document.addEventListener("click", function(e){
      var a = e.target.closest ? e.target.closest("a[data-source]") : null;
      if(a){ srcField.value = tidySource(a.getAttribute("data-source")); }
    });
  }

  /* ---------- carousels ---------- */
  document.querySelectorAll("[data-rail]").forEach(function(rail){
    var prev = document.querySelector('[data-rail-prev="' + rail.id + '"]');
    var next = document.querySelector('[data-rail-next="' + rail.id + '"]');
    if(!prev || !next) return;

    function step(){
      var item = rail.firstElementChild;
      if(!item) return 320;
      var gap = parseFloat(getComputedStyle(rail).columnGap) || 16;
      return item.getBoundingClientRect().width + gap;
    }
    function syncNav(){
      var first = rail.firstElementChild, last = rail.lastElementChild;
      if(!first || !last) return;
      var cs = getComputedStyle(rail);
      var padL = parseFloat(cs.paddingLeft) || 0;
      var padR = parseFloat(cs.paddingRight) || 0;
      var rr = rail.getBoundingClientRect();
      var atStart = first.getBoundingClientRect().left >= rr.left + padL - 2;
      var atEnd   = last.getBoundingClientRect().right <= rr.right - padR + 2;
      prev.disabled = atStart;
      next.disabled = atEnd;
      /* everything already fits: hide the controls rather than show two
         permanently dead buttons */
      prev.parentNode.style.visibility = (atStart && atEnd) ? "hidden" : "";
    }
    function go(dir){
      rail.scrollBy({ left: dir * step(), behavior: reduce.matches ? "auto" : "smooth" });
    }
    prev.addEventListener("click", function(){ go(-1); });
    next.addEventListener("click", function(){ go(1); });
    rail.addEventListener("scroll", function(){ window.requestAnimationFrame(syncNav); }, { passive:true });
    window.addEventListener("resize", syncNav, { passive:true });
    syncNav();
  });

  /* ---------- measurement marquee ----------
     One row at every width. If the seven items fit, they are centred and left
     alone: there is nothing to scroll past, so scrolling would be noise. If
     they would overflow, the set is cloned until the track is at least twice
     the viewport, so a full set is always waiting off-screen, and the track
     travels exactly one set width. That is what makes the wrap invisible.
     Clones are aria-hidden, so the list is announced once.               */
  document.querySelectorAll("[data-marquee]").forEach(function(viewport){
    var track = viewport.querySelector(".specs-track");
    if(!track) return;

    var originals = [].slice.call(track.children);
    if(!originals.length) return;
    var SPEED = 45;                     /* px per second */
    var clones = [];

    function measureSet(){
      var w = 0;
      originals.forEach(function(li){ w += li.getBoundingClientRect().width; });
      return w;
    }

    function build(){
      lastWidth = viewport.clientWidth;
      clones.forEach(function(c){ c.remove(); });
      clones = [];
      track.classList.remove("is-running");
      track.style.removeProperty("--marquee-distance");
      track.style.removeProperty("--marquee-duration");

      var setWidth = measureSet();
      if(!setWidth) return;

      /* fits: centre the row, no clones, no animation */
      if(setWidth <= viewport.clientWidth){
        viewport.classList.remove("is-marquee");
        track.classList.add("is-static");
        return;
      }

      /* overflows: mask the edges either way, so the cut reads as a fade */
      track.classList.remove("is-static");
      viewport.classList.add("is-marquee");

      /* reduced motion: leave it as a row the reader scrolls by hand */
      if(reduce.matches) return;

      var needed = Math.max(2, Math.ceil((viewport.clientWidth * 2) / setWidth) + 1);
      for(var copy = 1; copy < needed; copy++){
        originals.forEach(function(li){
          var c = li.cloneNode(true);
          c.setAttribute("aria-hidden", "true");
          track.appendChild(c);
          clones.push(c);
        });
      }
      track.style.setProperty("--marquee-distance", setWidth + "px");
      track.style.setProperty("--marquee-duration", (setWidth / SPEED) + "s");
      track.classList.add("is-running");
    }

    var t, lastWidth = -1;
    /* Only width matters here: the clone count, the distance and the duration
       are all derived from widths. Height must be ignored, because mobile
       browsers fire resize every time the URL bar slides in or out during a
       scroll. Rebuilding on that re-adds .is-running, which restarts the
       animation at translateX(0), and the row visibly snaps back to the start
       the moment the reader lifts their finger. */
    window.addEventListener("resize", function(){
      if(Math.abs(viewport.clientWidth - lastWidth) <= 1) return;
      window.clearTimeout(t);
      t = window.setTimeout(build, 200);
    }, { passive:true });

    if(reduce.addEventListener){ reduce.addEventListener("change", build); }

    /* fonts change the measured width, so rebuild once they have loaded */
    if(document.fonts && document.fonts.ready){ document.fonts.ready.then(build); }
    build();
  });

  /* ---------- annotated 3D model ----------
     model-viewer is ~300KB of script and the glb is 1.4MB, so neither is
     fetched until the stage is close to the viewport. Once it is up, every
     camera change re-reads where each anchor landed on screen and redraws its
     leader line; the labels themselves never move.                      */
  (function(){
    var stage = document.querySelector("[data-model-stage]");
    if(!stage) return;
    var mv = stage.querySelector("model-viewer");
    var svg = stage.querySelector(".model-lines");
    var labels = [].slice.call(stage.querySelectorAll(".model-label"));
    if(!mv || !svg || !labels.length) return;

    /* self-hosted copy of Google's 4.3.1 build, so the model never
       depends on ajax.googleapis.com */
    var SRC = "assets/vendor/model-viewer-4.3.1.min.js";
    var NS = "http://www.w3.org/2000/svg";

    /* one line per label, paired by the slot it points at */
    var pairs = labels.map(function(label){
      var line = document.createElementNS(NS, "line");
      svg.appendChild(line);
      return { label:label, line:line,
               anchor:mv.querySelector('[slot="' + label.dataset.for + '"]') };
    }).filter(function(p){ return p.anchor; });

    /* Rotation is completely free: yaw and pitch both, all the way round.
       Nothing can be cropped anyway, because the camera is placed so the
       model's bounding sphere fits the frame whichever way it is turned.

       The device is 110 x 67 x 18mm, so its diagonal is 130mm and the sphere
       that contains it has a 65mm radius. A sphere of radius R at distance r
       subtends 2*asin(R/r), so asking it to fill at most 85% of the narrower
       field of view fixes r. The vertical field of view is 30 degrees and the
       horizontal one follows the box aspect, which is why a wide desktop
       stage can hold the camera closer than a tall phone one: on a phone the
       horizontal is the tighter of the two.

       Zoom stays disabled, so this radius is also pinned as the whole of the
       allowed orbit range.                                                */
    var SPHERE = 0.065;                       /* metres */
    var VFOV = 30 * Math.PI / 180;
    var FILL = 0.85;                          /* leave 15% as breathing room */
    var lastRadius = 0;

    function frame(){
      var w = mv.clientWidth, h = mv.clientHeight;
      if(!w || !h) return;
      var hfov = 2 * Math.atan(Math.tan(VFOV / 2) * (w / h));
      var half = Math.min(VFOV, hfov) * FILL / 2;
      var radius = SPHERE / Math.sin(half);
      if(Math.abs(radius - lastRadius) < 0.002) return;
      lastRadius = radius;
      var r = radius.toFixed(3) + "m";
      mv.setAttribute("min-camera-orbit", "auto auto " + r);
      mv.setAttribute("max-camera-orbit", "auto auto " + r);
      /* Pinning the range does not move a camera already inside it, so write
         the radius through too. Only once loaded: before that getCameraOrbit
         reports zeroes, and writing those back points the camera at the sky. */
      if(!mv.loaded) return;
      var o = mv.getCameraOrbit();
      mv.cameraOrbit = o.theta + "rad " + o.phi + "rad " + r;
    }

    var queued = false;
    function draw(){
      queued = false;
      var sr = stage.getBoundingClientRect();
      if(!sr.width) return;
      pairs.forEach(function(p){
        /* model-viewer drops data-visible when the point faces away */
        var on = p.anchor.hasAttribute("data-visible");
        p.label.classList.toggle("is-on", on);
        p.line.classList.toggle("is-on", on);
        if(!on) return;
        var ar = p.anchor.getBoundingClientRect();
        var lr = p.label.getBoundingClientRect();
        var toLeft = p.label.classList.contains("model-label--left");
        /* the line leaves the label on the side facing the device, with a
           small gap so it never touches the text */
        var x1 = (toLeft ? lr.right + 8 : lr.left - 8) - sr.left;
        var y1 = lr.top + lr.height / 2 - sr.top;
        p.line.setAttribute("x1", x1);
        p.line.setAttribute("y1", y1);
        p.line.setAttribute("x2", ar.left + ar.width / 2 - sr.left);
        p.line.setAttribute("y2", ar.top + ar.height / 2 - sr.top);
      });
    }
    function schedule(){
      if(queued) return;
      queued = true;
      window.requestAnimationFrame(draw);
    }

    function wire(){
      mv.addEventListener("camera-change", schedule, { passive:true });
      mv.addEventListener("load", function(){
        stage.classList.add("is-ready");
        frame();
        schedule();
      });
      /* The hint goes only once the model has actually been turned, not on a
         stray tap or a scroll that grazes it. A reader who pokes it without
         rotating still needs telling. model-viewer marks camera changes it
         caused itself as "none", so user-interaction is the real thing, and
         zoom and pan are both disabled, which leaves rotation. */
      mv.addEventListener("camera-change", function(e){
        if(e.detail && e.detail.source === "user-interaction"){
          stage.classList.add("is-touched");
        }
      }, { passive:true });
      function onResize(){ frame(); schedule(); }
      if("ResizeObserver" in window){ new ResizeObserver(onResize).observe(stage); }
      else { window.addEventListener("resize", onResize, { passive:true }); }
      onResize();

      /* "View Canary in your room". model-viewer decides whether the phone can
         do it at all, so the button stays hidden unless the answer is yes and a
         reader never meets a control that cannot work. It needs an https page
         too, which is the browser's rule for camera access.

         Android Chrome and Samsung Internet go through WebXR or Google's Scene
         Viewer; both are tested on a Galaxy S24+. Firefox has no AR at all.
         Apple has no WebXR on iPhone, only its own AR Quick Look, which wants
         a USDZ file: model-viewer converts the glb to one in the browser
         (prepareUSDZ), so quick-look is in ar-modes and may work untested. If
         an iPhone ever refuses or the materials come out wrong, export a real
         USDZ and point `ios-src` at it.

         The model is already at true size, 111 x 68 x 19 mm, and ar-scale
         "fixed" stops anyone pinching it into a television. */
      var arWrap = document.querySelector(".model-ar");
      var arBtn = arWrap && arWrap.querySelector("[data-ar-button]");
      if(arBtn){
        var offerAR = function(){ arWrap.hidden = !mv.canActivateAR; };
        mv.addEventListener("load", offerAR);
        mv.addEventListener("ar-status", offerAR);
        offerAR();
        arBtn.addEventListener("click", function(){ mv.activateAR(); });
      }
    }

    var started = false;
    function start(){
      if(started) return;
      started = true;
      var tag = document.createElement("script");
      tag.type = "module";
      tag.src = SRC;
      document.head.appendChild(tag);
      if(window.customElements && customElements.whenDefined){
        customElements.whenDefined("model-viewer").then(wire);
      } else {
        tag.addEventListener("load", wire);
      }
    }

    /* Start when the stage comes within a screen or two. IntersectionObserver
       is the good path, but it is not the only trigger: a missed observer
       would leave the model permanently blank, so a cheap geometry check on
       scroll and resize backs it up. */
    function near(){
      var r = stage.getBoundingClientRect();
      return r.top < window.innerHeight * 2 && r.bottom > -window.innerHeight;
    }
    function maybeStart(){
      if(started) return;
      if(near()){
        start();
        window.removeEventListener("scroll", maybeStart);
        window.removeEventListener("resize", maybeStart);
      }
    }
    if("IntersectionObserver" in window){
      var io = new IntersectionObserver(function(entries){
        entries.forEach(function(e){ if(e.isIntersecting){ start(); io.disconnect(); } });
      }, { rootMargin:"600px 0px" });
      io.observe(stage);
    }
    window.addEventListener("scroll", maybeStart, { passive:true });
    window.addEventListener("resize", maybeStart, { passive:true });
    maybeStart();
  })();

  /* ---------- email addresses ----------
     The address is stored reversed so no address-shaped string sits in the
     markup for a harvester to regex out, and is assembled here into a real
     mailto link. Anyone running a scraper with a JS engine will still get it;
     this only stops the naive ones. Without JS the readable "sales at canary
     dot earth" text stays, which a person can still use.              */
  document.querySelectorAll("[data-mail]").forEach(function(el){
    var parts = el.getAttribute("data-mail").split("").reverse().join("").split(":");
    if(parts.length !== 2) return;
    var addr = parts[0] + String.fromCharCode(64) + parts[1];
    var a = document.createElement("a");
    a.href = "mailto:" + addr;
    a.textContent = addr;
    a.className = el.className;
    el.parentNode.replaceChild(a, el);
  });

  /* ---------- device readout carousel ----------
     The device is static; the readouts slide behind its window. Every
     transition writes its own final state, so hammering the buttons can
     never leave a slide stranded mid-animation.                        */
  document.querySelectorAll("[data-carousel]").forEach(function(root){
    var slides = [].slice.call(root.querySelectorAll("[data-slide]"));
    var caps   = [].slice.call(root.querySelectorAll("[data-cap]"));
    var dots   = [].slice.call(root.querySelectorAll("[data-dot]"));
    var prev   = root.querySelector("[data-prev]");
    var next   = root.querySelector("[data-next]");
    var play   = root.querySelector("[data-play]");
    var pLabel = root.querySelector("[data-play-label]");
    var iPause = root.querySelector("[data-icon-pause]");
    var iPlay  = root.querySelector("[data-icon-play]");
    var status = root.querySelector("[data-status]");
    var count  = root.querySelector("[data-count]");
    var n = slides.length;
    if(!n) return;

    var active = 0, timer = null, userPaused = false, onScreen = false;
    var DELAY = 4500, OFFSET = 7;   /* % the readouts travel */

    function park(el, pct){
      el.style.transition = "none";
      el.style.transform  = "translateX(" + pct + "%)";
      el.style.opacity    = "0";
      void el.offsetHeight;          /* flush, so the next change animates */
      el.style.transition = "";
    }
    function show(i, dir, announce){
      i = ((i % n) + n) % n;
      if(i === active && slides[i].hasAttribute("data-active")) return;
      var incoming = slides[i], outgoing = slides[active];

      if(outgoing && outgoing !== incoming){
        outgoing.removeAttribute("data-active");
        outgoing.style.transform = "translateX(" + (dir > 0 ? -OFFSET : OFFSET) + "%)";
        outgoing.style.opacity = "0";
        outgoing.style.zIndex = "1";
        outgoing.setAttribute("aria-hidden", "true");
      }
      park(incoming, dir > 0 ? OFFSET : -OFFSET);
      incoming.setAttribute("data-active", "");
      incoming.style.transform = "translateX(0)";
      incoming.style.opacity = "1";
      incoming.style.zIndex = "2";
      incoming.setAttribute("aria-hidden", "false");

      active = i;
      caps.forEach(function(c, k){
        if(k === active){ c.setAttribute("data-active",""); } else { c.removeAttribute("data-active"); }
      });
      dots.forEach(function(d, k){ d.setAttribute("aria-current", k === active ? "true" : "false"); });
      if(count){ count.textContent = (active + 1) + " / " + n; }
      if(announce && status){
        var tag = caps[active].querySelector(".sensor-tag");
        status.textContent = (active + 1) + " of " + n + ": " + (tag ? tag.textContent : "");
      }
    }
    function stop(){ if(timer){ window.clearInterval(timer); timer = null; } }
    function start(){
      stop();
      if(userPaused || reduce.matches || !onScreen) return;
      timer = window.setInterval(function(){ show(active + 1, 1, false); }, DELAY);
    }
    function setPaused(paused){
      userPaused = paused;
      play.setAttribute("aria-pressed", String(paused));
      pLabel.textContent = paused ? "Play the readout carousel" : "Pause the readout carousel";
      iPause.style.display = paused ? "none" : "";
      iPlay.style.display  = paused ? "" : "none";
      if(paused){ stop(); } else { start(); }
    }

    prev.addEventListener("click", function(){ show(active - 1, -1, true); start(); });
    next.addEventListener("click", function(){ show(active + 1,  1, true); start(); });
    dots.forEach(function(d, k){
      d.addEventListener("click", function(){
        show(k, k > active ? 1 : -1, true); start();
      });
    });
    play.addEventListener("click", function(){ setPaused(!userPaused); });

    root.addEventListener("mouseenter", stop);
    root.addEventListener("mouseleave", start);
    root.addEventListener("focusin", stop);
    root.addEventListener("focusout", function(e){
      if(!root.contains(e.relatedTarget)) start();
    });
    root.addEventListener("keydown", function(e){
      if(e.key === "ArrowLeft"){ e.preventDefault(); show(active - 1, -1, true); }
      else if(e.key === "ArrowRight"){ e.preventDefault(); show(active + 1, 1, true); }
    });

    /* swipe across the device */
    var dragX = null;
    root.addEventListener("pointerdown", function(e){ dragX = e.clientX; });
    root.addEventListener("pointerup", function(e){
      if(dragX === null) return;
      var dx = e.clientX - dragX; dragX = null;
      if(Math.abs(dx) > 40){ show(active + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1, true); start(); }
    });
    root.addEventListener("pointercancel", function(){ dragX = null; });

    if("IntersectionObserver" in window){
      new IntersectionObserver(function(es){
        onScreen = es[0].isIntersecting;
        if(onScreen){ start(); } else { stop(); }
      }, { threshold: 0.25 }).observe(root);
    } else { onScreen = true; }

    if(reduce.addEventListener){
      reduce.addEventListener("change", function(){
        if(reduce.matches){ setPaused(true); } else { start(); }
      });
    }

    slides.forEach(function(el, k){
      el.setAttribute("aria-hidden", k === 0 ? "false" : "true");
    });
    /* show() short-circuits for the slide that is already active, so seed
       the counter here rather than leaving it blank until the first change */
    if(count){ count.textContent = "1 / " + n; }
    if(reduce.matches){ setPaused(true); } else { start(); }
  });

  /* ---------- scroll reveal ---------- */
  var targets = document.querySelectorAll(".reveal");
  if(reduce.matches || !("IntersectionObserver" in window)){
    targets.forEach(function(el){ el.classList.add("in"); });
  } else {
    var io = new IntersectionObserver(function(entries){
      entries.forEach(function(en){
        if(en.isIntersecting){ en.target.classList.add("in"); io.unobserve(en.target); }
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.06 });
    targets.forEach(function(el){ io.observe(el); });
    window.setTimeout(function(){
      targets.forEach(function(el){
        var r = el.getBoundingClientRect();
        if(r.top < window.innerHeight && r.bottom > 0){ el.classList.add("in"); }
      });
    }, 1200);
  }

  /* ---------- palette switcher (test harness) ----------
     Scaffolding for judging alternate palettes on the real page rather
     than on swatches. It is gated so it cannot reach a visitor:
     localhost, a private LAN address, file://, or an explicit ?themes.

     themes.css is injected here rather than linked from the four HTML
     pages, so production never requests it and removing the whole
     feature is this block plus one file. ---------- */
  var host = location.hostname;
  /* A phone reaches the dev server on the machine's LAN address, not on
     localhost, so the gate has to admit private ranges or the switcher
     would be missing on exactly the screens worth checking colour on.
     None of these ranges are routable from the internet. */
  var LAN = /^(localhost|127\.|\[?::1\]?$|10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/;
  var themesOn = LAN.test(host) || /\.local$/.test(host)
    || location.protocol === "file:"
    || /[?&]themes\b/.test(location.search);

  if(themesOn){
    var PALETTES = [
      ["", "Botanical (live)"],
      ["solar", "Solar"],
      ["cyanotype", "Cyanotype"],
      ["graphite", "Graphite"],
      ["ember", "Ember"]
    ];

    var link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "assets/themes.css";
    document.head.appendChild(link);

    /* Read before the sheet lands so each choice is applied on the first
       paint of the next page rather than flashing the live version.
       "botanical" was an alternate until it became the live palette, so a
       value stored from then means the live one. The ground treatments were
       retired and the translucent Join button went live, so their stored
       keys are cleared rather than left behind. */
    var savedPal = null;
    try{
      savedPal = localStorage.getItem("canary-palette");
      if(savedPal === "botanical"){
        savedPal = "";
        localStorage.removeItem("canary-palette");
      }
      localStorage.removeItem("canary-ground");
      localStorage.removeItem("canary-join");
    }catch(e){}
    if(savedPal){ document.documentElement.dataset.palette = savedPal; }

    /* The testing panel: bottom-right at every width, holding every test
       control. Add one with build(id, label, options, saved, apply). It
       lives on <body> rather than in the header, because the header's
       backdrop-filter makes it the containing block for position:fixed
       descendants and would pin the panel to the header. */
    var panel = document.createElement("div");
    panel.className = "test-tools";
    panel.setAttribute("role", "group");
    panel.setAttribute("aria-label", "Testing options");

    function build(id, label, opts, current, apply){
      var lab = document.createElement("label");
      lab.className = "visually-hidden";
      lab.setAttribute("for", id);
      lab.textContent = label;
      var sel = document.createElement("select");
      sel.id = id;
      sel.title = label;
      opts.forEach(function(o){
        var op = document.createElement("option");
        op.value = o[0];
        op.textContent = o[1];
        if(o[0] === (current || "")){ op.selected = true; }
        sel.appendChild(op);
      });
      sel.addEventListener("change", function(){ apply(sel.value); });
      panel.appendChild(lab);
      panel.appendChild(sel);
    }

    build("paletteSel", "Palette (testing)", PALETTES, savedPal, function(v){
      if(v){ document.documentElement.dataset.palette = v; }
      else { delete document.documentElement.dataset.palette; }
      try{ localStorage.setItem("canary-palette", v); }catch(e){}
      repaintModel();
      syncChrome();
    });

    /* Lab pages: work in progress that is not part of the site yet, kept
       one click away for whoever is testing. lab/dust/ is the live dust
       over the sunbeam hero render, with its own tuning panel. */
    var labLink = document.createElement("a");
    labLink.className = "test-link";
    labLink.href = "lab/dust/";
    labLink.textContent = "Dust test";
    panel.appendChild(labLink);

    document.body.appendChild(panel);

    /* The model's drop shadow is a CSS filter over the page ground, so a
       palette change leaves the previous ground baked into the composited
       layer until something forces a repaint. */
    function repaintModel(){
      var mv = document.querySelector(".model-stage model-viewer");
      if(!mv) return;
      mv.style.willChange = "filter";
      requestAnimationFrame(function(){ mv.style.willChange = ""; });
    }

    /* Phones tint the address bar from <meta name="theme-color">, which is
       a literal in each page. Left alone, the browser chrome keeps the live
       ground above a page showing an alternate, and that seam is exactly
       what would skew a judgement made on a phone. The token is read once
       the sheet has applied, not before. */
    var chrome = document.querySelector('meta[name="theme-color"]');
    function syncChrome(){
      if(!chrome) return;
      requestAnimationFrame(function(){
        var col = getComputedStyle(document.documentElement)
          .getPropertyValue("--cream").trim();
        if(col){ chrome.setAttribute("content", col); }
      });
    }
    link.addEventListener("load", syncChrome);
  }

})();

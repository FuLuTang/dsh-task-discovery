/*!
 * Slider extracted from https://github.com/zanwei/chatgpt-model-selector/blob/134a9ec932b54de52f2923942d2893a8f753ec6a/JavaScript/chatgpt-model-selector.js
 * MIT License — Copyright (c) 2026 Zanwei Guo. See THIRD_PARTY_NOTICES.md.
 * Local changes: inline only, three localized stops, theme tokens, commit on
 * release (not on preview), pause offscreen. Original Ultra is the last stop.
 */
const LAST = 2;

// Capture can fail or move to another element in a desktop shell. Follow the
// pointer in the owning window until actual release, cancellation or blur.
export function followSliderPointer(slider, id, move, finish) {
  const view = slider.ownerDocument.defaultView;
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  const stop = () => controller.abort();
  const release = event => {
    if (event.type !== 'blur' && event.pointerId !== id) return;
    stop();
    // The final move can be coalesced or intercepted before reaching the track.
    const commit = event.type === 'pointerup';
    if (commit) move(event);
    finish(commit);
  };
  view.addEventListener('pointermove', event => {
    if (event.pointerId === id) move(event);
  }, options);
  view.addEventListener('pointerup', release, options);
  view.addEventListener('pointercancel', release, options);
  view.addEventListener('blur', release, { signal: controller.signal });
  try { slider.setPointerCapture(id); } catch { /* window listeners still work */ }
  return stop;
}

export function bubbleLinger(classes) {
  let timer;
  function clear() {
    clearTimeout(timer);
    classes.remove('is-lingering');
  }
  return { clear, show() {
    clearTimeout(timer);
    classes.add('is-lingering');
    timer = setTimeout(clear, 1000);
  } };
}

export function registerPaceSlider() {
  if (customElements.get('tdx-pace-slider')) return;
  customElements.define('tdx-pace-slider', createSliderClass());
}

function createSliderClass() {
  return class extends HTMLElement {
    #index = 1;
    #preview = 1;
    #dragPos = null;     // continuous 0–1 position while dragging, else null
    #dragging = false;
    #stopTracking = null;
    #linger;
    #dragGeom = null;    // cached track geometry for the active gesture
    #particles = [];
    #raf = 0;
    #sparkLast = 0;
    #sparkBox = null;
    #confettiParts = [];
    #confettiRaf = 0;
    #confettiLast = 0;
    #confettiBox = null;
    #lastBurst = -Infinity;
    #snapSettleCb = null;
    #resizeObserver = null;
    #snapTimer = 0;
    #reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    #intersection;
    #visible = false;
    #onMotionPrefChange = () => {
      if (this.#visible) this.#startSparkles();
      if (this.#reducedMotion.matches) this.#stopConfetti();
    };

    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: block;
          -webkit-app-region: no-drag;
          overflow: clip;
          overflow-clip-margin: 12px;
          padding: 14px 4px 10px;
          user-select: none;
          -webkit-user-select: none;
          --blue: var(--dsw-alias-brand-primary, #0371DD);
          --ink-3: var(--dsw-alias-label-secondary);
          --track: color-mix(in srgb, var(--ink-3) 21%, transparent);
          --ease-out: cubic-bezier(0.32, 0.72, 0, 1);
          /* gently overdamped spring: single ~4% overshoot, no secondary oscillation */
          --spring: linear(0, 0.062 3.4%, 0.24 7.5%, 0.51 12.5%, 0.76 17.9%, 0.905 22.4%,
            0.997 27.2%, 1.038 32.4%, 1.05 37.4%, 1.044 42.7%, 1.028 49.2%,
            1.012 56.9%, 1.003 65.7%, 0.999 76%, 1);
        }
        .labels { position: relative; display: flex; justify-content: space-between; margin-top: 5px; }
        button {
          background: none; border: 0; padding: 0; min-height: 30px; min-width: 34px;
          font: inherit; color: var(--ink-3); cursor: pointer;
        }
        button:nth-child(2) { position: absolute; left: 50%; translate: -50% 0; }
        button { max-width:var(--label-width, none); overflow-wrap:anywhere; }
        button.selected { color: var(--blue); font-weight: 600; }
        button:hover { color: var(--dsw-alias-label-primary); }
        /* ---- slider ---- */
        .slider {
          -webkit-app-region: no-drag;
          position: relative;
          height: 38px;
          touch-action: pan-y;
          cursor: grab;
          outline: none;
        }
        .slider.is-dragging { cursor: grabbing; }
        /* Keep the final choice readable after release, even with reduced motion. */
        :host([data-bubbles]) { overflow-y:visible; overflow-x:clip; overflow-clip-margin:4px; }
        .bubble {
          display:none; position:absolute; z-index:3; bottom:calc(100% + 10px);
          width:max-content; max-width:100%; box-sizing:border-box; padding:7px 12px;
          color:var(--dsw-alias-bg-base); background:var(--dsw-alias-label-primary);
          border-radius:14px; font-size:13px; line-height:19px; overflow-wrap:anywhere;
          pointer-events:none; translate:calc(-1 * var(--tip)) 0;
        }
        .bubble::after {
          content:''; position:absolute; left:var(--tip); top:calc(100% - 1px); translate:-50% 0;
          border:7px solid transparent; border-top:9px solid var(--dsw-alias-label-primary);
        }
        .slider:is(.is-dragging,.is-adjusting,.is-lingering) .bubble:not(:empty) { display:block; }
        @media (prefers-reduced-motion:no-preference) {
          .bubble { animation:pop-in 130ms var(--ease-out); transform-origin:var(--tip) bottom; }
          @keyframes pop-in { from { opacity:0; transform:scale(.94); } }
        }
        .slider:focus-visible::after {
          content: "";
          position: absolute;
          inset: -4px;
          border-radius: 999px;
          border: 2px solid var(--blue);
          pointer-events: none;
        }
        .track {
          position: absolute;
          left: 0; right: 0;
          top: 50%;
          translate: 0 -50%;
          height: 28px;
          border-radius: 999px;
          background: var(--track);
          overflow: hidden;
        }
        .ticks {
          position: absolute;
          inset: 0;
          pointer-events: none;
        }
        .tick {
          position: absolute;
          top: 50%;
          width: 5px;
          height: 5px;
          border-radius: 999px;
          background: var(--ink-3);
          translate: -50% -50%;
        }
        .fill {
          position: absolute;
          left: 0; top: 0; bottom: 0;
          border-radius: 999px;
          background: var(--blue);
          overflow: hidden;
          width: 50%;
        }
        .fill::after {
          /* ultra gradient layer, crossfaded over the solid blue */
          content: "";
          position: absolute;
          inset: 0;
          background: linear-gradient(90deg, #2E61D4 0%, #A57BFD 65%, #8B73F3 100%);
          opacity: 0;
          transition: opacity 300ms var(--ease-out);
        }
        .slider.is-ultra .fill::after { opacity: 1; }
        .sparkles {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          z-index: 1;
        }
        /* celebration burst when reaching Ultra — overlays the slider, never intercepts input */
        .confetti {
          position: absolute;
          width: calc(100% + 64px);
          height: calc(100% + 80px);
          left: -32px;
          top: -40px;
          pointer-events: none;
          z-index: 3;
        }
        .knob {
          position: absolute;
          top: 50%;
          width: 34px;
          height: 34px;
          border-radius: 999px;
          background: #fff;
          translate: -50% -50%;
          left: 50%;
          box-shadow:
            0 0 0 0.5px rgba(26, 29, 33, 0.03),
            0 1px 2px rgba(26, 29, 33, 0.10),
            0 2px 6px rgba(26, 29, 33, 0.14);
          transition: scale 140ms var(--ease-out);
        }
        /* deeper drag shadow lives on a pseudo-element and crossfades via opacity —
           animating box-shadow itself repaints every frame while dragging */
        .knob::after {
          content: "";
          position: absolute;
          inset: 0;
          border-radius: 999px;
          box-shadow:
            0 2px 3px rgba(26, 29, 33, 0.10),
            0 4px 10px rgba(26, 29, 33, 0.14);
          opacity: 0;
          transition: opacity 140ms var(--ease-out);
        }
        .slider.is-snapping .fill { transition: width 380ms var(--spring); }
        .slider.is-snapping .knob { transition: left 380ms var(--spring), scale 140ms var(--ease-out); }
        .slider.is-dragging .knob { scale: 1.04; }
        .slider.is-dragging .knob::after { opacity: 1; }

        @media (prefers-reduced-motion: reduce) {
          *, *::before, *::after { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; }
        }
      </style>
          <div class="slider" role="slider" tabindex="0"
               aria-orientation="horizontal"
               aria-valuemin="0" aria-valuemax="2">
            <div class="track">
              <div class="ticks"></div>
              <div class="fill">
                <canvas class="sparkles" aria-hidden="true"></canvas>
              </div>
            </div>
            <div class="knob"></div>
            <div class="bubble" aria-hidden="true"></div>
            <canvas class="confetti" aria-hidden="true"></canvas>
          </div>
          <div class="labels"></div>
      `;
      const find = name => this.shadowRoot.querySelector('.' + name);
      this.$slider = find('slider');
      this.$track = find('track');
      this.$knob = find('knob');
      this.$bubble = find('bubble');
      this.#linger = bubbleLinger(this.$slider.classList);
      this.$fill = find('fill');
      this.$ticks = find('ticks');
      this.$canvas = find('sparkles');
      this.$confetti = find('confetti');
      this.$labels = find('labels').children;
      for (let i = 0; i <= LAST; i++) {
        const button = document.createElement('button');
        button.type = 'button';
        button.tabIndex = -1;
        button.addEventListener('click', () => {
          if (this.disabled || this.#dragging) return;
          this.$slider.focus({ preventScroll: true });
          this.#linger.show();
          this.#stopSnap();
          this.#commit(i, { snap: true });
        });
        find('labels').appendChild(button);
        const dot = document.createElement('div');
        dot.className = 'tick';
        this.$ticks.appendChild(dot);
      }
      // drag / click on slider (single active pointer; ignore extra touches)
      const endAdjustment = () => {
        if (!this.$slider.classList.contains('is-adjusting')) return;
        this.#linger.show();
        this.$slider.classList.remove('is-adjusting');
      };
      this.$slider.addEventListener('blur', endAdjustment);
      this.$slider.addEventListener('keyup', endAdjustment);
      this.$slider.addEventListener('pointerdown', (e) => {
        if (this.disabled || e.button !== 0 || this.#dragging) return;
        e.preventDefault();
        this.$slider.focus({ preventScroll: true }); // preventDefault suppresses default focus
        this.#dragging = true;
        this.$slider.classList.add('is-dragging');
        this.$slider.classList.remove('is-adjusting');
        this.#linger.clear();
        this.#stopTracking = followSliderPointer(this.$slider, e.pointerId, event => this.#dragTo(event), release);
        // cache geometry once per gesture — no per-move layout reads
        this.#dragGeom = { rect: this.$track.getBoundingClientRect(), ...this.#metrics() };
        this.#stopSnap();
        this.#dragTo(e);
      });
      const release = commit => {
        this.#dragging = false;
        this.#stopTracking = null;
        this.#dragGeom = null;
        this.#linger.show();
        this.$slider.classList.remove('is-dragging');
        this.dispatchEvent(new CustomEvent('pace-preview', { detail: null }));
        const pos = this.#dragPos ?? this.#index / LAST;
        this.#dragPos = null;
        if (!commit) {
          this.#renderState();
          return;
        }
        const target = Math.round(pos * LAST);
        const snap = Math.abs(pos - target / LAST) * this.#metrics().span > 2;
        this.#commit(target, { snap });
      };
      this.$slider.addEventListener('keydown', e => {
        if (this.disabled || this.#dragging) return;
        const i = this.#index;
        const next = { ArrowRight: i + 1, ArrowUp: i + 1, ArrowLeft: i - 1, ArrowDown: i - 1, Home: 0, End: LAST }[e.key];
        if (!Number.isInteger(next)) return;
        this.$slider.classList.add('is-adjusting');
        this.#linger.clear();
        e.preventDefault();
        this.#stopSnap();
        this.#commit(Math.max(0, Math.min(LAST, next)), { snap: false });
      });
    }

    connectedCallback() {
      this.#resizeObserver = new ResizeObserver(() => {
        this.#layoutSlider();
        this.#sizeCanvas();
        if (this.#reducedMotion.matches) this.#drawSparkles(performance.now(), true);
      });
      this.#resizeObserver.observe(this.$track);
      this.#intersection = new IntersectionObserver(([entry]) => {
        this.#visible = entry.isIntersecting && this.isConnected;
        if (this.#visible) this.#startSparkles();
        else cancelAnimationFrame(this.#raf);
      });
      this.#intersection.observe(this);
      this.#reducedMotion.addEventListener('change', this.#onMotionPrefChange);
    }

    disconnectedCallback() {
      this.#intersection.disconnect();
      this.#resizeObserver.disconnect();
      this.#reducedMotion.removeEventListener('change', this.#onMotionPrefChange);
      cancelAnimationFrame(this.#raf);
      this.#stopSnap();
      this.#stopConfetti();
      this.#dragging = false;
      this.#stopTracking?.();
      this.#dragGeom = this.#dragPos = this.#stopTracking = null;
      this.#linger.clear();
      this.$slider.classList.remove('is-dragging', 'is-adjusting');
    }

    configure({ index, labels, label, description, disabled, bubbles = labels }) {
      this.bubbles = bubbles;
      this.toggleAttribute('data-bubbles', !!bubbles);
      this.disabled = disabled;
      this.$slider.setAttribute('aria-disabled', String(disabled));
      this.$slider.setAttribute('aria-label', label);
      this.$slider.setAttribute('aria-description', description);
      labels.forEach((text, i) => { this.$labels[i].textContent = text; });
      const changed = index !== this.#index;
      this.#index = index;
      if (this.#dragging) return;
      if (changed) {
        this.#stopSnap();
        this.#beginSnap();
      }
      this.#renderState();
    }

    #metrics() {
      const w = this.$track.clientWidth;
      const K = 34;                 // knob diameter
      const min = K / 2;
      const max = w - K / 2;
      return { w, K, min, max, span: max - min };
    }

    #layoutSlider() {
      const { min, span } = this.#metrics();
      if (span <= 0) return;
      const dots = this.$ticks.children;
      for (let i = 0; i < dots.length; i++) {
        dots[i].style.left = (min + (i / LAST) * span) + 'px';
      }
      this.#positionKnob(this.#dragPos ?? this.#index / LAST);
    }

    #positionKnob(pos) {
      const { min, span, K } = this.#metrics();
      if (span <= 0) return;
      const cx = min + pos * span;
      this.$knob.style.left = cx + 'px';
      if (this.bubbles) {
        this.$bubble.style.left = cx + 'px';
        // Keep the tip on the knob even when the bubble reaches either edge.
        this.$bubble.style.setProperty('--tip', `calc(${pos * 100}% + ${min * (1 - 2 * pos)}px)`);
      }
      this.$fill.style.width = (cx + K / 2) + 'px';
    }

    // interrupt an in-flight snap without teleporting: freeze the knob/fill at
    // their current animated position, then drop the transition class
    #stopSnap() {
      if (this.$slider.classList.contains('is-snapping')) {
        this.$knob.style.left = getComputedStyle(this.$knob).left;
        this.$fill.style.width = getComputedStyle(this.$fill).width;
        this.$slider.classList.remove('is-snapping');
      }
      this.#snapSettleCb = null; // an interrupted snap forfeits its celebration
      clearTimeout(this.#snapTimer);
    }

    #dragTo(e) {
      // a snap started mid-drag (e.g. external value set) would make every move
      // retarget a spring transition — the knob would chase the finger; kill it
      if (this.$slider.classList.contains('is-snapping')) this.#stopSnap();
      const { rect, w, K } = this.#dragGeom ?? { rect: this.$track.getBoundingClientRect(), ...this.#metrics() };
      if (!rect.width || w <= K) return;
      // fraction along the track is scale-invariant (popover may be mid scale-transition)
      const frac = (e.clientX - rect.left) / rect.width;
      const pos = Math.min(1, Math.max(0, (frac * w - K / 2) / (w - K)));
      this.#dragPos = pos;
      this.#positionKnob(pos);
      // live preview: nearest stop drives labels/theme while dragging
      const nearest = Math.round(pos * LAST);
      if (nearest !== this.#preview) {
        this.#renderState(nearest);
        this.dispatchEvent(new CustomEvent('pace-preview', { detail: nearest }));
      }
    }

    #beginSnap() {
      const settle = this.#snapSettleCb;
      this.#snapSettleCb = null;
      if (this.#reducedMotion.matches) return;
      if (this.#dragging) return; // never animate under an active finger
      this.$slider.classList.add('is-snapping');
      const clear = () => {
        this.$slider.classList.remove('is-snapping');
        clearTimeout(this.#snapTimer);
        settle?.();
      };
      clearTimeout(this.#snapTimer);
      this.#snapTimer = setTimeout(clear, 380);
    }

    #commit(i, { snap }) {
      const changed = i !== this.#index;
      this.#index = i;
      if (snap) {
        if (i === LAST) this.#snapSettleCb = () => this.#fireConfetti();
        this.#beginSnap();
      }
      this.#renderState();
      if (changed) this.dispatchEvent(new CustomEvent('change', { detail: { index: i } }));
      if (!snap && i === LAST) this.#fireConfetti();
    }

    #renderState(i = this.#index) {
      this.#preview = i;
      if (this.bubbles) this.$bubble.textContent = this.bubbles[i];
      if (!this.#dragging) this.#positionKnob(i / LAST);
      this.$slider.classList.toggle('is-ultra', i === LAST);
      this.$slider.setAttribute('aria-valuenow', String(i));
      this.$slider.setAttribute('aria-valuetext', this.$labels[i].textContent);
      for (let j = 0; j <= LAST; j++) this.$labels[j].classList.toggle('selected', i === j);
    }

    /* ======================= confetti burst (Ultra) ======================= */

    #fireConfetti() {
      if (this.#reducedMotion.matches || !this.isConnected) return;
      const now = performance.now();
      if (now - this.#lastBurst < 350) return; // rapid re-entries shouldn't spam
      this.#lastBurst = now;

      // size the overlay lazily, once per burst (slider + margins for flight room)
      const MX = 32, MY = 40;
      const sw = this.$slider.offsetWidth, sh = this.$slider.offsetHeight;
      if (!sw) return;
      const dpr = Math.min(2, devicePixelRatio || 1);
      const w = sw + MX * 2, h = sh + MY * 2;
      if (!this.#confettiBox || this.#confettiBox.w !== w || this.#confettiBox.h !== h || this.#confettiBox.dpr !== dpr) {
        this.$confetti.width = w * dpr;
        this.$confetti.height = h * dpr;
        this.#confettiBox = { w, h, dpr };
      }

      // computed style = the knob's live on-screen position (style.left is only
      // the transition target while a snap spring is in flight)
      const cx = (parseFloat(getComputedStyle(this.$knob).left) || sw / 2) + MX;
      const cy = sh / 2 + MY;
      // reference look (34.mp4 f_128-f_135): a ring of chunky, evenly-sized
      // lavender beads pops from the knob's rim and dissolves within ~0.2s,
      // fading from the very first frame — no gravity, no rects
      const COLORS = ['#C9B0F0', '#BFA5F2', '#D4C3F7', '#B79EF5'];
      const R = 17; // knob radius — dots spawn on the rim, not at the center
      const N = 14;
      for (let i = 0; i < N; i++) {
        const ang = (i / N) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
        const sp = 105 + Math.random() * 45;
        this.#confettiParts.push({
          x: cx + Math.cos(ang) * R,
          y: cy + Math.sin(ang) * R,
          vx: Math.cos(ang) * sp,
          vy: Math.sin(ang) * sp - 25,
          size: 4.5 + Math.random() * 1,
          life: 0,
          ttl: 0.2 + Math.random() * 0.08,
          color: COLORS[i % COLORS.length],
        });
      }
      if (!this.#confettiRaf) {
        this.#confettiLast = now;
        this.#confettiRaf = requestAnimationFrame(this.#confettiTick);
      }
      // settle-time micro-pulse on the knob; skipped mid-drag (finger owns the knob)
      if (!this.#dragging && this.$knob.animate) {
        this.$knob.animate(
          [{ scale: '1' }, { scale: '1.05' }, { scale: '1' }],
          { duration: 180, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' }
        );
      }
    }

    #confettiTick = (t) => {
      // dt-based with a clamp: uneven frame pacing must never teleport particles
      const dt = Math.min(0.032, Math.max(0, (t - this.#confettiLast) / 1000));
      this.#confettiLast = t;
      const box = this.#confettiBox;
      const ctx = this.$confetti.getContext('2d');
      if (!box) { this.#confettiRaf = 0; return; }
      ctx.setTransform(box.dpr, 0, 0, box.dpr, 0, 0);
      ctx.clearRect(0, 0, box.w, box.h);

      this.#confettiParts = this.#confettiParts.filter((p) => {
        p.life += dt;
        if (p.life >= p.ttl) return false;
        const damp = Math.exp(-6 * dt); // frame-rate-independent decay: pop, then hang
        p.vx *= damp;
        p.vy = p.vy * damp - 20 * dt;   // slight upward lift, no gravity
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        const k = p.life / p.ttl;
        ctx.globalAlpha = Math.pow(1 - k, 1.5); // dissolving from the first frame, ease-out
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size / 2, 0, Math.PI * 2);
        ctx.fill();
        return true;
      });
      ctx.globalAlpha = 1;

      if (this.#confettiParts.length) {
        this.#confettiRaf = requestAnimationFrame(this.#confettiTick);
      } else {
        this.#confettiRaf = 0;
        ctx.clearRect(0, 0, box.w, box.h);
      }
    };

    #stopConfetti() {
      cancelAnimationFrame(this.#confettiRaf);
      this.#confettiRaf = 0;
      this.#confettiParts = [];
      if (this.#confettiBox) {
        const ctx = this.$confetti.getContext('2d');
        ctx.setTransform(this.#confettiBox.dpr, 0, 0, this.#confettiBox.dpr, 0, 0);
        ctx.clearRect(0, 0, this.#confettiBox.w, this.#confettiBox.h);
      }
    }

    /* ======================= sparkles (Canvas 2D) ======================= */

    #sizeCanvas() {
      const dpr = Math.min(2, devicePixelRatio || 1);
      const w = this.$track.clientWidth;
      const h = this.$track.clientHeight;
      if (!w || !h) return;
      const b = this.#sparkBox;
      if (b && b.w === w && b.h === h && b.dpr === dpr) return; // no-op: keep bitmap & particles
      this.$canvas.width = w * dpr;
      this.$canvas.height = h * dpr;
      this.$canvas.style.width = w + 'px';
      this.$canvas.style.height = h + 'px';
      this.#sparkBox = { w, h, dpr };
      this.#seedParticles(w, h);
    }

    #seedParticles(w, h) {
      // seed across the FULL track so particles already exist where the fill expands to.
      // reference behavior (34.mp4): a sparse field of soft dots streams leftward at a
      // constant fast pace — an energy flow through the bar — pure horizontal motion
      // plus an in-place twinkle. speeds scaled to this track's proportions.
      const count = Math.max(6, Math.round(w / 24));
      this.#particles = Array.from({ length: count }, () => ({
        x: Math.random() * w,
        y: 4 + Math.random() * (h - 8),
        r: 0.8 + Math.random() * 0.9,
        phase: Math.random() * Math.PI * 2,
        twinkle: 2.5 + Math.random() * 4.5,     // several visible pops per bar transit
        flow: 85 + Math.random() * 50,          // leftward stream speed, px/s
      }));
    }

    #startSparkles() {
      cancelAnimationFrame(this.#raf);
      this.#raf = 0;
      if (this.#reducedMotion.matches) {
        this.#drawSparkles(performance.now(), true);
        return;
      }
      this.#sparkLast = performance.now();
      const loop = (t) => {
        this.#drawSparkles(t);
        this.#raf = requestAnimationFrame(loop);
      };
      this.#raf = requestAnimationFrame(loop);
    }

    #drawSparkles(t, staticFrame = false) {
      if (!this.#sparkBox) return;
      const ctx = this.$canvas.getContext('2d');
      const { w, h, dpr } = this.#sparkBox; // sizing-time dpr, matches the backing store
      // dt-based with a clamp: uneven frame pacing must never teleport the stream
      const dt = staticFrame ? 0 : Math.min(0.032, Math.max(0, (t - this.#sparkLast) / 1000));
      this.#sparkLast = t;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#fff';
      const sec = t / 1000;
      for (const p of this.#particles) {
        // constant leftward stream; wrap around to the right edge
        p.x -= p.flow * dt;
        if (p.x < -3) p.x += w + 6;
        // squared sine: mostly invisible with brief bright "pops"; static frame
        // uses each particle's phase for varied (not uniform) brightness
        const s = 0.5 + 0.5 * Math.sin(staticFrame ? p.phase * 3 : sec * p.twinkle + p.phase);
        ctx.globalAlpha = 0.06 + 0.74 * s * s;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  };
}

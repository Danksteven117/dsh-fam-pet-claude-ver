(() => {
  // assets/src/shared/protocol.js
  var URL_PREFIX = "/dsh-fam";
  var STATE_PATH = URL_PREFIX + "/state";
  var CONFIG_PATH = URL_PREFIX + "/config";
  var PING_PATH = URL_PREFIX + "/ping";
  var SIZE_MIN = 0.5;
  var SIZE_MAX = 2.2;
  var OPACITY_MIN = 0.25;
  var BUBBLE_SCALE_MIN = 50;
  var BUBBLE_SCALE_MAX = 200;
  var BUBBLE_SCALE_BASE = 100;
  var SNAP_STRENGTH_MIN = 0;
  var SNAP_STRENGTH_MAX = 200;
  var DRUNK_K_DEFAULT = 2e7;
  var DRUNK_K_MIN = 2e5;
  var DRUNK_K_MAX = 1e8;
  var DRUNK_STAGES = [
    { id: "sober", at: 0, label: "\u6E05\u9192", en: "Sober" },
    { id: "tipsy", at: 15, label: "\u5FAE\u91BA", en: "Tipsy" },
    { id: "drunk", at: 30, label: "\u4E0A\u5934", en: "Drunk" },
    { id: "wasted", at: 61, label: "\u70C2\u9189", en: "Wasted" },
    { id: "blackout", at: 80, label: "\u72C2\u9189", en: "Unhinged" }
  ];
  function drunkStage(percent) {
    const p = Number(percent) || 0;
    let stage = DRUNK_STAGES[0];
    for (const item of DRUNK_STAGES) {
      if (p >= item.at) stage = item;
    }
    return stage;
  }
  function drunkLevel(percent) {
    const p = Number(percent) || 0;
    if (p >= DRUNK_STAGES[4].at) return 4;
    if (p >= DRUNK_STAGES[3].at) return 3;
    if (p >= DRUNK_STAGES[2].at) return 2;
    if (p >= DRUNK_STAGES[1].at) return 1;
    return 0;
  }
  var LOW_THRESHOLD_DEFAULT = 10;
  var IDLE_CHATTER_MINUTES_DEFAULT = 12;
  var IDLE_CHATTER_CHANCE_DEFAULT = 0.5;
  var DIALOGUE_KEYS = [
    "idle",
    "think",
    "happy",
    "sad",
    "drunk",
    "lowBalance",
    "credited",
    "peakTime",
    "valleyTime",
    "turnEnd",
    "turnInterrupted",
    "error",
    "compaction",
    "toolSuccess",
    "toolFail",
    "interact",
    "interactSober",
    "interactTipsy",
    "interactDrunk",
    "interactWasted",
    "blackout"
  ];
  function normalizeDialogues(raw) {
    const out = {};
    if (!raw || typeof raw !== "object") return out;
    for (const key of DIALOGUE_KEYS) {
      const list = raw[key];
      if (!Array.isArray(list)) continue;
      const rows = list.map((item) => String(item == null ? "" : item).trim()).filter(Boolean).slice(0, 40).map((item) => item.slice(0, 200));
      if (rows.length) out[key] = rows;
    }
    return out;
  }
  var SETTINGS_DEFAULTS = Object.freeze({
    // —— 落盘在宿主（$DSH_HOME/.dshfam.json）——
    lowThreshold: LOW_THRESHOLD_DEFAULT,
    drunkK: DRUNK_K_DEFAULT,
    idleChatterMinutes: IDLE_CHATTER_MINUTES_DEFAULT,
    idleChatterChance: IDLE_CHATTER_CHANCE_DEFAULT,
    dialogues: {},
    // —— 只在本机 localStorage（这两项宿主也存一份，方便设置页展示）——
    mirror: "auto",
    size: 1,
    bubble: true,
    bubbleTitle: true,
    bubbleUsage: true,
    bubbleDwell: 0,
    bubblePersist: false,
    topmost: true,
    scoot: true,
    bubbleScale: BUBBLE_SCALE_BASE,
    snapStrength: SNAP_STRENGTH_MAX,
    opacity: 1,
    sound: true,
    volume: 0.6
  });
  function normalizeSettings(raw, base) {
    const out = { ...base || SETTINGS_DEFAULTS };
    if (!raw || typeof raw !== "object") return out;
    if (raw.mirror === "auto" || raw.mirror === "always" || raw.mirror === "never") out.mirror = raw.mirror;
    const size = Number(raw.size);
    if (Number.isFinite(size)) out.size = Math.min(SIZE_MAX, Math.max(SIZE_MIN, size));
    if (typeof raw.bubble === "boolean") out.bubble = raw.bubble;
    for (const key of ["bubbleTitle", "bubbleUsage", "bubblePersist", "topmost", "scoot"]) {
      if (typeof raw[key] === "boolean") out[key] = raw[key];
    }
    const bubbleDwell = Number(raw.bubbleDwell);
    if (Number.isFinite(bubbleDwell)) out.bubbleDwell = Math.min(60, Math.max(0, bubbleDwell));
    const bubbleScale = Number(raw.bubbleScale);
    if (Number.isFinite(bubbleScale)) {
      out.bubbleScale = Math.min(BUBBLE_SCALE_MAX, Math.max(BUBBLE_SCALE_MIN, bubbleScale));
    }
    const snapStrength = Number(raw.snapStrength);
    if (Number.isFinite(snapStrength)) {
      out.snapStrength = Math.min(SNAP_STRENGTH_MAX, Math.max(SNAP_STRENGTH_MIN, snapStrength));
    }
    const opacity = Number(raw.opacity);
    if (Number.isFinite(opacity)) out.opacity = Math.min(1, Math.max(OPACITY_MIN, opacity));
    if (typeof raw.sound === "boolean") out.sound = raw.sound;
    const volume = Number(raw.volume);
    if (Number.isFinite(volume)) out.volume = Math.min(1, Math.max(0, volume));
    const lowThreshold = Number(raw.lowThreshold);
    if (Number.isFinite(lowThreshold)) out.lowThreshold = Math.min(1e6, Math.max(0, lowThreshold));
    const drunkK = Number(raw.drunkK);
    if (Number.isFinite(drunkK)) out.drunkK = Math.min(DRUNK_K_MAX, Math.max(DRUNK_K_MIN, drunkK));
    const idleChatterMinutes = Number(raw.idleChatterMinutes);
    if (Number.isFinite(idleChatterMinutes)) out.idleChatterMinutes = Math.min(1440, Math.max(0, idleChatterMinutes));
    const idleChatterChance = Number(raw.idleChatterChance);
    if (Number.isFinite(idleChatterChance)) out.idleChatterChance = Math.min(1, Math.max(0, idleChatterChance));
    if (raw.dialogues && typeof raw.dialogues === "object") {
      out.dialogues = { ...normalizeDialogues(out.dialogues), ...normalizeDialogues(raw.dialogues) };
      for (const key of DIALOGUE_KEYS) {
        if (Array.isArray(raw.dialogues[key]) && !raw.dialogues[key].length) delete out.dialogues[key];
      }
    }
    return out;
  }
  function formatMoney(value, currency) {
    const n = Number(value);
    if (!Number.isFinite(n)) return "\u2014";
    const sign = n < 0 ? "-" : "";
    const abs = Math.abs(n);
    const unit = currency === "USD" ? "$" : "\xA5";
    if (abs >= 100) return sign + unit + abs.toFixed(1);
    if (abs >= 0.1) return sign + unit + abs.toFixed(2);
    return sign + unit + abs.toFixed(3);
  }

  // assets/src/core/env.js
  var STATE_URL = STATE_PATH;
  var CONFIG_URL = CONFIG_PATH;
  var ASSET_BASE = URL_PREFIX + "/assets/pet/";
  var BASE_WIDTH = 236;
  var DRAG_THRESHOLD_SQ = 9;
  var STARTUP_DELAY = 1600;
  var TAG = "[fam-pet]";
  function log(...args) {
    try {
      console.debug(TAG, ...args);
    } catch (err) {
    }
  }
  function warn(...args) {
    try {
      console.warn(TAG, ...args);
    } catch (err) {
    }
  }
  function pick(list, rand) {
    if (!Array.isArray(list) || list.length === 0) return null;
    const r = rand || Math.random;
    return list[Math.floor(r() * list.length) % list.length];
  }
  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }

  // assets/src/core/settings.js
  var KEY = "dshfam-settings";
  var POS_KEY = "dshfam-pos";
  var SEEN_KEY = "dshfam-seen";
  var settings = { ...SETTINGS_DEFAULTS };
  function loadSettings() {
    try {
      const raw = window.localStorage.getItem(KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      Object.assign(settings, normalizeSettings(parsed, settings));
    } catch (err) {
      warn("\u8BFB\u53D6\u672C\u673A\u8BBE\u7F6E\u5931\u8D25", err);
    }
  }
  function saveSettings() {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(settings));
    } catch (err) {
      warn("\u4FDD\u5B58\u672C\u673A\u8BBE\u7F6E\u5931\u8D25", err);
    }
  }
  function loadPos() {
    try {
      const raw = window.localStorage.getItem(POS_KEY);
      if (!raw) return null;
      const p = JSON.parse(raw);
      if (!p || !Number.isFinite(Number(p.x)) || !Number.isFinite(Number(p.y))) return null;
      const anchor = p.anchor && typeof p.anchor === "object" ? {
        h: p.anchor.h === "left" || p.anchor.h === "right" ? p.anchor.h : null,
        v: p.anchor.v === "top" || p.anchor.v === "bottom" ? p.anchor.v : null
      } : null;
      return {
        x: Number(p.x),
        y: Number(p.y),
        flipped: !!p.flipped,
        anchor,
        rx: Number.isFinite(Number(p.rx)) ? Number(p.rx) : null,
        ry: Number.isFinite(Number(p.ry)) ? Number(p.ry) : null
      };
    } catch (err) {
      return null;
    }
  }
  function savePos(pos) {
    try {
      window.localStorage.setItem(POS_KEY, JSON.stringify(pos));
    } catch (err) {
    }
  }
  function loadSeen() {
    try {
      const raw = window.localStorage.getItem(SEEN_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (err) {
      return {};
    }
  }
  function saveSeen(seen) {
    try {
      window.localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
    } catch (err) {
    }
  }

  // assets/src/core/position.js
  function normalizeAnchor(raw) {
    if (!raw || typeof raw !== "object") return null;
    const h = raw.h === "left" || raw.h === "right" ? raw.h : null;
    const v = raw.v === "top" || raw.v === "bottom" ? raw.v : null;
    return { h, v };
  }
  function edgesOf(vp, b, margin) {
    const m = Math.max(0, Number(margin) || 0);
    const w = Math.max(1, Number(vp && vp.w) || 1);
    const h = Math.max(1, Number(vp && vp.h) || 1);
    const bw = Math.max(1, Number(b && b.w) || 1);
    const bh = Math.max(1, Number(b && b.h) || 1);
    const left = w >= bw + m * 2 ? m : Math.max(0, Math.round((w - bw) / 2));
    const right = w >= bw + m * 2 ? w - bw - m : left;
    const top = 0;
    const bottom = Math.max(0, h - bh);
    return {
      left,
      right,
      top,
      bottom,
      spanX: Math.max(0, right - left),
      spanY: Math.max(0, bottom - top)
    };
  }
  function defaultAnchoredPos(vp, b, margin) {
    const e = edgesOf(vp, b, margin);
    return {
      x: e.right,
      y: e.bottom,
      anchor: { h: "right", v: "bottom" },
      rx: 1,
      ry: 1
    };
  }
  function snapPosition(rawX, rawY, vp, b, snapStrength, margin) {
    const e = edgesOf(vp, b, margin);
    const zone = clamp((Number(snapStrength) || 0) / 100 * 0.25, 0, 0.45);
    let x = Number.isFinite(Number(rawX)) ? Number(rawX) : e.right;
    let y = Number.isFinite(Number(rawY)) ? Number(rawY) : e.bottom;
    let h = null;
    let v = null;
    if (zone > 0) {
      if (x <= e.left + e.spanX * zone) {
        h = "left";
        x = e.left;
      } else if (x >= e.right - e.spanX * zone) {
        h = "right";
        x = e.right;
      }
      if (y >= e.bottom - e.spanY * zone) {
        v = "bottom";
        y = e.bottom;
      } else if (y <= e.top + e.spanY * zone) {
        v = "top";
        y = e.top;
      }
    }
    x = clamp(x, e.left, e.right);
    y = clamp(y, e.top, e.bottom);
    return {
      x,
      y,
      anchor: { h, v },
      rx: e.spanX > 0 ? clamp((x - e.left) / e.spanX, 0, 1) : h === "left" ? 0 : 1,
      ry: e.spanY > 0 ? clamp((y - e.top) / e.spanY, 0, 1) : v === "top" ? 0 : 1
    };
  }
  function resolveAnchoredPos(saved, vp, b, snapStrength, margin) {
    if (!saved || typeof saved !== "object") return defaultAnchoredPos(vp, b, margin);
    const anchor = normalizeAnchor(saved.anchor);
    if (!anchor) {
      return snapPosition(saved.x, saved.y, vp, b, snapStrength, margin);
    }
    const e = edgesOf(vp, b, margin);
    let x;
    if (anchor.h === "left") {
      x = e.left;
    } else if (anchor.h === "right") {
      x = e.right;
    } else if (Number.isFinite(Number(saved.rx))) {
      x = e.left + clamp(Number(saved.rx), 0, 1) * e.spanX;
    } else {
      x = clamp(Number(saved.x) || e.right, e.left, e.right);
    }
    let y;
    if (anchor.v === "top") {
      y = e.top;
    } else if (anchor.v === "bottom") {
      y = e.bottom;
    } else if (Number.isFinite(Number(saved.ry))) {
      y = e.top + clamp(Number(saved.ry), 0, 1) * e.spanY;
    } else {
      y = clamp(Number(saved.y) || e.bottom, e.top, e.bottom);
    }
    x = clamp(x, e.left, e.right);
    y = clamp(y, e.top, e.bottom);
    return {
      x,
      y,
      anchor,
      rx: e.spanX > 0 ? clamp((x - e.left) / e.spanX, 0, 1) : anchor.h === "left" ? 0 : 1,
      ry: e.spanY > 0 ? clamp((y - e.top) / e.spanY, 0, 1) : anchor.v === "top" ? 0 : 1
    };
  }

  // assets/src/core/scoot.js
  function createScoot(deltaX) {
    const duration = Math.round(clamp(Math.abs(deltaX) * 2.8, 2200, 4200));
    const pulses = Math.max(5, Math.round(duration / 460));
    const dir = deltaX >= 0 ? 1 : -1;
    function frame(elapsed) {
      const u = clamp(elapsed / duration, 0, 1);
      const env2 = Math.sin(Math.PI * u);
      const ph = 2 * Math.PI * pulses * u;
      const squish = Math.sin(ph) * env2;
      const progress = clamp(u - 0.38 * squish / (2 * Math.PI * pulses), 0, 1);
      const sx = -dir * (1 + 0.055 * squish);
      const sy = 1 - 0.065 * squish;
      const rot = 2.8 * Math.cos(ph) * env2 * dir;
      const bobY = -3.5 * Math.max(0, -squish);
      const transform = "translateY(" + bobY.toFixed(1) + "px) rotate(" + rot.toFixed(2) + "deg) scale(" + sx.toFixed(3) + "," + sy.toFixed(3) + ")";
      return { progress, transform, done: u === 1 };
    }
    return { duration, frame };
  }

  // assets/src/render/hit-test.js
  var COLS = 64;
  function buildHitMask(url) {
    return new Promise(function(resolve) {
      const img = new Image();
      img.decoding = "async";
      img.onload = function() {
        try {
          const cols = COLS;
          const rows = Math.max(8, Math.round(cols * (img.naturalHeight / Math.max(1, img.naturalWidth))));
          const canvas = document.createElement("canvas");
          canvas.width = cols;
          canvas.height = rows;
          const ctx2 = canvas.getContext("2d", { willReadFrequently: true });
          ctx2.clearRect(0, 0, cols, rows);
          ctx2.drawImage(img, 0, 0, cols, rows);
          const data = ctx2.getImageData(0, 0, cols, rows).data;
          let mask = new Uint8Array(cols * rows);
          for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4 + 3] > 40 ? 1 : 0;
          const grown = new Uint8Array(mask);
          for (let y = 0; y < rows; y++) {
            for (let x = 0; x < cols; x++) {
              if (!mask[y * cols + x]) continue;
              if (x > 0) grown[y * cols + x - 1] = 1;
              if (x < cols - 1) grown[y * cols + x + 1] = 1;
              if (y > 0) grown[(y - 1) * cols + x] = 1;
              if (y < rows - 1) grown[(y + 1) * cols + x] = 1;
            }
          }
          mask = grown;
          let count = 0;
          for (let i = 0; i < mask.length; i++) count += mask[i];
          resolve({
            cols,
            rows,
            coverage: count / mask.length,
            hit: function(nx, ny) {
              if (!(nx >= 0 && nx <= 1 && ny >= 0 && ny <= 1)) return false;
              const x = Math.min(cols - 1, Math.floor(nx * cols));
              const y = Math.min(rows - 1, Math.floor(ny * rows));
              return mask[y * cols + x] === 1;
            }
          });
        } catch (err) {
          warn("\u547D\u4E2D\u533A\u6784\u5EFA\u5931\u8D25\uFF0C\u9000\u5316\u6574\u5757\u77E9\u5F62", err);
          resolve(rectMask());
        }
      };
      img.onerror = function() {
        warn("\u547D\u4E2D\u533A\u7D20\u6750\u7F3A\u5931\uFF0C\u9000\u5316\u6574\u5757\u77E9\u5F62\uFF1A" + url);
        resolve(rectMask());
      };
      img.src = url;
    });
  }
  function rectMask() {
    return { cols: 1, rows: 1, coverage: 1, hit: function() {
      return true;
    } };
  }

  // assets/src/pet/player.js
  var FADE_MS = 110;
  var READY_TIMEOUT_MS = 900;
  function createPlayer(opts) {
    const stage = opts.stage;
    const manifest = opts.manifest;
    const baseUrl = opts.baseUrl;
    const version = opts.version || "1";
    const onEnd = opts.onEnd || function() {
    };
    const onFail = opts.onFail || function() {
    };
    const posterUrl = baseUrl + (manifest.poster || "poster.png") + "?v=" + version;
    let poster = null;
    let failed = false;
    function makeVideo() {
      const v = document.createElement("video");
      v.muted = true;
      v.loop = false;
      v.autoplay = false;
      v.playsInline = true;
      v.setAttribute("playsinline", "");
      v.setAttribute("muted", "");
      v.setAttribute("disablepictureinpicture", "");
      v.draggable = false;
      v.style.cssText = [
        "position:absolute",
        "left:0",
        "top:0",
        "width:100%",
        "height:100%",
        "object-fit:contain",
        "opacity:0",
        "transition:opacity " + FADE_MS + "ms linear",
        "pointer-events:none",
        "user-select:none",
        "background:transparent",
        "will-change:opacity"
      ].join(";");
      v.addEventListener("error", function() {
        if (failed) return;
        failed = true;
        warn("\u89D2\u8272\u52A8\u753B\u52A0\u8F7D\u5931\u8D25\uFF0C\u56DE\u843D\u5230\u9759\u6001\u6D77\u62A5", v.currentSrc || v.src);
        if (poster) poster.style.opacity = "1";
        onFail(v.currentSrc || v.src);
      });
      return v;
    }
    poster = document.createElement("img");
    poster.alt = "";
    poster.draggable = false;
    poster.src = posterUrl;
    poster.style.cssText = [
      "position:absolute",
      "left:0",
      "top:0",
      "width:100%",
      "height:100%",
      "object-fit:contain",
      "opacity:1",
      "pointer-events:none",
      "user-select:none",
      "transition:opacity .2s linear"
    ].join(";");
    poster.addEventListener("error", function() {
      warn("\u9759\u6001\u6D77\u62A5\u7F3A\u5931", posterUrl);
    });
    stage.appendChild(poster);
    const videos = [makeVideo(), makeVideo()];
    for (const v of videos) stage.appendChild(v);
    let front = 0;
    let currentName = null;
    let currentLoop = false;
    let paused = false;
    let pending = null;
    function urlOf(clip) {
      return baseUrl + clip.file + "?v=" + version;
    }
    function show() {
      if (!poster) return;
      poster.style.opacity = "0";
    }
    function cancelPending() {
      if (!pending) return;
      const p = pending;
      p.cancelled = true;
      pending = null;
      if (p.timer) clearTimeout(p.timer);
      try {
        p.incoming.removeEventListener("loadeddata", p.onReady);
      } catch (err) {
      }
      try {
        p.incoming.removeEventListener("canplay", p.onReady);
      } catch (err) {
      }
    }
    function play(name, options) {
      const clip = manifest.clips[name];
      if (!clip) {
        warn("\u672A\u77E5\u52A8\u4F5C " + name);
        return false;
      }
      const loop = options && options.loop !== void 0 ? options.loop : clip.loop;
      if (pending && pending.name === name) {
        if (!loop) {
          try {
            pending.incoming.currentTime = 0;
          } catch (err) {
          }
          const again = pending.incoming.play();
          if (again && again.catch) again.catch(function() {
          });
          pending.loop = false;
          currentLoop = false;
        }
        return true;
      }
      if (name === currentName) {
        if (!loop) {
          const v = videos[front];
          try {
            v.currentTime = 0;
          } catch (err) {
          }
          currentLoop = false;
          const p = v.play();
          if (p && p.catch) p.catch(function() {
          });
          return true;
        }
        return false;
      }
      cancelPending();
      const back = 1 - front;
      const incoming = videos[back];
      const outgoing = videos[front];
      currentName = name;
      currentLoop = !!loop;
      incoming.loop = !!loop;
      incoming.__clip = name;
      incoming.__loop = !!loop;
      incoming.src = urlOf(clip);
      try {
        incoming.currentTime = 0;
      } catch (err) {
      }
      const starting = incoming.play();
      if (starting && starting.catch) {
        starting.catch(function(err) {
          const n = String(err && err.name || "");
          if (n === "AbortError") return;
          warn("\u64AD\u653E\u88AB\u62D2\uFF1A" + n + " " + String(err && err.message || err));
        });
      }
      const item = { name, loop: !!loop, incoming, cancelled: false, timer: 0, onReady: null };
      item.onReady = function() {
        if (item.cancelled || pending !== item) return;
        pending = null;
        if (item.timer) clearTimeout(item.timer);
        incoming.removeEventListener("loadeddata", item.onReady);
        incoming.removeEventListener("canplay", item.onReady);
        incoming.style.opacity = "1";
        outgoing.style.opacity = "0";
        const old = outgoing;
        setTimeout(function() {
          if (old !== videos[front]) {
            try {
              old.pause();
            } catch (err) {
            }
          }
        }, FADE_MS + 40);
        front = back;
        show();
      };
      pending = item;
      incoming.addEventListener("loadeddata", item.onReady);
      incoming.addEventListener("canplay", item.onReady);
      if (starting && typeof starting.then === "function") {
        starting.then(function() {
          if (!item.cancelled) item.onReady();
        }, function() {
        });
      }
      item.timer = setTimeout(function() {
        item.timer = 0;
        if (!item.cancelled && pending === item) item.onReady();
      }, READY_TIMEOUT_MS);
      log("\u52A8\u4F5C \u2192 " + name + (loop ? "\uFF08\u5FAA\u73AF\uFF09" : ""));
      return true;
    }
    for (const v of videos) {
      v.addEventListener("ended", function() {
        if (v !== videos[front]) return;
        if (v.__loop) return;
        onEnd(v.__clip || currentName);
      });
    }
    function setRate(rate) {
      for (const v of videos) {
        try {
          v.playbackRate = rate;
        } catch (err) {
        }
      }
    }
    function pause() {
      paused = true;
      for (const v of videos) {
        try {
          v.pause();
        } catch (err) {
        }
      }
    }
    function resume() {
      paused = false;
      if (pending) {
        const p2 = pending.incoming.play();
        if (p2 && p2.catch) p2.catch(function() {
        });
        return;
      }
      if (!currentName) return;
      const v = videos[front];
      const p = v.play();
      if (p && p.catch) p.catch(function() {
      });
    }
    function dispose() {
      cancelPending();
      for (const v of videos) {
        try {
          v.pause();
          v.removeAttribute("src");
          v.load();
        } catch (err) {
        }
        if (v.parentNode) v.parentNode.removeChild(v);
      }
      if (poster && poster.parentNode) poster.parentNode.removeChild(poster);
    }
    return {
      play,
      pause,
      resume,
      setRate,
      dispose,
      get name() {
        return currentName;
      },
      get isPaused() {
        return paused;
      },
      get isLooping() {
        return currentLoop;
      },
      get video() {
        return videos[front];
      }
    };
  }

  // assets/src/pet/machine.js
  var PRIORITY = {
    compaction: 110,
    puke: 100,
    interrupt: 85,
    victory: 80,
    cheer: 70,
    drink: 60,
    interact: 55,
    bow: 50
  };
  var COOLDOWN = {
    compaction: 4e3,
    puke: 14e3,
    interrupt: 6e3,
    victory: 1e4,
    cheer: 9e3,
    drink: 5500,
    interact: 1400,
    bow: 3e3
  };
  var OVERLAY_POOLS = {
    // 上下文压缩：固定在 Puke_01 (puke) 与 Puke_02 (puke_b) 之间随机
    compaction: [
      ["puke", "puke_b"],
      ["puke", "puke_b"],
      ["puke", "puke_b"],
      ["puke", "puke_b"],
      ["puke", "puke_b"]
    ],
    bow: [
      ["bow"],
      ["bow"],
      ["proposal_b", "bow"],
      ["proposal_b", "cheer_b"],
      ["cheer_c1", "proposal_c"]
    ],
    interact: [
      ["proposal_a", "accepted_a"],
      ["proposal_b", "accepted_b"],
      ["victory", "accepted_b", "proposal_b"],
      ["proposal_c", "accepted_c", "victory_c"],
      ["proposal_c", "accepted_c", "cheer_c1", "victory_c"]
    ],
    drink: [
      ["drink"],
      ["drink_a2", "drink"],
      ["drink_b1", "drink_b2"],
      ["drink_b2", "drink_c1"],
      ["drink_c2", "drink_c1"]
    ],
    cheer: [
      ["cheer"],
      ["cheer"],
      ["cheer_b"],
      ["cheer_c2", "cheer_b"],
      ["cheer_c1", "cheer_c2"]
    ],
    victory: [
      ["accepted_a"],
      ["accepted_b", "victory"],
      ["victory", "accepted_b"],
      ["victory_c", "accepted_c"],
      ["victory_c", "accepted_c"]
    ],
    interrupt: [
      ["cower_a"],
      ["cower_a"],
      ["cower_b"],
      ["puke_hold", "cower_b"],
      ["puke_b", "puke_hold"]
    ],
    puke: [
      ["puke", "puke_hold"],
      ["puke_hold", "puke"],
      ["puke_b", "puke"],
      ["puke_c", "puke_b"],
      ["puke_soul", "puke_c"]
    ]
  };
  function clampLevel(level) {
    const n = Number(level) || 0;
    return n < 0 ? 0 : n > 4 ? 4 : Math.floor(n);
  }
  function idleClipForContext(percent) {
    const p = Number(percent);
    if (!Number.isFinite(p) || p < 30) return "lean";
    if (p <= 60) return "idle_b2";
    return "idle_c3";
  }
  function pickActiveSessionId(snapshot) {
    const ids = snapshot && snapshot.ids || [];
    const byId = snapshot && snapshot.byId || {};
    const rows = [];
    for (const id of ids) {
      const row = byId[id];
      if (row) rows.push(row);
    }
    const shown = rows.find(function(row) {
      return !!(row.retainedBy && Number(row.retainedBy.mainView) > 0);
    });
    if (shown) return String(shown.id);
    const mains = rows.filter(function(row) {
      return !row.parentSessionId;
    });
    const pool = mains.length ? mains : rows;
    for (const row of pool) if (row.running) return String(row.id);
    let best = null;
    let bestAt = -1;
    for (const row of pool) {
      const at = Number(row.updatedAt) || 0;
      if (at > bestAt) {
        bestAt = at;
        best = row.id;
      }
    }
    return best === null ? null : String(best);
  }
  function createMachine(opts) {
    const player = opts.player;
    const manifest = opts.manifest;
    const getDrunkLevel = opts.getDrunkLevel || function() {
      return 0;
    };
    const getContextPercent = opts.getContextPercent || function() {
      return null;
    };
    const rand = opts.rand || Math.random;
    const baseSwitchMinMs = Math.max(0, Number(opts.baseSwitchMinMs) || 0);
    let base = "idle";
    let baseTimer = 0;
    let pendingClip = null;
    let lastBaseClip = null;
    let lastBaseClipAt = 0;
    let overlay = null;
    let overlayTimer = 0;
    let queue = [];
    let lastFired = /* @__PURE__ */ Object.create(null);
    let disposed = false;
    function clearOverlayTimer() {
      if (overlayTimer) {
        clearTimeout(overlayTimer);
        overlayTimer = 0;
      }
    }
    function hasClip(name) {
      return !!(manifest && manifest.clips && manifest.clips[name]);
    }
    function pickFrom(list) {
      const valid = list.filter(hasClip);
      const pool = valid.length ? valid : ["lean"];
      const idx = Math.floor(rand() * pool.length) % pool.length;
      return pool[idx];
    }
    function baseClip() {
      if (base === "think") {
        const level = clampLevel(getDrunkLevel());
        const wanted2 = level >= 2 ? "deal_b" : "deal";
        return hasClip(wanted2) ? wanted2 : "deal";
      }
      const wanted = idleClipForContext(getContextPercent());
      return hasClip(wanted) ? wanted : "idle_a";
    }
    function resolveOverlayClip(action, options) {
      if (action === "compaction") {
        return pickFrom(["puke", "puke_b"]);
      }
      if (action === "interact" && base === "idle") {
        const pct = Number(getContextPercent());
        if (Number.isFinite(pct) && pct > 60 && hasClip("idle_c1")) {
          return "idle_c1";
        }
      }
      const level = clampLevel(getDrunkLevel());
      if (action === "drink" && options && options.heavy && level <= 1 && hasClip("drink_a2")) {
        return "drink_a2";
      }
      if (action === "puke" && options && options.soul && hasClip("puke_soul")) {
        return "puke_soul";
      }
      const tiers = OVERLAY_POOLS[action];
      if (tiers) {
        const pool = tiers[level] || tiers[0];
        return pickFrom(pool);
      }
      return hasClip(action) ? action : "lean";
    }
    function playBase() {
      if (disposed) return;
      const clip = baseClip();
      const now = Date.now();
      if (baseSwitchMinMs > 0 && lastBaseClip && clip !== lastBaseClip && now - lastBaseClipAt < baseSwitchMinMs) {
        pendingClip = clip;
        if (!baseTimer) {
          baseTimer = setTimeout(function() {
            baseTimer = 0;
            if (disposed) return;
            const want = pendingClip;
            pendingClip = null;
            if (overlay || !want || want !== baseClip()) return;
            lastBaseClip = want;
            lastBaseClipAt = Date.now();
            player.play(want, { loop: true });
          }, baseSwitchMinMs - (now - lastBaseClipAt));
        }
        return;
      }
      pendingClip = null;
      if (baseTimer) {
        clearTimeout(baseTimer);
        baseTimer = 0;
      }
      if (clip !== lastBaseClip) {
        lastBaseClip = clip;
        lastBaseClipAt = now;
      }
      player.play(clip, { loop: true });
    }
    function onClipEnd() {
      clearOverlayTimer();
      if (disposed) return;
      if (!overlay) {
        playBase();
        return;
      }
      overlay = null;
      const next = takeFromQueue();
      if (next) {
        startOverlay(next.name, next.options);
        return;
      }
      playBase();
    }
    function takeFromQueue() {
      if (queue.length === 0) return null;
      queue.sort(function(a, b) {
        return b.priority - a.priority;
      });
      return queue.shift();
    }
    function startOverlay(action, options) {
      clearOverlayTimer();
      const clip = resolveOverlayClip(action, options);
      overlay = { name: action, clip, priority: PRIORITY[action] || 50 };
      lastFired[action] = Date.now();
      const durationMs = options && Number(options.durationMs) > 0 ? Number(options.durationMs) : clip === "idle_c1" ? 1050 : 0;
      if (durationMs > 0) {
        player.play(clip, { loop: true });
        overlayTimer = setTimeout(function() {
          overlayTimer = 0;
          onClipEnd();
        }, durationMs);
      } else {
        player.play(clip, { loop: false });
        const meta = manifest && manifest.clips ? manifest.clips[clip] : null;
        const fallbackMs = (meta && Number(meta.ms) > 0 ? Number(meta.ms) : 2e3) + 1200;
        overlayTimer = setTimeout(function() {
          overlayTimer = 0;
          onClipEnd();
        }, fallbackMs);
      }
    }
    function fire(name, options) {
      if (disposed) return false;
      if (!PRIORITY[name]) return false;
      const opts2 = options || {};
      const now = Date.now();
      if (!opts2.force && lastFired[name] && now - lastFired[name] < COOLDOWN[name]) return false;
      const priority = PRIORITY[name];
      if (!overlay) {
        startOverlay(name, opts2);
        return true;
      }
      if (opts2.force || priority >= overlay.priority) {
        startOverlay(name, opts2);
        return true;
      }
      for (const item of queue) if (item.name === name) return false;
      queue.push({ name, priority, options: opts2 });
      if (queue.length > 3) {
        queue.sort(function(a, b) {
          return b.priority - a.priority;
        });
        queue.length = 3;
      }
      return false;
    }
    function setBase(mode) {
      const next = mode === "think" ? "think" : "idle";
      if (next === base) return;
      base = next;
      if (overlay) return;
      playBase();
    }
    function refreshDrunkLook() {
      if (overlay) return;
      playBase();
    }
    function start() {
      playBase();
    }
    function clearActions() {
      clearOverlayTimer();
      if (baseTimer) {
        clearTimeout(baseTimer);
        baseTimer = 0;
      }
      pendingClip = null;
      lastBaseClip = null;
      lastBaseClipAt = 0;
      queue = [];
      overlay = null;
    }
    function dispose() {
      disposed = true;
      clearActions();
    }
    return {
      start,
      clearActions,
      fire,
      setBase,
      onClipEnd,
      refreshDrunkLook,
      refreshContextLook: refreshDrunkLook,
      dispose,
      get base() {
        return base;
      },
      get overlay() {
        return overlay ? overlay.name : null;
      },
      get overlayClip() {
        return overlay ? overlay.clip : null;
      },
      get queued() {
        return queue.map(function(q) {
          return q.name;
        });
      }
    };
  }

  // assets/lines.json
  var lines_default = {
    _readme: "\u68B5\xB7\u91BA\u513F\uFF08\u300A\u9152\u9B3C\u5973\u795E\u7684\u9152\u8BE1\u300B\uFF09\u7684\u53F0\u8BCD\u5E93\u3002\u6539\u8FD9\u4E2A\u6587\u4EF6\u540E\u5237\u65B0\u9875\u9762\u5373\u53EF\u751F\u6548\uFF08\u5BA2\u6237\u7AEF\u542F\u52A8\u65F6\u4F1A\u4EE5 no-store \u62C9\u53D6 /dsh-fam/assets/lines.json\uFF09\u3002\u6BCF\u4E2A\u6C60\u5B50\u5C31\u662F\u4E00\u4E2A\u5B57\u7B26\u4E32\u6570\u7EC4\uFF0C\u4E00\u884C\u4E00\u53E5\uFF1B\u6539\u5B8C\u8BB0\u5F97\u4FDD\u5B58\u6210 UTF-8\u3002\u6C60\u540D\u4E0E\u987A\u5E8F\u89C1 docs/LINES.md\u3002\u6CE8\u610F\uFF1A\u5982\u679C\u5728 DSH \u8BBE\u7F6E\u9875\u91CC\u6539\u8FC7\u540C\u4E00\u4E2A\u6C60\u5B50\uFF0C\u8BBE\u7F6E\u9875\u7684\u7248\u672C\u4F18\u5148\uFF08\u5B58\u5728 $DSH_HOME/.dshfam.json\uFF09\u3002",
    idle: [
      "\u4EB2\u7231\u7684\uFF0C\u6B7B\u6389\u5427\uFF1F\u6B7B\u6389\uFF0C\u7136\u540E\u6C38\u8FDC\u548C\u6211\u5728\u4E00\u8D77\u5427\uFF1F",
      "\u4E07\u9B54\u6BBF\u4ECA\u665A\u4E0D\u6253\u70CA\u2014\u2014\u4EB2\u7231\u7684\uFF0C\u4F60\u4E5F\u4E0D\u8BB8\u9003\u56DE\u73B0\u5B9E\u54E6\u3002",
      "\u5916\u9762\u7684\u4E16\u754C\u90A3\u4E48\u75DB\uFF0C\u4E0D\u5982\u559D\u5230\u5455\u5FC3\u5410\u9B42\uFF0C\u6C38\u8FDC\u7559\u5728\u5427\u53F0\u8FD9\u8FB9\u5427\u2661",
      "\u684C\u4E0A\u7684\u73BB\u7483\u5C0F\u9152\u676F\u90FD\u6EE1\u7740\u5462\uFF0C\u4EB2\u7231\u7684\u4ECA\u5929\u60F3\u5148\u6311\u54EA\u4E00\u676F\uFF1F",
      "\u4F60\u6572\u952E\u76D8\u7684\u58F0\u97F3\uFF0C\u542C\u8D77\u6765\u50CF\u51B0\u5757\u5728\u9152\u676F\u91CC\u53EE\u5F53\u54CD\u5462\u3002",
      "\u4EB2\u7231\u7684\u8EAB\u4E0A\u6709\u597D\u9999\u7684\u7075\u9B42\u5473\u9053\u2026\u2026\u8BA9\u6211\u518D\u51D1\u8FD1\u95FB\u95FB\uFF1F",
      "\u518D\u591A\u770B\u6211\u4E24\u773C\uFF0C\u6211\u5C31\u4E0D\u5BA2\u6C14\u5730\u628A\u4F60\u7684\u7075\u9B42\u704C\u8FDB\u676F\u5B50\u91CC\u54AF\u3002",
      "\u6211\u7684\u53F3\u773C\u5341\u5B57\u67B6\u91CC\uFF0C\u73B0\u5728\u53EF\u662F\u6EE1\u6EE1\u5730\u53EA\u6620\u7740\u4EB2\u7231\u7684\u4F60\u5462\u3002",
      "\u522B\u6015\u561B\uFF0C\u4E07\u9B54\u6BBF\u7684\u89C4\u77E9\u5F88\u7B80\u5355\u2014\u2014\u4E0D\u662F\u4F60\u5410\u51FA\u7075\u9B42\uFF0C\u5C31\u662F\u628A\u6211\u704C\u5410\u3002",
      "\u4EB2\u7231\u7684\uFF0C\u4ECA\u5929\u6253\u7B97\u5728\u4E07\u9B54\u6BBF\u966A\u6211\u559D\u5230\u7B2C\u51E0\u8F6E\uFF1F",
      "\u8981\u662F\u5ACC\u73B0\u5B9E\u592A\u65E0\u804A\uFF0C\u5C31\u6765\u548C\u6211\u73A9\u4E00\u5C40\u70C8\u9152\u4FC4\u7F57\u65AF\u8F6E\u76D8\u5427\u2661",
      "\u60F3\u6478\u5C71\u7F8A\u89D2\u8FD8\u662F\u5782\u8033\uFF1F\u2026\u2026\u4F46\u522B\u4E71\u78B0\u6211\u638C\u5FC3\u54E6\uFF0C\u90A3\u5F20\u5634\u4F1A\u54AC\u4EBA\u7684\u3002"
    ],
    think: [
      "\u6162\u6162\u6311\u5427\uFF0C\u4EB2\u7231\u7684\u3002\u6211\u5148\u628A\u8FD9\u51E0\u676F\u5730\u72F1\u70C8\u9152\u6D17\u4E71\u54AF\u2014\u2014",
      "\u5495\u565C\u5495\u565C\u6D17\u597D\u676F\u5B50\u5566\uFF01\u731C\u731C\u770B\uFF0C\u54EA\u4E00\u676F\u91CC\u85CF\u7740 99 \u5EA6\uFF1F",
      "\u4E0D\u8BB8\u5077\u770B\u5EA6\u6570\u54E6\u2026\u2026\u9664\u975E\u4EB2\u7231\u7684\u6253\u7B97\u4EA4\u51FA\u4E00\u5F20\u300C\u67E5\u9A8C\u300D\uFF1F",
      "\u4F60\u76B1\u7740\u7709\u5934\u7B97\u8BA1\u7684\u6837\u5B50\uFF0C\u771F\u8BA9\u4EBA\u60F3\u4EB2\u624B\u704C\u4F60\u4E00\u676F\u739B\u95E8\u541B\u5EA6\u3002",
      "\u8FD9\u51E0\u676F\u5DF2\u7ECF\u5F7B\u5E95\u6DF7\u5728\u4E00\u8D77\u5566\u2014\u2014\u4EB2\u7231\u7684\uFF0C\u5C31\u662F\u5B83\u4E86\u5417\uFF1F\u8FD8\u662F\u66F4\u6539\uFF1F",
      "\u4E0D\u7740\u6025\uFF0C\u5730\u72F1\u91CC\u6700\u4E0D\u7F3A\u7684\u5C31\u662F\u65F6\u95F4\u3002\u6211\u5728\u5427\u53F0\u5BF9\u9762\u770B\u7740\u4F60\u5462\u3002",
      "\u662F\u4E0D\u662F\u5728\u76D8\u7B97\u600E\u4E48\u7528\u9152\u8BE1\u5361\u9634\u6211\uFF1F\u563B\u563B\uFF0C\u5C3D\u7BA1\u51FA\u62DB\u5427\uFF0C\u4EB2\u7231\u7684\u3002",
      "\u5C0F\u5FC3\u70B9\u54E6\uFF0C\u4E07\u4E00\u7FFB\u51FA\u300C\u6076\u9B54\u7684\u795D\u798F\u300D\uFF0C\u4E0B\u4E00\u53E3\u53EF\u662F\u4F1A\u7FFB\u500D\u4E0A\u5934\u7684\u3002"
    ],
    happy: [
      "\u6211\u8FD8\u662F\u5934\u4E00\u6B21\u88AB\u6298\u817E\u5F97\u8FD9\u4E48\u4E00\u584C\u7CCA\u6D82\uFF0C\u554A\u554A\uFF0C\u4EB2\u7231\u7684\u679C\u7136\u662F\u6700\u68D2\u7684\u2661",
      "\u5E72\u5F97\u592A\u6F02\u4EAE\u4E86\uFF0C\u4EB2\u7231\u7684\uFF01\u8FD9\u4E00\u676F\u70C8\u9152\u6211\u5FC3\u7518\u60C5\u613F\u5E72\u6389\uFF01",
      "\u7ADF\u7136\u771F\u7684\u7B97\u51C6\u4E86\u5EA6\u6570\u2026\u2026\u4EB2\u7231\u7684\u8D8A\u6765\u8D8A\u50CF\u4E07\u9B54\u6BBF\u7684\u5E38\u5BA2\u4E86\u5462\u3002",
      "\u554A\u554A\uFF0C\u5C31\u662F\u8FD9\u6837\uFF01\u518D\u72E0\u4E00\u70B9\u704C\u9189\u6211\u5427\uFF0C\u4EB2\u7231\u7684\u2661",
      "\u6F02\u4EAE\u7684\u9152\u8BE1\u8FDE\u62DB\uFF01\u5956\u52B1\u4F60\u2026\u2026\u4ECA\u665A\u8BA9\u6211\u591A\u7C98\u7740\u4F60\u4E00\u4F1A\u513F\u3002",
      "\u5475\u2014\u2014\u8FD9\u4E48\u80FD\u5E72\u7684\u7075\u9B42\uFF0C\u6211\u66F4\u820D\u4E0D\u5F97\u653E\u4F60\u8D70\u51FA\u90A3\u6247\u5927\u95E8\u4E86\u3002"
    ],
    sad: [
      "\u5514\u5657\u2014\u2014\u8FD9\u676F\u7684\u5EA6\u6570\u4E0D\u5BF9\uFF01\u4EB2\u7231\u7684\u4F60\u800D\u8D56\uFF01",
      "\u5567\uFF0C\u771F\u626B\u5174\u2026\u2026\u534A\u9014\u800C\u5E9F\u7684\u9152\u5C40\u6700\u96BE\u559D\u4E86\u3002",
      "\u54CE\u5440\uFF0C\u4EB2\u7231\u7684\u7684\u8721\u70DB\u706B\u82D7\u6643\u4E86\u4E00\u4E0B\u54E6\uFF0C\u53EF\u522B\u8FD9\u4E48\u5FEB\u5C31\u5012\u4E0B\u561B\u3002",
      "\u522B\u6446\u51FA\u90A3\u526F\u8868\u60C5\u5440\uFF0C\u4EB2\u7231\u7684\u3002\u5730\u72F1\u91CC\u6700\u4E0D\u7F3A\u7684\u5C31\u662F\u518D\u6765\u4E00\u5C40\u3002",
      "\u8FDE\u9152\u676F\u90FD\u7AEF\u4E0D\u7A33\u7684\u8BDD\uFF0C\u7075\u9B42\u5F88\u5FEB\u5C31\u4F1A\u5F52\u6211\u6240\u6709\u54AF\uFF1F",
      "\u5473\u9053\u602A\u602A\u7684\u2026\u2026\u5478\u5478\uFF0C\u8FD9\u5C40\u4E0D\u7B97\uFF0C\u5FEB\u7ED9\u6211\u91CD\u5012\u4E00\u676F\uFF01"
    ],
    drunk: [
      "\u563F\u563F\u563F\u2026\u2026\u4EB2\u7231\u7684\uFF0C\u4F60\u7684\u8138\u600E\u4E48\u6643\u6210\u4E24\u4E2A\u4E86\uFF1F\u4E24\u4E2A\u6211\u90FD\u8981\u2661",
      "\u89C4\u5219\uFF1F\u4EC0\u4E48\u89C4\u5219\uFF1F\u559D\u5F97\u8D8A\u9189\uFF0C\u8D8A\u53EF\u4EE5\u628A\u89C4\u77E9\u7EDF\u7EDF\u7838\u70C2\u5440\uFF01",
      "\u55DD\u2014\u2014\u4E07\u9B54\u6BBF\u7684\u5929\u82B1\u677F\u5728\u8F6C\u5708\u5708\u2026\u2026\u4EB2\u7231\u7684\u5FEB\u6276\u4F4F\u6211\u561B\uFF01",
      "\u6211\u3001\u6211\u624D\u6CA1\u9189\uFF01\u533A\u533A\u5730\u72F1\u70C8\u9152\u2026\u2026\u518D\u6765\u4E00\u676F 99 \u5EA6\u7684\uFF01",
      "\u5450\uFF0C\u4EB2\u7231\u7684\uFF0C\u8981\u4E0D\u8981\u8DDF\u6211\u53BB\u5427\u53F0\u540E\u9762\u7684\u623F\u95F4\u2026\u2026\u7EE7\u7EED\u559D\uFF1F",
      "\u545C\u54C7\u2026\u2026\u9152\u610F\u51B2\u4E0A\u89D2\u5C16\u4E86\uFF0C\u73B0\u5728\u4E0D\u7BA1\u4EB2\u7231\u7684\u8BF4\u4EC0\u4E48\u6211\u90FD\u89C9\u5F97\u597D\u5F00\u5FC3\u2661",
      "\u522B\u8D70\u5F00\u5440\u2026\u2026\u6211\u7684\u5C3E\u5DF4\u8FD8\u6CA1\u7F20\u4F4F\u4F60\u5462\u2026\u2026\u518D\u6765\u4E00\u8F6E\u2026\u2026",
      "\u559D\u5427\u559D\u5427\uFF01\u7B49\u628A\u7075\u9B42\u90FD\u5410\u51FA\u6765\uFF0C\u6211\u4EEC\u5C31\u518D\u4E5F\u4E0D\u7528\u5206\u5F00\u4E86\u54E6\u2661"
    ],
    lowBalance: [
      "\u94B1\u5305\u89C1\u5E95\u5566\uFF0C\u4EB2\u7231\u7684\u3002\u4E07\u9B54\u6BBF\u7684\u70C8\u9152\u53EF\u662F\u8981\u62FF\u786C\u5E01\u6362\u7684\u54E6\uFF1F",
      "\u4F59\u989D\u4E0D\u591F\u4E70\u739B\u95E8\u541B\u5EA6\u4E86\u5462\u2026\u2026\u8981\u4E0D\uFF0C\u5148\u62FF\u4F60\u7684\u7075\u9B42\u8D4A\u4E00\u8F6E\uFF1F",
      "\u53EE\u549A\u2014\u2014\u786C\u5E01\u5FEB\u82B1\u5149\u4E86\u54E6\uFF0C\u4EB2\u7231\u7684\u3002\u5FEB\u53BB\u7EED\u8D39\uFF0C\u522B\u8BA9\u4ECA\u591C\u505C\u5728\u8FD9\u91CC\u3002",
      "\u6CA1\u94B1\u7EED\u676F\u7684\u8BDD\uFF0C\u6211\u5C31\u628A\u95E8\u9501\u4E0A\uFF0C\u8BA9\u4F60\u6C38\u8FDC\u7559\u5728\u8FD9\u513F\u62B5\u503A\u54AF\u2661",
      "\u4EB2\u7231\u7684\uFF0C\u7A7A\u6389\u7684\u4E0D\u53EA\u662F\u5C0F\u9152\u676F\uFF0C\u8FD8\u6709\u4F60\u7684\u94B1\u5305\u5462\u3002",
      "\u6B8B\u673A\u8721\u70DB\u8981\u706D\u5566\uFF01\u5FEB\u5145\u70B9\u8840\u56DE\u6765\uFF0C\u6211\u8FD8\u8FDC\u8FDC\u6CA1\u559D\u591F\u5462\u3002"
    ],
    credited: [
      "\u54D7\u5566\u5566\u2014\u2014\u786C\u5E01\u5230\u8D26\u5566\uFF01\u8FD9\u624D\u50CF\u6211\u7684\u4EB2\u7231\u7684\u561B\u2661",
      "\u6709\u94B1\u7684\u5473\u9053\uFF01\u5FEB\u628A\u739B\u95E8\u541B\u5EA6\u548C\u538B\u7BB1\u5E95\u7684\u70C8\u9152\u5168\u7AEF\u4E0A\u6765\uFF01",
      "\u7EED\u4E0A\u5566\uFF01\u6765\u5427\u4EB2\u7231\u7684\uFF0C\u4E0B\u4E00\u5C40\u6211\u53EF\u8981\u8BA4\u771F\u628A\u4F60\u704C\u5410\u54AF\u3002",
      "\u8C22\u8C22\u6B3E\u5F85\uFF0C\u4EB2\u7231\u7684\u2661 \u4ECA\u665A\u7684\u4E07\u9B54\u6BBF\u5F52\u4F60\u5305\u573A\uFF01",
      "\u786C\u5E01\u53EE\u5F53\u54CD\uFF0C\u9152\u676F\u6EE1\u6EE1\u5F53\u5F53\u2014\u2014\u5E72\u676F\uFF0C\u4E3A\u4E86\u6211\u4EEC\u6C38\u4E0D\u7ED3\u675F\u7684\u591C\uFF01"
    ],
    peakTime: [
      "\u73B0\u5728\u662F\u5CF0\u4EF7\u65F6\u6BB5\u54E6\uFF0C\u6BCF\u4E00\u53E3 token \u90FD\u662F\u52A0\u500D\u7684\u8D35\u9152\u5462\u3002",
      "\u54C7\uFF0C\u8FD9\u676F\u4EF7\u94B1\u7FFB\u500D\u4E86\u2026\u2026\u5C31\u50CF\u88AB\u8D34\u4E86\u300C\u6076\u9B54\u7684\u795D\u798F\u300D\u4E00\u6837\u70E7\u94B1\u3002",
      "\u5CF0\u4EF7\u8D35\u5F97\u5F88\uFF0C\u4EB2\u7231\u7684\u8FD8\u662F\u5C0F\u53E3\u62BF\u7740\u559D\uFF0C\u522B\u4E00\u53E3\u628A\u94B1\u5305\u704C\u5410\u4E86\u3002",
      "\u8FD9\u676F\u91CC\u88C5\u7684\u7B80\u76F4\u662F\u6DB2\u6001\u91D1\u5E01\u3002\u4EB2\u7231\u7684\u771F\u820D\u5F97\u73B0\u5728\u8C6A\u996E\uFF1F",
      "\u60F3\u7701\u70B9\u786C\u5E01\u7684\u8BDD\uFF0C\u8981\u4E0D\u8981\u7B49\u8C37\u4EF7\u518D\u6765\u548C\u6211\u62FC\u547D\u559D\uFF1F"
    ],
    valleyTime: [
      "\u73B0\u5728\u662F\u4E07\u9B54\u6BBF\u7545\u996E\u65F6\u95F4\uFF01\u8C37\u4EF7\u534A\u4EF7\uFF0C\u4FBF\u5B9C\u5F97\u8FC7\u5206\u5566\u2661",
      "\u8C37\u4EF7\u65F6\u6BB5\u5230\u2014\u2014\u6B63\u662F\u655E\u5F00\u809A\u76AE\u3001\u559D\u5230\u6253\u7834\u89C4\u5219\u7684\u597D\u65F6\u5019\uFF01",
      "\u9152\u4EF7\u780D\u534A\u54AF\uFF0C\u4EB2\u7231\u7684\uFF01\u8FD8\u4E0D\u5FEB\u7528\u300C\u53CC\u676F\u53CC\u996E\u300D\u591A\u6765\u51E0\u8F6E\uFF1F",
      "\u8D81\u73B0\u5728\u4FBF\u5B9C\uFF0C\u628A\u60F3\u8DD1\u7684\u4EFB\u52A1\u7EDF\u7EDF\u704C\u8FDB\u9152\u676F\u91CC\u5E72\u6389\u5427\uFF01",
      "\u8C37\u4EF7\u8FD8\u957F\u7740\u5462\uFF0C\u4EB2\u7231\u7684\uFF0C\u4ECA\u591C\u4E0D\u9189\u4E0D\u5F52\uFF0C\u5410\u9B42\u4E3A\u6B62\u2661"
    ],
    turnEnd: [
      "\u5E72\u676F\u2014\u2014\u8FD9\u4E00\u8F6E\u7B97\u4EB2\u7231\u7684\u8D62\uFF01\u4F46\u4E0B\u4E00\u8F6E\u4F60\u53EF\u8DD1\u4E0D\u6389\u54E6\u2661",
      "\u6536\u676F\uFF01\u8F9B\u82E6\u5566\uFF0C\u4EB2\u7231\u7684\uFF0C\u5750\u5230\u5427\u53F0\u8FB9\u6765\uFF0C\u6211\u4EB2\u624B\u7ED9\u4F60\u6EE1\u4E0A\u3002",
      "\u8FD9\u5C31\u7ED3\u675F\u4E86\uFF1F\u4EBA\u5BB6\u7684\u9189\u610F\u624D\u521A\u521A\u5F00\u59CB\u4E0A\u5934\u5462\u2026\u2026\u518D\u6765\u4E00\u5C40\u561B\uFF01",
      "\u5E72\u5F97\u4E0D\u9519\u561B\uFF0C\u4EB2\u7231\u7684\u3002\u770B\u5728\u4F60\u8FD9\u4E48\u52AA\u529B\u7684\u4EFD\u4E0A\uFF0C\u4ECA\u665A\u4E0D\u54AC\u4F60\u3002",
      "\u53C8\u966A\u6211\u559D\u5B8C\u4E00\u8F6E\u2026\u2026\u4EB2\u7231\u7684\u8FD8\u5728\u4E07\u9B54\u6BBF\u91CC\uFF0C\u771F\u597D\u2661",
      "\u8FD9\u4E00\u676F\u656C\u521A\u624D\u7684\u80DC\u8D1F\uFF0C\u4E0B\u4E00\u676F\u2026\u2026\u656C\u6C38\u8FDC\u7559\u5728\u6211\u8EAB\u8FB9\u7684\u4F60\u3002"
    ],
    turnInterrupted: [
      "\u8BF6\u2014\u2014\u600E\u4E48\u7A81\u7136\u505C\u4E86\uFF1F\u9152\u676F\u624D\u521A\u4E3E\u5230\u5634\u8FB9\u5462\uFF01",
      "\u628A\u4EBA\u5BB6\u7684\u9152\u5C40\u786C\u751F\u751F\u6253\u65AD\uFF0C\u4EB2\u7231\u7684\u77E5\u9053\u4F1A\u6709\u4EC0\u4E48\u4E0B\u573A\u5427\uFF1F",
      "\u5269\u534A\u676F\u4E0D\u559D\u662F\u6700\u626B\u5174\u7684\u2026\u2026\u7B97\u4E86\uFF0C\u770B\u5728\u662F\u4F60\u7684\u4EFD\u4E0A\uFF0C\u6211\u7B49\u3002",
      "\u545C\u2026\u2026\u540A\u4EBA\u80C3\u53E3\u53EF\u4E0D\u884C\u54E6\uFF0C\u4EB2\u7231\u7684\u3002\u5FEB\u56DE\u6765\u7EE7\u7EED\u561B\u3002"
    ],
    error: [
      "\u7CDF\u7CD5\uFF0C\u4EB2\u7231\u7684\uFF0199 \u5EA6\u70C8\u9152\u76F4\u63A5\u628A\u676F\u5B50\u70B8\u88C2\u4E86\uFF01",
      "\u5514\u5455\u2014\u2014\u8FD9\u53E3\u62A5\u9519\u597D\u545B\uFF0C\u611F\u89C9\u7075\u9B42\u90FD\u8981\u6F0F\u51FA\u6765\u4E86\uFF01",
      "\u5582\u5582\uFF0C\u8721\u70DB\u706D\u4E86\u4E00\u6839\u54E6\uFF01\u5148\u522B\u65AD\u7247\uFF0C\u628A\u773C\u524D\u8FD9\u644A\u6536\u62FE\u597D\u3002",
      "\u5730\u72F1\u89C4\u5219\u51FA bug \u5566\uFF1F\u5567\uFF0C\u4E00\u5B9A\u662F\u90A3\u53EA\u9ED1\u5154\u5B50\u53C8\u5728\u6363\u4E71\u3002",
      "\u5636\u2014\u2014\u8FD9\u676F\u88AB\u4E0B\u6BD2\u4E86\u5427\uFF01\u5FEB\u4FEE\u597D\u5B83\uFF0C\u518D\u91CD\u65B0\u6765\u4E00\u8F6E\uFF01",
      "\u522B\u614C\u561B\u4EB2\u7231\u7684\uFF0C\u5C31\u7B97\u5929\u584C\u4E0B\u6765\u4E5F\u6709\u6211\u5728\u5730\u72F1\u63A5\u7740\u4F60\uFF0C\u5148\u770B\u62A5\u9519\u65E5\u5FD7\u3002"
    ],
    compaction: [
      "\u5514\u5455\u2014\u2014\u4E0A\u4E0B\u6587\u704C\u5F97\u592A\u6EE1\u5566\uFF0C\u5148\u628A\u65E7\u8BB0\u5FC6\u5410\u6389\u817E\u70B9\u809A\u5B50\uFF01",
      "\u5495\u565C\u2026\u2026\u6491\u5230\u5410\u9B42\u4E86\uFF01\u538B\u7F29\u5B8C\u6B63\u597D\u7EE7\u7EED\u966A\u4EB2\u7231\u7684\u559D\u4E0B\u4E00\u8F6E\u2661",
      "\u4E0D\u8BB8\u770B\uFF01\u6211\u53EA\u662F\u628A\u591A\u4F59\u7684\u4E0A\u4E0B\u6587\u5012\u6D41\u51FA\u6765\u800C\u5DF2\uFF0C\u624D\u6CA1\u5410\u5462\uFF01",
      "\u5410\u5B8C\u8212\u670D\u591A\u5566\u2026\u2026\u563F\u563F\uFF0C\u9152\u676F\u7A7A\u51FA\u6765\u4E86\uFF0C\u5FEB\u7EE7\u7EED\u704C\u6211\u5427\uFF0C\u4EB2\u7231\u7684\u2661",
      "\u5455\u5657\u2014\u2014\u521A\u624D\u7684\u8BB0\u5FC6\u592A\u4E0A\u5934\u4E86\uFF0C\u538B\u6210\u6D53\u7F29\u70C8\u9152\u7559\u7740\u5427\uFF01"
    ],
    toolSuccess: [
      "\u53EE\u2014\u2014\u6F02\u4EAE\uFF01\u8FD9\u624B\u9152\u8BE1\u6253\u5F97\u771F\u5E72\u8106\u2661",
      "\u558F\uFF0C\u529E\u59A5\u5566\uFF01\u662F\u4E0D\u662F\u8D8A\u6765\u8D8A\u6709\u9ED8\u5951\u4E86\uFF0C\u4EB2\u7231\u7684\uFF1F",
      "\u5B8C\u7F8E\u547D\u4E2D\uFF01\u5C31\u50CF\u300C\u67E5\u9A8C\u300D\u4E00\u773C\u770B\u7A7F\u4E86 99 \u5EA6\u4E00\u6837\u723D\u5FEB\uFF01",
      "\u55EF\u54FC\uFF0C\u5E72\u5F97\u6F02\u4EAE\u3002\u8FD9\u676F\u656C\u4F60\uFF0C\u4EB2\u7231\u7684\u3002",
      "\u6210\u4E86\uFF01\u4E0B\u4E00\u5F20\u9152\u8BE1\u5361\u6253\u7B97\u51FA\u4EC0\u4E48\uFF1F\u6211\u90FD\u671F\u5F85\u8D77\u6765\u4E86\u3002",
      "\u597D\u5389\u5BB3\u597D\u5389\u5BB3\uFF01\u679C\u7136\u53EA\u6709\u4EB2\u7231\u7684\u80FD\u628A\u4E00\u5207\u5B89\u6392\u5F97\u670D\u670D\u5E16\u5E16\u3002",
      "\u8F7B\u677E\u62FF\u4E0B\u2014\u2014\u4E07\u9B54\u6BBF\u6700\u68D2\u7684\u642D\u6863\u975E\u4F60\u83AB\u5C5E\u2661",
      "\u518D\u6765\u4E00\u8BB0\u6F02\u4EAE\u7684\u8FDE\u51FB\u5427\uFF0C\u4EB2\u7231\u7684\uFF01"
    ],
    toolFail: [
      "\u54CE\u5440\u2014\u2014\u624B\u6ED1\u6D12\u4E86\u4E00\u6574\u676F\uFF01",
      "\u5657\u54C8\u2014\u2014\u8E29\u4E2D 99 \u5EA6\u76F2\u676F\u4E86\u5427\uFF1F\u771F\u72FC\u72C8\u5462\uFF0C\u4EB2\u7231\u7684\u3002",
      "\u676F\u5B50\u6454\u788E\u5566\uFF0C\u626B\u5E72\u51C0\u73BB\u7483\u78B4\uFF0C\u54B1\u4EEC\u6362\u4E2A\u62DB\u6570\u518D\u6765\u3002",
      "\u5514\u2026\u2026\u8FD9\u624B\u9152\u8BE1\u653E\u7A7A\u4E86\u5462\u3002\u6211\u4E0D\u7B11\u4F60\u2026\u2026\u5657\uFF0C\u597D\u5427\u6CA1\u5FCD\u4F4F\u3002",
      "\u7FFB\u8F66\u5566\uFF01\u4E0D\u8FC7\u6CA1\u5173\u7CFB\uFF0C\u559D\u5F97\u8D8A\u4E71\u624D\u8D8A\u597D\u73A9\u561B\u3002"
    ],
    interact: [
      "\u55EF\u54FC\uFF1F\u6233\u6211\u5E72\u561B\uFF0C\u4EB2\u7231\u7684\u2014\u2014\u60F3\u8BA8\u4E00\u676F\u7279\u8C03\uFF0C\u8FD8\u662F\u60F3\u8BA8\u4E2A\u543B\uFF1F",
      "\u4EB2\u7231\u7684\u624B\u6307\u597D\u6696\u548C\u2026\u2026\u5730\u72F1\u91CC\u53EF\u4ECE\u6765\u6CA1\u6709\u8FD9\u79CD\u6E29\u5EA6\u5462\u3002",
      "\u4E00\u76F4\u76EF\u7740\u6211\u770B\uFF0C\u662F\u4E0D\u662F\u5DF2\u7ECF\u5F00\u59CB\u5BF9\u6211\u6C89\u9189\u4E86\u5440\u2661",
      "\u60F3\u6478\u5C71\u7F8A\u89D2\u5C31\u76F4\u8BF4\u561B\uFF0C\u53EA\u8981\u4F60\u7B54\u5E94\u4ECA\u665A\u4E0D\u79BB\u5F00\u4E07\u9B54\u6BBF\u3002",
      "\u8FD9\u6837\u6233\u6765\u6233\u53BB\uFF0C\u662F\u60F3\u8BA9\u6211\u7528\u638C\u5FC3\u7684\u773C\u775B\u628A\u4F60\u7262\u7262\u8BB0\u4F4F\u5417\uFF1F"
    ],
    interactSober: [
      "\u55EF\uFF1F\u6211\u53EF\u8FD8\u6E05\u9192\u5F97\u5F88\u2014\u2014\u6E05\u9192\u5730\u76D8\u7B97\u7740\u600E\u4E48\u628A\u4F60\u704C\u9189\u54E6\u3002",
      "\u518D\u6233\u4E00\u4E0B\uFF0C\u6211\u5C31\u5F53\u4F60\u9009\u4E86\u300C\u5C31\u662F\u5B83\u4E86\u300D\uFF0C\u76F4\u63A5\u5F00\u676F\u54AF\uFF1F",
      "\u6B22\u8FCE\u5149\u4E34\u4E07\u9B54\u6BBF\uFF0C\u4EB2\u7231\u7684\u3002\u4ECA\u5929\u7684\u7B2C\u4E00\u53E3\u70C8\u9152\uFF0C\u7B97\u6211\u8BF7\u4F60\u2661",
      "\u4E56\u4E56\u5750\u597D\uFF0C\u522B\u4E71\u52A8\u2014\u2014\u6211\u8FD8\u7B49\u7740\u770B\u4F60\u559D\u4E0B\u7B2C\u4E00\u676F\u7684\u8868\u60C5\u5462\u3002"
    ],
    interactTipsy: [
      "\u563B\u563B\u2026\u2026\u518D\u6233\u4E00\u4E0B\u8BD5\u8BD5\uFF1F\u8138\u5DF2\u7ECF\u5F00\u59CB\u53D1\u70EB\u4E86\u5566\u2661",
      "\u75D2\u6B7B\u4E86\u5566\u4EB2\u7231\u7684\uFF01\u522B\u95F9\uFF0C\u624B\u91CC\u7684\u73BB\u7483\u5C0F\u9152\u676F\u8981\u6643\u6D12\u4E86\uFF01",
      "\u563F\u563F\uFF0C\u4F60\u6BCF\u78B0\u6211\u4E00\u4E0B\uFF0C\u5F85\u4F1A\u513F\u90FD\u8981\u591A\u7F5A\u4F60\u559D\u4E00\u676F\u54E6\u3002",
      "\u6709\u70B9\u98D8\u8D77\u6765\u4E86\u5462\u2026\u2026\u662F\u4E07\u9B54\u6BBF\u7684\u9713\u8679\u706F\u5728\u6643\uFF0C\u8FD8\u662F\u4F60\u5728\u6643\uFF1F"
    ],
    interactDrunk: [
      "\u545C\u54C7\u2014\u2014\u4EB2\u7231\u7684\u4EC0\u4E48\u65F6\u5019\u51D1\u8FD9\u4E48\u8FD1\u7684\uFF1F\u5E72\u8106\u8D34\u5728\u4E00\u8D77\u559D\u5427\u2661",
      "\u563F\u563F\u563F\uFF01\u518D\u6765\u4E00\u676F\uFF01\u4ECA\u665A\u4EC0\u4E48\u89C4\u5219\u90FD\u6CA1\u6709\uFF0C\u6211\u8BF4\u4E86\u7B97\uFF01",
      "\u6293\u3001\u6293\u4E0D\u4F4F\u4F60\u7684\u624B\u5566\u2026\u2026\u522B\u8EB2\u5440\uFF0C\u4EB2\u7231\u7684\uFF0C\u8BA9\u6211\u62B1\u4E00\u4E0B\u561B\uFF01",
      "\u53CC\u676F\u53CC\u996E\uFF01\u6076\u9B54\u7684\u795D\u798F\uFF01\u5168\u90E8\u62C9\u6EE1\u5230 99 \u5EA6\u4E00\u8D77\u5E72\u6389\u5427\uFF01\uFF01"
    ],
    interactWasted: [
      "\u545C\u563F\u563F\u2026\u2026\u8C01\u5728\u6233\u5427\u53F0\u5E95\u4E0B\uFF1F\u2026\u2026\u554A\uFF0C\u662F\u4EB2\u7231\u7684\u5440\u2661",
      "\u5934\u8F6C\u6210\u9640\u87BA\u4E86\u2026\u2026\u522B\u8D70\uFF0C\u966A\u6211\u559D\u5230\u5455\u5FC3\u5410\u9B42\u4E3A\u6B62\u561B\u2026\u2026",
      "\u95E8\u9501\u597D\u6CA1\u6709\u2026\u2026\u94A5\u5319\u6211\u85CF\u8D77\u6765\u4E86\uFF0C\u4EB2\u7231\u7684\u4ECA\u5929\u53EA\u80FD\u7559\u5728\u6211\u623F\u95F4\u91CC\u54E6\u2661",
      "\u563F\u2026\u2026\u770B\u6211\u5355\u624B\u629B\u9152\u676F\u2026\u2026\u54CE\u5440\u6389\u54EA\u513F\u53BB\u4E86\u2026\u2026"
    ],
    blackout: [
      "\u5455\u5657\u2014\u2014\uFF01\uFF01\u9B42\u3001\u9B42\u597D\u50CF\u987A\u7740\u9ED1\u6CE5\u4E00\u8D77\u5410\u51FA\u6765\u4E86\u2026\u2026\u4E0D\u8BB8\u770B\u5566\uFF01\uFF01",
      "\u563F\u563F\u563F\u563F\u2026\u2026\u6211\u5DF2\u7ECF\u878D\u5316\u6210\u7C89\u8272\u7684\u9152\u6E0D\u5566\uFF0C\u4EB2\u7231\u7684\u5FEB\u6765\u8214\u4E00\u53E3\u2661",
      "\uFF08\u5979\u6ED1\u5230\u5427\u53F0\u5E95\u4E0B\uFF0C\u53EA\u5269\u4E00\u53EA\u624B\u4F38\u51FA\u6765\u75AF\u72C2\u6BD4\u7740\u6447\u6EDA\u624B\u52BF\uFF09",
      "\u5495\u565C\u565C\u2026\u2026\u6211\u662F\u8FDC\u53E4\u7684\u4E30\u9976\u2026\u2026\u4E0D\uFF0C\u6211\u662F\u4F60\u4E00\u4E2A\u4EBA\u7684\u9152\u9B3C\u5973\u795E\u5566\uFF01\uFF01",
      "\u65AD\u3001\u65AD\u7247\u4E86\u2026\u2026\u4F46\u6211\u53EA\u8BB0\u5F97\u4E00\u4EF6\u4E8B\uFF1A\u4EB2\u7231\u7684\u6C38\u8FDC\u662F\u6211\u7684\u2661",
      "999 \u5EA6\uFF01\uFF01\u89C4\u5219\u788E\u6210\u6E23\u5566\uFF01\uFF01\u518D\u6765\u5341\u676F\uFF0C\u5410\u5B8C\u9B42\u518D\u63A5\u7740\u559D\uFF01\uFF01"
    ]
  };

  // assets/src/pet/lines.js
  var BUILTIN = normalizeDialogues(lines_default);
  var POOL_LABELS = {
    idle: "\u95F2\u65F6\uFF08\u6E05\u9192\uFF09",
    think: "\u601D\u8003\u4E2D\uFF08\u6D17\u9152\u676F\uFF09",
    happy: "\u5927\u83B7\u5168\u80DC",
    sad: "\u5931\u624B\u626B\u5174",
    drunk: "\u9189\u8BDD\uFF08\u4E0A\u5934/\u70C2\u9189\uFF09",
    lowBalance: "\u4F59\u989D\u4E0D\u8DB3",
    credited: "\u786C\u5E01\u5230\u8D26",
    peakTime: "\u5CF0\u4EF7\u65F6\u6BB5",
    valleyTime: "\u8C37\u4EF7\u65F6\u6BB5",
    turnEnd: "\u4E00\u8F6E\u6536\u676F",
    turnInterrupted: "\u88AB\u6253\u65AD",
    error: "\u70C8\u9152\u70B8\u676F\uFF08\u51FA\u9519\uFF09",
    compaction: "\u4E0A\u4E0B\u6587\u538B\u7F29\uFF08\u5410\u51FA\u65E7\u8BB0\u5FC6\uFF09",
    toolSuccess: "\u9152\u8BE1\u594F\u6548\uFF08\u5DE5\u5177\u6210\u529F\uFF09",
    toolFail: "\u9152\u8BE1\u5931\u624B\uFF08\u5DE5\u5177\u5931\u8D25\uFF09",
    interact: "\u70B9\u51FB\uFF08\u901A\u7528\uFF09",
    interactSober: "\u70B9\u51FB\uFF08\u6E05\u9192 \xB7 Stage A\uFF09",
    interactTipsy: "\u70B9\u51FB\uFF08\u5FAE\u91BA \xB7 Stage A+\uFF09",
    interactDrunk: "\u70B9\u51FB\uFF08\u4E0A\u5934 \xB7 Stage B\uFF09",
    interactWasted: "\u70B9\u51FB\uFF08\u70C2\u9189 \xB7 Stage C\uFF09",
    blackout: "\u72C2\u9189/\u5455\u5FC3\u5410\u9B42\uFF08Stage C \u6EE1\u9189\uFF09"
  };
  var INTERACT_BY_LEVEL = [
    "interactSober",
    // 0 清醒
    "interactTipsy",
    // 1 微醺
    "interactDrunk",
    // 2 上头
    "interactWasted",
    // 3 烂醉
    "blackout"
    // 4 狂醉/呕心吐魂
  ];
  function mergeLines(...sources) {
    const out = {};
    for (const src of sources) {
      if (!src || typeof src !== "object") continue;
      Object.assign(out, normalizeDialogues(src));
    }
    return out;
  }

  // assets/src/ui/usage.js
  function deepseekUsage(s) {
    const today = Number.isFinite(s?.today) ? formatMoney(s.today, "CNY") : "\u2014";
    const balance = s?.signedOut ? "\u672A\u767B\u5F55" : s?.stale ? "\u79BB\u7EBF" : Number.isFinite(s?.balance) ? formatMoney(s.balance, s.currency) : "\u2014";
    const period = s?.period === "peak" ? "\u5CF0\u65F6" : s?.period === "valley" ? "\u8C37\u65F6" : "\u2014";
    const tokens = Number.isFinite(s?.tokens) ? s.tokens.toLocaleString("zh-CN") + " tokens" : "";
    const short = tokens ? new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(s.tokens) : "";
    return {
      label: "DSH",
      online: !!s,
      title: s?.title,
      metrics: [["\u4ECA\u65E5", short ? today + " \xB7 " + short + " tokens" : today, tokens], ["\u4F59\u989D", balance], ["", period]]
    };
  }
  function createUsage(parent, scope, onAction = null) {
    const root = document.createElement("div");
    root.className = "fam-usage";
    parent.appendChild(root);
    let last = "";
    function add(target, tag, text) {
      const element = document.createElement(tag);
      if (text) element.textContent = text;
      target.appendChild(element);
      return element;
    }
    return function render(rows, settings2 = {}) {
      const title = scope === "panel" || settings2.bubbleTitle !== false;
      const usage = scope === "panel" || settings2.bubbleUsage !== false;
      const key = JSON.stringify([rows, title, usage]);
      if (key === last) return;
      last = key;
      root.textContent = "";
      for (const row of rows) {
        if (scope === "bubble" && !row.online) continue;
        if (!title && !usage) break;
        const block = add(root, "div");
        block.className = "fam-source";
        const line = add(block, "div");
        line.className = "fam-session";
        add(line, "b", row.label);
        if (!row.online) add(line, "span", "\u672A\u8FDE\u63A5");
        else if (title) {
          const name = row.title?.trim() || "\u672A\u547D\u540D\u4F1A\u8BDD";
          add(line, "span", name).title = name;
        }
        if (!usage || !row.online) continue;
        const metrics = title ? add(block, "div") : line;
        metrics.className = "fam-metrics";
        for (const [label, value, hint, extra] of row.metrics) {
          const cell = add(metrics, "span", label + " ");
          if (hint) cell.title = hint;
          add(cell, "strong", value);
          if (extra) add(cell, "small", " \xB7 " + extra).className = "fam-left";
        }
        if (row.action && onAction && scope === "panel") {
          const button = add(metrics, "button", row.action.label);
          button.type = "button";
          button.className = "fam-act";
          button.disabled = !!row.action.disabled;
          button.addEventListener("click", () => onAction(row.action.id));
        }
      }
    };
  }
  var USAGE_CSS = (id) => `
${id} .fam-usage {font:12px/1.55 "Microsoft YaHei UI","Microsoft YaHei",system-ui,sans-serif;color:#e5c6d9;font-variant-numeric:tabular-nums}
${id} .fam-source {border-top:1px solid #70445c;padding-top:6px;margin-top:6px}
${id} .fam-session, ${id} .fam-metrics {display:flex;align-items:center;gap:7px;min-width:0}
${id} .fam-session b {color:#ffadcf;font-size:12px}
${id} .fam-session>span {min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#fff2f9}
${id} .fam-metrics {justify-content:space-between;flex-wrap:wrap;gap:1px 6px}
${id} .fam-metrics span {white-space:nowrap}
${id} .fam-metrics strong {color:#ffbfda}
${id} .fam-left {font-size:.9em;opacity:.75}
${id} .fam-act {font:inherit;font-size:11px;padding:1px 8px;border-radius:6px;border:1px solid #c0628d;background:#4b2c46;color:#ffe3f0;cursor:pointer}
${id} .fam-act:disabled {opacity:.6;cursor:default}
`;

  // assets/src/ui/bubble.js
  var STYLE_ID = "dshfam-bubble-style";
  var BUBBLE_CSS = USAGE_CSS("#dshfam-bubble") + `
#dshfam-bubble{position:fixed;z-index:2147481990;pointer-events:none;
  font:1em/1.5 ui-sans-serif,system-ui,"PingFang SC","Microsoft YaHei",sans-serif;
  color:#f7e9f0;transform-origin:50% 100%;will-change:transform,opacity}
#dshfam-bubble[data-pos="below"]{transform-origin:50% 0}
#dshfam-bubble .panel{position:relative;background:linear-gradient(180deg,#2b1d33 0%,#1a1120 100%);
  border:2px solid #f0a2c0;border-radius:13px;
  box-shadow:0 3px 0 rgba(0,0,0,.5),0 12px 26px rgba(0,0,0,.42),inset 0 0 0 1px rgba(255,255,255,.06);
  padding:.66em .92em .75em;min-width:10em;max-width:22.3em;
  transform:rotate(-.7deg)}
#dshfam-bubble .head{display:flex;align-items:center;gap:.5em;margin-bottom:.25em}
#dshfam-bubble .name{font-weight:700;font-size:.96em;letter-spacing:.04em;color:#ffd3e4}
#dshfam-bubble .tag{font-size:.87em;line-height:1;padding:.18em .45em;border-radius:5px;
  background:#43172c;color:#ff9ec0;border:1px solid #a33a5f;white-space:nowrap}
#dshfam-bubble .text{font-size:1em;line-height:1.55;color:#f9eef4;
  word-break:break-word;white-space:pre-wrap}
#dshfam-bubble .foot{margin-top:.42em;padding-top:.42em;border-top:1px dashed #6b3f57;
  font:.87em/1.45 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#c9a7bb;
  display:grid;grid-template-columns:auto auto;gap:.1em .9em;justify-content:start;
  font-variant-numeric:tabular-nums}
#dshfam-bubble .foot b{color:#ff85ac;font-weight:700}
#dshfam-bubble .tail{position:absolute;left:50%;width:0;height:0;
  border:7px solid transparent;transform:translateX(-50%)}
#dshfam-bubble[data-pos="above"] .tail{border-top-color:#f0a2c0;bottom:-15px}
#dshfam-bubble[data-pos="below"] .tail{border-bottom-color:#f0a2c0;top:-15px}
#dshfam-bubble .meter{margin-top:.5em;height:5px;border-radius:3px;background:#341c2b;
  border:1px solid #5a3350;overflow:hidden}
#dshfam-bubble .meter i{display:block;height:100%;background:linear-gradient(90deg,#ff5f9e,#ffb1cd);
  transition:width .4s ease}
#dshfam-bubble[data-state="in"] .panel{animation:dshfam-pop .17s ease-out}
#dshfam-bubble[data-state="out"]{opacity:0;transition:opacity .18s ease}
@keyframes dshfam-pop{from{transform:rotate(-.7deg) scale(.9);opacity:.3}
  to{transform:rotate(-.7deg) scale(1);opacity:1}}
`;
  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const el2 = document.createElement("style");
    el2.id = STYLE_ID;
    el2.textContent = BUBBLE_CSS;
    document.head.appendChild(el2);
  }
  function createBubble(opts) {
    const anchorRect = opts.anchorRect;
    const settings2 = opts.settings;
    ensureStyle();
    const root = document.createElement("div");
    root.id = "dshfam-bubble";
    root.dataset.pos = "above";
    root.dataset.state = "out";
    root.style.opacity = "0";
    root.style.display = "none";
    const panel = document.createElement("div");
    panel.className = "panel";
    root.appendChild(panel);
    const tail = document.createElement("div");
    tail.className = "tail";
    panel.appendChild(tail);
    const head = document.createElement("div");
    head.className = "head";
    panel.appendChild(head);
    const nameEl = document.createElement("span");
    nameEl.className = "name";
    nameEl.textContent = "\u68B5\xB7\u91BA\u513F";
    head.appendChild(nameEl);
    const tagEl = document.createElement("span");
    tagEl.className = "tag";
    tagEl.style.display = "none";
    head.appendChild(tagEl);
    const textEl = document.createElement("div");
    textEl.className = "text";
    panel.appendChild(textEl);
    const meterEl = document.createElement("div");
    meterEl.className = "meter";
    meterEl.style.display = "none";
    meterEl.title = "\u9189\u5EA6 = \u5F53\u524D\u6FC0\u6D3B\u4F1A\u8BDD\u7684\u4E0A\u4E0B\u6587\u4F7F\u7528\u91CF\uFF08%\uFF09\uFF0C\u8D8A\u6EE1\u8D8A\u4E0A\u5934\uFF0C\u89E6\u53D1\u4E0A\u4E0B\u6587\u538B\u7F29\u4F1A\u5410\u9152\u9192\u9152";
    const meterFill = document.createElement("i");
    meterEl.appendChild(meterFill);
    panel.appendChild(meterEl);
    const footEl = document.createElement("div");
    footEl.className = "foot";
    footEl.style.display = "none";
    panel.appendChild(footEl);
    const renderUsage = opts.usage && createUsage(panel, "bubble");
    let hideTimer = 0;
    let visible = false;
    let current = null;
    function mount() {
      if (root.parentNode) return;
      (document.body || document.documentElement).appendChild(root);
    }
    function position() {
      const rect = anchorRect();
      if (!rect) return;
      if (renderUsage) renderUsage(opts.usage(), settings2);
      const scale = clamp(Number(settings2.bubbleScale) / 100, 0.5, 2);
      root.style.fontSize = 12 * scale + "px";
      root.style.display = "block";
      const box = root.getBoundingClientRect();
      const gap = 10;
      const spaceAbove = rect.top - gap;
      const below = spaceAbove < box.height + 8;
      root.dataset.pos = below ? "below" : "above";
      const top = below ? Math.min(window.innerHeight - box.height - 8, rect.bottom + gap) : Math.max(8, rect.top - gap - box.height);
      const wanted = rect.left + rect.width / 2 - box.width / 2;
      const left = clamp(wanted, 8, Math.max(8, window.innerWidth - box.width - 8));
      root.style.left = Math.round(left) + "px";
      root.style.top = Math.round(top) + "px";
      tail.style.left = Math.round(clamp(rect.left + rect.width / 2 - left, 14, box.width - 14)) + "px";
    }
    function hide() {
      if (!visible) return;
      visible = false;
      current = null;
      if (hideTimer) {
        clearTimeout(hideTimer);
        hideTimer = 0;
      }
      root.dataset.state = "out";
      root.style.opacity = "0";
      setTimeout(function() {
        if (!visible) root.style.display = "none";
      }, 190);
    }
    function render(payload) {
      textEl.textContent = payload.text || "";
      if (payload.tag) {
        tagEl.textContent = payload.tag;
        tagEl.style.display = "";
      } else {
        tagEl.style.display = "none";
      }
      setMeter(payload.meter);
      if (payload.foot && !renderUsage) {
        footEl.style.display = "";
        footEl.innerHTML = payload.foot;
      } else {
        footEl.style.display = "none";
      }
    }
    function durationFor(text, extra) {
      const chars = String(text || "").length;
      return clamp(2600 + chars * 128 + (extra || 0), 3200, 11e3);
    }
    function show(payload) {
      mount();
      current = payload;
      render(payload);
      position();
      root.style.display = "block";
      root.dataset.state = "in";
      root.style.opacity = "1";
      visible = true;
      if (hideTimer) {
        clearTimeout(hideTimer);
        hideTimer = 0;
      }
      if (settings2.bubblePersist) return 0;
      const dwell = Number(settings2.bubbleDwell);
      const ms = Number(payload.duration) > 0 ? Number(payload.duration) : Number.isFinite(dwell) && dwell > 0 ? Math.round(dwell * 1e3) : durationFor(payload.text);
      hideTimer = setTimeout(hide, ms);
      return ms;
    }
    function retime() {
      if (!visible) return 0;
      if (hideTimer) {
        clearTimeout(hideTimer);
        hideTimer = 0;
      }
      if (settings2.bubblePersist) return 0;
      const dwell = Number(settings2.bubbleDwell);
      const ms = Number.isFinite(dwell) && dwell > 0 ? Math.round(dwell * 1e3) : durationFor(current && current.text);
      hideTimer = setTimeout(hide, Math.max(600, ms));
      return ms;
    }
    function extend(ms) {
      if (!visible || settings2.bubblePersist) return;
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = setTimeout(hide, Math.max(600, Number(ms) || 1200));
    }
    function follow() {
      if (!visible) return;
      position();
    }
    function setMeter(value) {
      meterEl.style.display = value == null ? "none" : "";
      meterFill.style.width = clamp(Number(value) || 0, 0, 100) + "%";
    }
    function setTag(text, meter) {
      if (meter !== void 0) setMeter(meter);
      if (!text) return;
      tagEl.textContent = text;
      tagEl.style.display = "";
    }
    function dispose() {
      hide();
      if (root.parentNode) root.parentNode.removeChild(root);
    }
    return {
      show,
      hide,
      follow,
      retime,
      extend,
      setTag,
      dispose,
      get visible() {
        return visible;
      },
      get current() {
        return current;
      }
    };
  }

  // assets/src/ui/panel.js
  var STYLE_ID2 = "dshfam-panel-style";
  var PANEL_CSS = USAGE_CSS("#dshfam-panel") + `
#dshfam-panel{position:fixed;z-index:2147482010;width:236px;
  font:12px/1.45 ui-sans-serif,system-ui,"PingFang SC","Microsoft YaHei",sans-serif;
  color:#ecd9e6;background:linear-gradient(180deg,#2b1d33,#1a1120);
  border:2px solid #f0a2c0;border-radius:14px;
  box-shadow:0 4px 0 rgba(0,0,0,.5),0 16px 32px rgba(0,0,0,.45);
  padding:10px 12px 11px;overflow:auto;max-height:min(72vh,520px);
  color-scheme:dark;scrollbar-width:thin;scrollbar-color:#7d3f5c transparent}
#dshfam-panel::-webkit-scrollbar{width:10px}
#dshfam-panel::-webkit-scrollbar-track{background:transparent}
#dshfam-panel::-webkit-scrollbar-thumb{background:#6f3b55;border-radius:999px;
  border:2px solid transparent;background-clip:content-box}
#dshfam-panel::-webkit-scrollbar-thumb:hover{background:#a9507a;background-clip:content-box}
#dshfam-panel h4{margin:0 0 8px;font-size:12px;font-weight:700;color:#ffd3e4;
  display:flex;align-items:center;justify-content:space-between}
#dshfam-panel h4 em{font-style:normal;font-size:9.5px;color:#a9829a;font-weight:400}
#dshfam-panel .row{display:flex;align-items:center;gap:8px;margin:7px 0}
#dshfam-panel .row>label{flex:0 0 62px;color:#c9a7bb;font-size:11px}
#dshfam-panel .row>input[type=range]{flex:1;min-width:0;accent-color:#ff6f9e;height:16px}
#dshfam-panel .row>output{flex:0 0 38px;text-align:right;font:10.5px/1 ui-monospace,monospace;color:#ff9ec0}
#dshfam-panel .seg{display:flex;flex:1;gap:3px}
#dshfam-panel .seg button{flex:1;padding:3px 0;font-size:10.5px;cursor:pointer;
  background:#3a2438;color:#d8b9c9;border:1px solid #6b3f57;border-radius:6px}
#dshfam-panel .seg button[data-on="1"]{background:#8d2b52;color:#fff3f8;border-color:#f0a2c0}
#dshfam-panel .acts{display:flex;gap:6px;margin-top:10px}
#dshfam-panel .acts button{flex:1;padding:5px 0;font-size:11px;cursor:pointer;border-radius:7px;
  background:#3a2438;color:#eccfe0;border:1px solid #6b3f57}
#dshfam-panel .acts button:hover{background:#4b2c46}
#dshfam-panel .acts button.primary{background:#8d2b52;border-color:#f0a2c0;color:#fff3f8}
#dshfam-panel .switch{position:relative;flex:0 0 auto;box-sizing:border-box;
  width:44px;height:24px;margin-left:auto;cursor:pointer}
#dshfam-panel .switch input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
#dshfam-panel .switch .track{position:absolute;inset:0;border-radius:999px;
  background:#3a3243;box-shadow:inset 0 0 0 1px rgba(255,255,255,.08);transition:background .18s ease}
#dshfam-panel .switch .knob{position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;
  background:#9a91a4;box-shadow:0 1px 2px rgba(0,0,0,.45);
  transition:left .18s ease,background .18s ease}
#dshfam-panel .switch input:checked ~ .track{background:#ff6f9e}
#dshfam-panel .switch input:checked ~ .knob{left:calc(100% - 21px);background:#fff}
#dshfam-panel .switch input:focus-visible ~ .track{outline:1px solid #ff9ec0;outline-offset:2px}
#dshfam-panel .row[data-disabled="1"]{opacity:.42}
#dshfam-panel .row[data-disabled="1"] input[type=range]{cursor:not-allowed}
#dshfam-panel .hint{font-size:11px;color:#b9a0ae;line-height:1.45;margin-top:8px}
#dshfam-panel .hint b{color:#ffc4da;font-weight:700}
#dshfam-panel button:focus-visible,#dshfam-panel input:focus-visible{
  outline:1px solid #ff9ec0;outline-offset:1px}
`;
  function ensureStyle2() {
    if (document.getElementById(STYLE_ID2)) return;
    const el2 = document.createElement("style");
    el2.id = STYLE_ID2;
    el2.textContent = PANEL_CSS;
    document.head.appendChild(el2);
  }
  function el(tag, css, props) {
    const node = document.createElement(tag);
    if (css) node.style.cssText = css;
    if (props) Object.assign(node, props);
    return node;
  }
  function createPanel(opts) {
    const getSettings = opts.getSettings;
    const onChange = opts.onChange;
    const onAction = opts.onAction;
    const anchorRect = opts.anchorRect;
    const mirrorText = opts.mirrorText || { auto: "\u81EA\u52A8", always: "\u603B\u662F", never: "\u4ECE\u4E0D" };
    ensureStyle2();
    const root = el("div", null);
    root.id = "dshfam-panel";
    root.style.display = "none";
    const title = el("h4", null);
    title.textContent = "\u68B5\xB7\u91BA\u513F";
    const titleNote = el("em", null);
    titleNote.textContent = opts.titleNote || "\u4E07\u9B54\u6BBF\u5427\u53F0";
    title.appendChild(titleNote);
    root.appendChild(title);
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", "\u68B5\xB7\u91BA\u513F\u8BBE\u7F6E");
    const renderUsage = opts.usage && createUsage(root, "panel", opts.onUsageAction);
    function refreshUsage() {
      if (renderUsage) renderUsage(opts.usage());
    }
    const controls = {};
    function slider(key, label, min, max, step, format) {
      const row = el("div", "");
      row.className = "row";
      const lab = el("label", null);
      lab.textContent = label;
      const input = el("input");
      input.type = "range";
      input.setAttribute("aria-label", label);
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      const out = el("output");
      input.addEventListener("input", function() {
        const v = Number(input.value);
        out.value = format ? format(v) : String(v);
        onChange({ [key]: v });
      });
      row.appendChild(lab);
      row.appendChild(input);
      row.appendChild(out);
      root.appendChild(row);
      controls[key] = { input, out, format, row };
      return row;
    }
    function toggle(key, label) {
      const row = el("div", "");
      row.className = "row";
      const lab = el("label", null);
      lab.textContent = label;
      const wrap = el("label", null);
      wrap.className = "switch";
      const input = el("input");
      input.type = "checkbox";
      input.setAttribute("aria-label", label);
      input.addEventListener("change", function() {
        onChange({ [key]: !!input.checked });
        sync();
      });
      const track = el("span", null);
      track.className = "track";
      const knob = el("span", null);
      knob.className = "knob";
      wrap.appendChild(input);
      wrap.appendChild(track);
      wrap.appendChild(knob);
      row.appendChild(lab);
      row.appendChild(wrap);
      root.appendChild(row);
      controls[key] = { input };
      return row;
    }
    function segmented(key, label, options, names = mirrorText) {
      const row = el("div", "");
      row.className = "row";
      const lab = el("label", null);
      lab.textContent = label;
      const seg = el("div", "");
      seg.className = "seg";
      seg.dataset.key = key;
      const buttons = {};
      for (const value of options) {
        const b = el("button");
        b.type = "button";
        b.textContent = names[value] || value;
        b.dataset.value = value;
        b.addEventListener("click", function() {
          onChange({ [key]: value });
          sync();
        });
        seg.appendChild(b);
        buttons[value] = b;
      }
      row.appendChild(lab);
      row.appendChild(seg);
      root.appendChild(row);
      controls[key] = { buttons };
      return row;
    }
    if (opts.sourceLabels) segmented("source", "\u72B6\u6001\u8DDF\u968F", Object.keys(opts.sourceLabels), opts.sourceLabels);
    slider("size", "\u5927\u5C0F", 0.5, 2.2, 0.05, function(v) {
      return Math.round(v * 100) + "%";
    });
    slider("opacity", "\u900F\u660E\u5EA6", 0.25, 1, 0.05, function(v) {
      return Math.round(v * 100) + "%";
    });
    slider("bubbleScale", "\u6C14\u6CE1\u5927\u5C0F", 50, 200, 5, function(v) {
      return v + "%";
    });
    slider("bubbleDwell", "\u6C14\u6CE1\u9A7B\u7559", 0, 20, 1, function(v) {
      return v === 0 ? "\u81EA\u52A8" : v + "s";
    });
    slider("snapStrength", "\u5438\u9644\u5F3A\u5EA6", 0, 200, 10, function(v) {
      return v === 0 ? "\u5173" : v + "%";
    });
    slider("volume", "\u97F3\u91CF", 0, 1, 0.05, function(v) {
      return Math.round(v * 100) + "%";
    });
    toggle("bubble", "\u663E\u793A\u6C14\u6CE1");
    if (opts.usage) {
      toggle("bubbleTitle", "\u6C14\u6CE1\u4F1A\u8BDD\u540D");
      toggle("bubbleUsage", "\u6C14\u6CE1\u7528\u91CF");
    }
    toggle("bubblePersist", "\u5E38\u9A7B\u6C14\u6CE1");
    toggle("sound", "\u97F3\u6548");
    toggle("scoot", "\u79FB\u52A8\u5F69\u86CB");
    if (opts.desktop) {
      toggle("topmost", "\u59CB\u7EC8\u7F6E\u9876");
      toggle("claudeOnly", "\u4EC5\u968F Claude \u663E\u793A");
      toggle("quotaDrunk", "\u9189\u5EA6\u6309 5 \u5C0F\u65F6\u989D\u5EA6");
      if (opts.contextLabels) segmented("context", "\u4E0A\u4E0B\u6587\u7A97\u53E3", opts.contextOrder || Object.keys(opts.contextLabels), opts.contextLabels);
      toggle("autostart", "\u5F00\u673A\u81EA\u542F");
    }
    function syncDwellLock() {
      const dwell = controls.bubbleDwell;
      const persist = controls.bubblePersist;
      if (!dwell || !persist) return;
      const locked = !!persist.input.checked;
      dwell.input.disabled = locked;
      dwell.row.dataset.disabled = locked ? "1" : "0";
      dwell.out.value = locked ? "\u5E38\u9A7B" : dwell.format(Number(dwell.input.value));
    }
    if (controls.bubblePersist && controls.bubbleDwell) {
      controls.bubblePersist.input.addEventListener("change", syncDwellLock);
      syncDwellLock();
    }
    segmented("mirror", "\u955C\u50CF", ["auto", "always", "never"]);
    const acts = el("div", "");
    acts.className = "acts";
    if (opts.onLines) {
      const edit = el("button");
      edit.type = "button";
      edit.textContent = "\u53F0\u8BCD\u5E93";
      edit.addEventListener("click", opts.onLines);
      acts.appendChild(edit);
    }
    if (!opts.desktop) {
      const bBill = el("button");
      bBill.type = "button";
      bBill.textContent = "\u62A5\u8D26";
      bBill.addEventListener("click", function() {
        onAction("bill");
      });
      acts.appendChild(bBill);
    }
    const bResetPos = el("button");
    bResetPos.type = "button";
    bResetPos.textContent = "\u5F52\u4F4D";
    bResetPos.addEventListener("click", function() {
      onAction("resetPosition");
    });
    const bDone = el("button");
    bDone.type = "button";
    bDone.className = "primary";
    bDone.textContent = "\u5B8C\u6210";
    bDone.addEventListener("click", function() {
      close();
    });
    acts.appendChild(bResetPos);
    if (opts.desktop && opts.onSleep) {
      const doze = el("button");
      doze.type = "button";
      doze.textContent = "\u4F11\u7720";
      doze.title = "\u85CF\u5230\u6258\u76D8\uFF0C\u6253\u5F00 Claude \u65F6\u81EA\u52A8\u51FA\u73B0";
      doze.addEventListener("click", function() {
        close();
        opts.onSleep();
      });
      acts.appendChild(doze);
    }
    if (opts.onExit) {
      const exit = el("button");
      exit.type = "button";
      exit.textContent = "\u9000\u51FA";
      exit.addEventListener("click", opts.onExit);
      acts.appendChild(exit);
    }
    acts.appendChild(bDone);
    root.appendChild(acts);
    const hint = el("div", "");
    hint.className = "hint";
    if (opts.hint) hint.textContent = opts.hint;
    else hint.innerHTML = "\u4F59\u989D\u9608\u503C\u3001\u95F2\u65F6\u642D\u8BDD\u548C\u53F0\u8BCD\u5E93\u5728 <b>DSH \u8BBE\u7F6E \u2192 \u68B5\xB7\u91BA\u513F</b> \u91CC\u8C03\u54E6\uFF0C\u4EB2\u7231\u7684\u3002";
    root.appendChild(hint);
    function sync() {
      refreshUsage();
      const s = getSettings();
      for (const key of ["size", "opacity", "bubbleScale", "bubbleDwell", "snapStrength", "volume"]) {
        const c = controls[key];
        if (!c) continue;
        c.input.value = String(s[key]);
        c.out.value = c.format ? c.format(Number(s[key])) : String(s[key]);
      }
      for (const key of ["bubble", "bubbleTitle", "bubbleUsage", "bubblePersist", "sound", "scoot", "topmost", "claudeOnly", "quotaDrunk", "autostart"]) {
        const c = controls[key];
        if (!c) continue;
        c.input.checked = !!s[key];
      }
      syncDwellLock();
      for (const key of ["mirror", "source", "context"]) {
        const seg = controls[key];
        if (!seg) continue;
        for (const value of Object.keys(seg.buttons)) {
          seg.buttons[value].dataset.on = s[key] === value ? "1" : "0";
          seg.buttons[value].setAttribute("aria-pressed", String(s[key] === value));
        }
      }
    }
    let open = false;
    function place() {
      const rect = anchorRect();
      if (!rect) return;
      const box = root.getBoundingClientRect();
      const gap = 14;
      let left = rect.right + gap;
      if (left + box.width > window.innerWidth - 8) left = rect.left - gap - box.width;
      left = clamp(left, 8, Math.max(8, window.innerWidth - box.width - 8));
      let top = rect.top + rect.height / 2 - box.height / 2;
      top = clamp(top, 8, Math.max(8, window.innerHeight - box.height - 8));
      root.style.left = Math.round(left) + "px";
      root.style.top = Math.round(top) + "px";
    }
    function show() {
      if (!root.parentNode) (document.body || document.documentElement).appendChild(root);
      root.style.display = "block";
      open = true;
      sync();
      place();
    }
    function close() {
      const wasOpen = open;
      open = false;
      root.style.display = "none";
      if (wasOpen && opts.onClose) opts.onClose();
    }
    function togglePanel() {
      if (open) close();
      else show();
    }
    function contains(target) {
      return !!(root && target && root.contains(target));
    }
    function dispose() {
      if (root.parentNode) root.parentNode.removeChild(root);
    }
    return {
      show,
      close,
      toggle: togglePanel,
      contains,
      sync,
      refreshUsage,
      place,
      dispose,
      setTitleNote(text) {
        titleNote.textContent = text;
      },
      get element() {
        return root;
      },
      get isOpen() {
        return open;
      }
    };
  }

  // assets/src/input/drag.js
  var SHIELD_ID = "dshfam-drag-shield";
  var STYLE_ID3 = "dshfam-drag-style";
  var BLOCK_EVENTS = ["mousedown", "selectstart", "dragstart"];
  var TOUCH_OPTS = { capture: true, passive: false };
  function createDrag(deps) {
    const hitTest = deps.hitTest;
    const pet = deps.pet;
    const host = deps.host;
    const clampPos = deps.clampPos;
    const applyPosition = deps.applyPosition;
    const settle = deps.settle;
    const followBubble = deps.followBubble;
    const refreshBubble = deps.refreshBubble;
    const onClick = deps.onClick;
    const onLongNothing = deps.onLongNothing;
    const openPanel = deps.openPanel;
    const closePanel = deps.closePanel;
    const panelIsOpen = deps.panelIsOpen;
    const insidePanel = deps.insidePanel;
    const isRunning = deps.isRunning || function() {
      return true;
    };
    const listeners = [];
    function listen(target, type, fn, opts) {
      target.addEventListener(type, fn, opts);
      listeners.push([target, type, fn, opts]);
    }
    let drag = null;
    let dragShield = null;
    let dragStyle = null;
    let swallowClick = false;
    function blockDragEvent(e) {
      e.preventDefault();
      e.stopPropagation();
    }
    function ensureDragStyle() {
      if (dragStyle || !document.head) return;
      dragStyle = document.createElement("style");
      dragStyle.id = STYLE_ID3;
      dragStyle.textContent = [
        "html.dshfam-dragging,html.dshfam-dragging body{",
        "-webkit-user-select:none !important;user-select:none !important;cursor:grabbing !important}",
        "html.dshfam-dragging *{cursor:grabbing !important}",
        "html.dshfam-dragging img,html.dshfam-dragging a{-webkit-user-drag:none !important}",
        "html.dshfam-dragging{touch-action:none !important;overscroll-behavior:contain}"
      ].join("");
      document.head.appendChild(dragStyle);
    }
    function beginDragLock(e) {
      ensureDragStyle();
      document.documentElement.classList.add("dshfam-dragging");
      if (!dragShield) {
        dragShield = document.createElement("div");
        dragShield.id = SHIELD_ID;
        dragShield.setAttribute("aria-hidden", "true");
        dragShield.style.cssText = [
          "position:fixed",
          "left:0",
          "top:0",
          "width:100%",
          "height:100%",
          "z-index:2147483000",
          "pointer-events:auto",
          "cursor:grabbing",
          "background:transparent",
          "touch-action:none"
        ].join(";");
        (document.body || document.documentElement).appendChild(dragShield);
      }
      for (const type of BLOCK_EVENTS) window.addEventListener(type, blockDragEvent, true);
      window.addEventListener("touchmove", blockDragEvent, TOUCH_OPTS);
      if (e) {
        try {
          e.preventDefault();
        } catch (err) {
        }
        try {
          e.stopImmediatePropagation();
        } catch (err) {
        }
      }
    }
    function endDragLock() {
      document.documentElement.classList.remove("dshfam-dragging");
      for (const type of BLOCK_EVENTS) window.removeEventListener(type, blockDragEvent, true);
      window.removeEventListener("touchmove", blockDragEvent, TOUCH_OPTS);
      if (dragShield && dragShield.parentNode) dragShield.parentNode.removeChild(dragShield);
      dragShield = null;
    }
    listen(window, "pointerdown", function(e) {
      if (!isRunning()) return;
      swallowClick = false;
      if (insidePanel(e.target)) return;
      if (e.button !== 0) return;
      if (!hitTest(e.clientX, e.clientY)) {
        if (panelIsOpen()) closePanel();
        return;
      }
      beginDragLock(e);
      const closedPanel = panelIsOpen();
      if (closedPanel) closePanel();
      drag = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        originX: pet.pos.x,
        originY: pet.pos.y,
        moved: false,
        passive: closedPanel
      };
      if (!closedPanel) host.style.transition = "none";
    }, true);
    listen(window, "pointermove", function(e) {
      if (!drag || e.pointerId !== drag.pointerId) return;
      if (e.cancelable) {
        try {
          e.preventDefault();
        } catch (err) {
        }
      }
      if (drag.passive) return;
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (!drag.moved && dx * dx + dy * dy >= DRAG_THRESHOLD_SQ) drag.moved = true;
      if (!drag.moved) return;
      pet.pos = clampPos(drag.originX + dx, drag.originY + dy);
      applyPosition();
      if (followBubble) followBubble();
    }, true);
    function endDrag(e) {
      if (!drag || e && e.pointerId !== drag.pointerId) return;
      const wasDrag = drag.moved;
      const passive = drag.passive;
      drag = null;
      endDragLock();
      if (e) updateGrabCursor(e);
      swallowClick = !(e && e.type === "pointercancel");
      if (passive) return;
      host.style.transition = "opacity .35s ease";
      if (wasDrag) {
        settle();
        if (refreshBubble) refreshBubble();
      } else {
        onClick();
      }
    }
    function cancelDrag() {
      setGrabCursor(false);
      if (!drag) return;
      const wasDrag = drag.moved;
      drag = null;
      endDragLock();
      host.style.transition = "opacity .35s ease";
      if (wasDrag) {
        settle();
        if (refreshBubble) refreshBubble();
      }
    }
    let grabCursor = false;
    let cursorRaf = 0;
    function setGrabCursor(on) {
      if (grabCursor === on) return;
      grabCursor = on;
      try {
        document.documentElement.style.cursor = on ? "grab" : "";
      } catch (err) {
      }
    }
    function updateGrabCursor(e) {
      if (!e || drag) return;
      if (!isRunning() || insidePanel(e.target)) {
        setGrabCursor(false);
        return;
      }
      setGrabCursor(hitTest(e.clientX, e.clientY));
    }
    listen(window, "mousemove", function(e) {
      if (cursorRaf) return;
      cursorRaf = requestAnimationFrame(function() {
        cursorRaf = 0;
        updateGrabCursor(e);
      });
    }, true);
    listen(window, "pointerup", endDrag, true);
    listen(window, "pointercancel", endDrag, true);
    listen(window, "blur", cancelDrag);
    listen(window, "click", function(e) {
      if (!swallowClick) return;
      swallowClick = false;
      if (insidePanel(e.target)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);
    listen(document, "contextmenu", function(e) {
      if (!isRunning()) return;
      if (insidePanel(e.target)) return;
      if (!hitTest(e.clientX, e.clientY)) return;
      e.preventDefault();
      openPanel();
    }, true);
    listen(document, "keydown", function(e) {
      if (e.key === "Escape" && panelIsOpen()) closePanel();
    }, true);
    function dispose() {
      cancelDrag();
      for (const [target, type, fn, opts] of listeners) {
        try {
          target.removeEventListener(type, fn, opts);
        } catch (err) {
        }
      }
      listeners.length = 0;
      if (dragShield && dragShield.parentNode) dragShield.parentNode.removeChild(dragShield);
      dragShield = null;
      if (dragStyle && dragStyle.parentNode) dragStyle.parentNode.removeChild(dragStyle);
      dragStyle = null;
      setGrabCursor(false);
      if (cursorRaf) {
        cancelAnimationFrame(cursorRaf);
        cursorRaf = 0;
      }
      try {
        document.documentElement.classList.remove("dshfam-dragging");
      } catch (err) {
      }
    }
    return { isDragging: function() {
      return !!drag;
    }, cancelDrag, dispose };
  }

  // assets/src/io/state.js
  var POLL_ACTIVE_MS = 1e3;
  var FETCH_TIMEOUT_MS = 4e3;
  async function fetchJson(url, init) {
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(function() {
      ctrl.abort();
    }, FETCH_TIMEOUT_MS) : 0;
    try {
      const res = await fetch(url, Object.assign({ cache: "no-store", signal: ctrl ? ctrl.signal : void 0 }, init || {}));
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  function createState(deps) {
    const onState = deps.onState || function() {
    };
    const onUnavailable = deps.onUnavailable || function() {
    };
    const onEvent = deps.onEvent || function() {
    };
    let prev = null;
    let timer = 0;
    let interval = POLL_ACTIVE_MS;
    let inflight = false;
    let lastState = null;
    let disposed = false;
    let failStreak = 0;
    function diff(s) {
      if (s.desktopActive || prev && prev.desktopActive) {
        prev = s;
        return;
      }
      if (!prev) {
        if (s.balance && s.balance.ok && s.balance.low) onEvent("lowBalance", s);
        prev = s;
        return;
      }
      if (s.work && prev.work && s.work.mode !== prev.work.mode) {
        onEvent("work", { mode: s.work.mode, prev: prev.work.mode });
      }
      if (s.tools && prev.tools) {
        if (s.tools.ok > prev.tools.ok) onEvent("toolOk", s.tools);
        if (s.tools.fail > prev.tools.fail) onEvent("toolFail", s.tools);
      }
      if (s.errors && prev.errors && s.errors.count > prev.errors.count) {
        onEvent("error", s.errors);
      }
      if (s.compaction && prev.compaction && s.compaction.seq > prev.compaction.seq) {
        onEvent("compaction", s.compaction);
      }
      if (s.turnEnd && prev.turnEnd && s.turnEnd.seq > prev.turnEnd.seq) {
        onEvent("turnEnd", s.turnEnd);
      }
      if (s.topUpSeq > prev.topUpSeq) onEvent("topUp", s);
      if (s.periodSeq > prev.periodSeq) onEvent("period", { period: s.period, prev: prev.period });
      const wasLow = !!(prev.balance && prev.balance.ok && prev.balance.low);
      const isLow = !!(s.balance && s.balance.ok && s.balance.low);
      if (!wasLow && isLow) onEvent("lowBalance", s);
      if (wasLow && !isLow) onEvent("balanceRecovered", s);
      const curSpend = s.spend.focusTokens !== void 0 ? s.spend.focusTokens : s.spend.tokensToday;
      const prevSpend = prev.spend.focusTokens !== void 0 ? prev.spend.focusTokens : prev.spend.tokensToday;
      const dTokens = (curSpend || 0) - (prevSpend || 0);
      if (dTokens > 0) onEvent("spend", { deltaTokens: dTokens, spend: s.spend });
      const wasLevel = prev.drunk && prev.drunk.level || 0;
      const isLevel = s.drunk && s.drunk.level || 0;
      if (isLevel > wasLevel) onEvent("drunkUp", { level: isLevel, from: wasLevel, drunk: s.drunk });
      prev = s;
    }
    async function poll() {
      if (disposed || inflight) return;
      inflight = true;
      try {
        const pct = deps.contextPercent?.();
        const headers = Number.isFinite(pct) ? { "X-Fam-Context": String(Math.round(pct)) } : {};
        const title = deps.contextTitle?.();
        if (title) headers["X-Fam-Title"] = encodeURIComponent(Array.from(title).slice(0, 120).join(""));
        const sid = deps.contextSession?.();
        headers["X-Fam-Session"] = sid ? encodeURIComponent(String(sid)) : "";
        const s = await fetchJson(STATE_URL, { headers });
        if (disposed) return;
        failStreak = 0;
        lastState = s;
        onState(s);
        diff(s);
      } catch (err) {
        if (disposed) return;
        failStreak++;
        onUnavailable();
        if (failStreak === 1) warn("\u62C9 /state \u5931\u8D25\uFF08\u5BBF\u4E3B\u672A\u5C31\u7EEA\uFF1F\uFF09", err && err.message);
      } finally {
        inflight = false;
      }
    }
    function schedule() {
      if (timer) clearInterval(timer);
      timer = setInterval(poll, interval);
    }
    function setIntervalMs(ms) {
      if (interval === ms) return;
      interval = ms;
      if (!disposed) schedule();
    }
    function start() {
      poll();
      schedule();
      log("\u5F00\u59CB\u8F6E\u8BE2\u5BBF\u4E3B\u72B6\u6001\uFF0C\u95F4\u9694 " + interval + "ms");
    }
    async function loadConfig() {
      try {
        return await fetchJson(CONFIG_URL);
      } catch (err) {
        warn("\u62C9 /config \u5931\u8D25", err && err.message);
        return null;
      }
    }
    async function putConfig(patch) {
      return fetchJson(CONFIG_URL, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch)
      });
    }
    async function loadLines() {
      try {
        return await fetchJson("/dsh-fam/assets/lines.json");
      } catch (err) {
        return null;
      }
    }
    function dispose() {
      disposed = true;
      if (timer) clearInterval(timer);
      timer = 0;
    }
    return {
      start,
      poll,
      dispose,
      setIntervalMs,
      loadConfig,
      putConfig,
      loadLines,
      get state() {
        return lastState;
      }
    };
  }

  // assets/src/core/sfx.js
  var ctx = null;
  var armed = false;
  function arm() {
    armed = true;
  }
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("pointerdown", arm, { capture: true, once: true });
    window.addEventListener("keydown", arm, { capture: true, once: true });
  }
  function audioCtx() {
    if (ctx) return ctx;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    try {
      ctx = new Ctor();
    } catch (err) {
      warn("AudioContext \u521B\u5EFA\u5931\u8D25", err);
      ctx = null;
    }
    return ctx;
  }
  function env(ac, gainValue, start, duration) {
    const g = ac.createGain();
    g.gain.setValueAtTime(1e-4, start);
    g.gain.exponentialRampToValueAtTime(Math.max(1e-4, gainValue), start + 6e-3);
    g.gain.exponentialRampToValueAtTime(1e-4, start + duration);
    return g;
  }
  function tone(ac, out, freq, start, duration, gainValue, type) {
    const osc = ac.createOscillator();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, start);
    const g = env(ac, gainValue, start, duration);
    osc.connect(g);
    g.connect(out);
    osc.start(start);
    osc.stop(start + duration + 0.02);
    return osc;
  }
  function createSfx(getSettings) {
    function enabled() {
      const s = getSettings();
      return !!s.sound;
    }
    function volume() {
      const v = Number(getSettings().volume);
      return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.6;
    }
    function play(name) {
      if (!enabled() || !armed) return;
      const ac = audioCtx();
      if (!ac) return;
      if (ac.state === "suspended") {
        const r = ac.resume();
        if (r && r.catch) r.catch(function() {
        });
      }
      const t = ac.currentTime;
      const vol = volume();
      const out = ac.createGain();
      out.gain.value = 1;
      out.connect(ac.destination);
      try {
        if (name === "clink") {
          tone(ac, out, 2320, t, 0.22, 0.16 * vol);
          tone(ac, out, 3540, t + 4e-3, 0.16, 0.08 * vol);
          tone(ac, out, 4740, t + 8e-3, 0.1, 0.04 * vol);
        } else if (name === "pop") {
          const osc = ac.createOscillator();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(620, t);
          osc.frequency.exponentialRampToValueAtTime(1180, t + 0.055);
          const g = env(ac, 0.09 * vol, t, 0.075);
          osc.connect(g);
          g.connect(out);
          osc.start(t);
          osc.stop(t + 0.09);
        } else if (name === "hic") {
          const osc = ac.createOscillator();
          osc.type = "sawtooth";
          osc.frequency.setValueAtTime(420, t);
          osc.frequency.exponentialRampToValueAtTime(230, t + 0.1);
          const g = env(ac, 0.07 * vol, t, 0.12);
          osc.connect(g);
          g.connect(out);
          osc.start(t);
          osc.stop(t + 0.14);
        }
      } catch (err) {
      }
    }
    function dispose() {
      if (ctx && typeof ctx.close === "function") {
        try {
          ctx.close();
        } catch (err) {
        }
      }
      ctx = null;
    }
    return { play, dispose };
  }

  // assets/src/pet/manifest.json
  var manifest_default = {
    schema: 1,
    source: "Drunken Goddess Reflux - Digital Artworks (DLC)",
    canvas: {
      w: 640,
      h: 524
    },
    fps: 24,
    clips: {
      idle_a: {
        file: "idle_a.webm",
        frames: 48,
        ms: 2e3,
        loop: true,
        note: "\u5F85\u673A\xB7\u6E05\u9192\uFF08\u5FAE\u7B11\u8FCE\u5BBE\uFF0C\u4E3B\u5FAA\u73AF\uFF09"
      },
      lean: {
        file: "lean.webm",
        frames: 24,
        ms: 1e3,
        loop: true,
        note: "\u5F85\u673A\xB7\u4E0A\u5934\uFF08\u8138\u7EA2\u4EA2\u594B\u5598\u6C14\uFF09"
      },
      idle_b2: {
        file: "idle_b2.webm",
        frames: 12,
        ms: 500,
        loop: true,
        note: "\u5F85\u673A\xB7\u4E0A\u5934\uFF08\u5DE6\u53F3\u6447\u6446\u72C2\u6B22\uFF09"
      },
      idle_c1: {
        file: "idle_c1.webm",
        frames: 6,
        ms: 250,
        loop: true,
        note: "\u5F85\u673A\xB7\u70C2\u9189\uFF08\u684C\u5E95\u63A2\u5934\u50BB\u7B11\uFF09"
      },
      idle_c3: {
        file: "idle_c3.webm",
        frames: 6,
        ms: 250,
        loop: true,
        note: "\u5F85\u673A\xB7\u70C2\u9189\uFF08\u6EE1\u8138\u901A\u7EA2\u773C\u795E\u5931\u7126\uFF09"
      },
      deal: {
        file: "deal.webm",
        frames: 13,
        ms: 542,
        loop: true,
        note: "\u601D\u80031\xB7\u4F4E\u9189\u5EA6\uFF08Result_A2\uFF09"
      },
      deal_b: {
        file: "deal_b.webm",
        frames: 13,
        ms: 542,
        loop: true,
        note: "\u601D\u80032\xB7\u9AD8\u9189\u5EA6\uFF08Result_B2\uFF09"
      },
      bow: {
        file: "bow.webm",
        frames: 34,
        ms: 1417,
        loop: false,
        note: "\u8FCE\u5BBE\u97A0\u8EAC\uFF08\u4E07\u9B54\u6BBF\u5F00\u573A\uFF09"
      },
      proposal_a: {
        file: "proposal_a.webm",
        frames: 14,
        ms: 583,
        loop: false,
        note: "\u9080\u676F\xB7\u6E05\u9192\uFF08\u4F38\u624B\u9080\u7EA6\uFF09"
      },
      proposal_b: {
        file: "proposal_b.webm",
        frames: 14,
        ms: 583,
        loop: false,
        note: "\u9080\u676F\xB7\u5FAE\u91BA\uFF08\u8138\u7EA2\u4FCF\u76AE\u9080\u7EA6\uFF09"
      },
      proposal_c: {
        file: "proposal_c.webm",
        frames: 14,
        ms: 583,
        loop: false,
        note: "\u9080\u676F\xB7\u72C2\u9189\uFF08\u6EE1\u8138\u901A\u7EA2\u75F4\u8FF7\u9080\u7EA6\uFF09"
      },
      drink: {
        file: "drink.webm",
        frames: 79,
        ms: 3292,
        loop: false,
        note: "\u559D\u9152\xB7\u6E05\u9192\uFF08\u4F18\u96C5\u62BF\u4E00\u53E3\uFF09"
      },
      drink_a2: {
        file: "drink_a2.webm",
        frames: 86,
        ms: 3583,
        loop: false,
        note: "\u559D\u9152\xB7\u5FAE\u91BA\uFF08\u70C8\u9152\u4E0A\u5934\u7535\u51FB\u6446\u62CD\uFF09"
      },
      drink_b1: {
        file: "drink_b1.webm",
        frames: 63,
        ms: 2625,
        loop: false,
        note: "\u559D\u9152\xB7\u4E0A\u5934\uFF08\u9AD8\u4E3E\u9152\u676F\u4E00\u53E3\u95F7\uFF09"
      },
      drink_b2: {
        file: "drink_b2.webm",
        frames: 70,
        ms: 2917,
        loop: false,
        note: "\u559D\u9152\xB7\u70C2\u9189\uFF08\u8C6A\u996E\u4E0A\u5934\u7535\u51FB\u6446\u62CD\uFF09"
      },
      drink_c1: {
        file: "drink_c1.webm",
        frames: 84,
        ms: 3500,
        loop: false,
        note: "\u559D\u9152\xB7\u72C2\u9189\uFF08\u6B6A\u5012\u4EF0\u5934\u72C2\u704C\uFF09"
      },
      drink_c2: {
        file: "drink_c2.webm",
        frames: 104,
        ms: 4333,
        loop: false,
        note: "\u559D\u9152\xB7\u6781\u75AF\uFF08\u4EF0\u5012\u6EF4\u9152\u878D\u5316\u6251\u5C4F\uFF09"
      },
      cheer: {
        file: "cheer.webm",
        frames: 33,
        ms: 1375,
        loop: false,
        note: "\u4E3E\u676F\xB7\u6E05\u9192\uFF08\u4F18\u96C5\u5E72\u676F\uFF09"
      },
      cheer_b: {
        file: "cheer_b.webm",
        frames: 48,
        ms: 2e3,
        loop: false,
        note: "\u4E3E\u676F\xB7\u4E0A\u5934\uFF08\u6EE1\u8138\u7EEF\u7EA2\u6325\u62F3\u5E72\u676F\uFF09"
      },
      cheer_c1: {
        file: "cheer_c1.webm",
        frames: 34,
        ms: 1417,
        loop: false,
        note: "\u4E3E\u676F\xB7\u72C2\u9189\uFF08\u684C\u5E95\u98DE\u4E3E\u9152\u676F\u5192\u5934\u72C2\u7B11\uFF09"
      },
      cheer_c2: {
        file: "cheer_c2.webm",
        frames: 82,
        ms: 3417,
        loop: false,
        note: "\u4E3E\u676F\xB7\u70C2\u9189\uFF08\u9AD8\u4E3E\u72C2\u6B22\u8DCC\u5750\u684C\u4E0B\uFF09"
      },
      accepted_a: {
        file: "accepted_a.webm",
        frames: 8,
        ms: 333,
        loop: false,
        note: "\u6210\u529F\xB7\u6E05\u9192\uFF08\u6B23\u559C\u8BA4\u53EF\uFF09"
      },
      accepted_b: {
        file: "accepted_b.webm",
        frames: 8,
        ms: 333,
        loop: false,
        note: "\u6210\u529F\xB7\u5FAE\u91BA\uFF08\u8138\u7EA2\u96C0\u8DC3\u8BA4\u53EF\uFF09"
      },
      accepted_c: {
        file: "accepted_c.webm",
        frames: 8,
        ms: 333,
        loop: false,
        note: "\u6210\u529F\xB7\u72C2\u9189\uFF08\u773C\u795E\u53D1\u75AF\u72C2\u559C\uFF09"
      },
      victory: {
        file: "victory.webm",
        frames: 12,
        ms: 500,
        loop: false,
        note: "\u6B22\u547C\xB7\u4E0A\u5934\uFF08\u53CC\u624B\u6307\u67AA\u9B54\u6027\u5927\u7B11\uFF09"
      },
      victory_c: {
        file: "victory_c.webm",
        frames: 23,
        ms: 958,
        loop: false,
        note: "\u6B22\u547C\xB7\u72C2\u9189\uFF08\u63E1\u62F3\u72C2\u821E\u75AF\u766B\u5927\u558A\uFF09"
      },
      cower_a: {
        file: "cower_a.webm",
        frames: 20,
        ms: 833,
        loop: false,
        note: "\u626B\u5174\xB7\u6E05\u9192\uFF08\u62B1\u80F8\u4E0D\u6EE1\uFF09"
      },
      cower_b: {
        file: "cower_b.webm",
        frames: 20,
        ms: 833,
        loop: false,
        note: "\u626B\u5174\xB7\u4E0A\u5934\uFF08\u8138\u7EA2\u59D4\u5C48\u62B1\u80F8\uFF09"
      },
      puke: {
        file: "puke.webm",
        frames: 33,
        ms: 1375,
        loop: false,
        note: "\u5455\u5410\xB7\u6E05\u9192\uFF08\u626D\u5934\u51B2\u5230\u684C\u8FB9\u5410\uFF09"
      },
      puke_hold: {
        file: "puke_hold.webm",
        frames: 23,
        ms: 958,
        loop: false,
        note: "\u5455\u5410\xB7\u5FAE\u91BA\uFF08\u6342\u5634\u5F3A\u5FCD\u53CD\u80C3\uFF09"
      },
      puke_b: {
        file: "puke_b.webm",
        frames: 37,
        ms: 1542,
        loop: false,
        note: "\u5455\u5410\xB7\u4E0A\u5934\uFF08\u6342\u809A\u5F2F\u8170\u5E72\u5455\uFF09"
      },
      puke_c: {
        file: "puke_c.webm",
        frames: 107,
        ms: 4458,
        loop: false,
        note: "\u5455\u5410\xB7\u70C2\u9189\uFF08\u5267\u70C8\u53CD\u80C3\u7206\u53D1\uFF09"
      },
      puke_soul: {
        file: "puke_soul.webm",
        frames: 24,
        ms: 1e3,
        loop: false,
        note: "\u5455\u5410\xB7\u72C2\u9189\uFF08\u5934\u53D1\u5012\u7AD6\u9ED1\u6CE5\u5012\u6D41\u5455\u5FC3\u5410\u9B42\uFF09"
      }
    },
    poster: "poster.png",
    version: "7lpz59"
  };

  // assets/src/main.js
  var MARGIN = 14;
  function startPet(mountContainer, options) {
    const startOpts = options || {};
    const contextSource = startOpts.contextSource || null;
    if (window.__dshFamPet && typeof window.__dshFamPet.dispose === "function") {
      try {
        window.__dshFamPet.dispose();
      } catch (err) {
      }
    }
    window.__dshFamPet = { phase: "boot" };
    loadSettings();
    const seen = loadSeen();
    const canvas = manifest_default.canvas || { w: 640, h: 558 };
    const assetBase = ASSET_BASE;
    const version = manifest_default.version || "1";
    const host = document.createElement("div");
    host.id = "dsh-fam-pet";
    host.style.cssText = [
      "position:fixed",
      "left:0",
      "top:0",
      "z-index:2147482000",
      "pointer-events:none",
      "user-select:none",
      "-webkit-user-select:none",
      "opacity:0",
      "will-change:left,top,opacity",
      "transition:opacity .4s ease",
      "filter:drop-shadow(0 10px 18px rgba(0,0,0,.42))"
    ].join(";");
    const stage = document.createElement("div");
    stage.id = "dsh-fam-pet-stage";
    stage.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;transform-origin:50% 100%";
    host.appendChild(stage);
    const note = document.createElement("div");
    note.style.cssText = "display:none;position:absolute;left:0;bottom:-18px;width:100%;font:10.5px/1.4 ui-sans-serif,system-ui,sans-serif;color:#ff9ab6;text-align:center";
    host.appendChild(note);
    const maskStyle = document.createElement("style");
    maskStyle.id = "dshfam-mask-style";
    maskStyle.textContent = "#dsh-fam-pet-stage{-webkit-mask-image:linear-gradient(to bottom,#000 90%,transparent 100%);mask-image:linear-gradient(to bottom,#000 90%,transparent 100%)}";
    document.head.appendChild(maskStyle);
    function mount() {
      if (document.getElementById("dsh-fam-pet")) return;
      const parent = mountContainer || document.body;
      if (parent) parent.appendChild(host);
    }
    if (document.body) mount();
    else document.addEventListener("DOMContentLoaded", mount, { once: true });
    function fail(text) {
      window.__dshFamPet.phase = "failed";
      window.__dshFamPet.error = text;
      note.textContent = text;
      note.style.display = "block";
      host.style.opacity = "1";
      warn(text);
    }
    const pet = { pos: null, anchor: { h: "right", v: "bottom" }, rx: 1, ry: 1, flipped: false };
    let running = false;
    const player = createPlayer({
      stage,
      manifest: manifest_default,
      baseUrl: assetBase,
      version,
      onEnd: function() {
        machine.onClipEnd();
      },
      onFail: function(src) {
        warn("\u52A8\u753B\u52A0\u8F7D\u5931\u8D25\uFF1A" + src);
      }
    });
    let defaults = BUILTIN;
    let overrides = {};
    let lines = mergeLines(defaults);
    let linesRevision = 0;
    let refreshing = false;
    function updateDialogues(cfg) {
      if (!cfg?.settings || (cfg.linesRevision || 0) < linesRevision) return;
      linesRevision = cfg.linesRevision || 0;
      overrides = cfg.settings.dialogues || {};
      lines = mergeLines(defaults, overrides);
    }
    function onLinesSaved(event) {
      updateDialogues(event.detail);
    }
    window.addEventListener("dshfam-lines-saved", onLinesSaved);
    let lastState = null;
    let activeContext = contextSource && typeof contextSource.getSnapshot === "function" ? contextSource.getSnapshot() : { sessionId: null, percent: null, usedTokens: null, contextWindow: null };
    log("\u4E0A\u4E0B\u6587\u6E90 " + (contextSource ? "\u5DF2\u63A5\u5165" : "\u672A\u63A5\u5165") + " \xB7 \u521D\u59CB\u5360\u7528 " + (activeContext.percent === null ? "\u672A\u77E5" : activeContext.percent + "%"));
    function contextPercent() {
      return activeContext && Number.isFinite(activeContext.percent) ? activeContext.percent : null;
    }
    function drunkPercentNow() {
      const p = contextPercent();
      return p === null ? 0 : p;
    }
    function drunkLevel2() {
      return drunkLevel(drunkPercentNow());
    }
    const machine = createMachine({
      player,
      manifest: manifest_default,
      getDrunkLevel: drunkLevel2,
      getContextPercent: contextPercent,
      baseSwitchMinMs: 400
    });
    let prevCtxSessionId = activeContext && activeContext.sessionId ? activeContext.sessionId : null;
    let prevDrunkLevel = drunkLevel2();
    const unsubContext = contextSource && typeof contextSource.subscribe === "function" ? contextSource.subscribe(function(next) {
      activeContext = next || { sessionId: null, percent: null, usedTokens: null, contextWindow: null };
      log("\u4F1A\u8BDD\u4E0A\u4E0B\u6587\uFF08\u9189\u5EA6\uFF09 " + (activeContext.percent === null ? "\u672A\u77E5" : activeContext.percent + "%") + (activeContext.sessionId ? "" : "\uFF08\u65E0\u6FC0\u6D3B\u4F1A\u8BDD\uFF09"));
      const nextSid = activeContext.sessionId || null;
      const nextLevel = drunkLevel2();
      const sameSession = !!(nextSid && nextSid === prevCtxSessionId);
      const rose = sameSession && nextLevel > prevDrunkLevel;
      prevCtxSessionId = nextSid;
      prevDrunkLevel = nextLevel;
      if (!running) return;
      if (rose) {
        sfx.play("hic");
        const pct = drunkPercentNow();
        const stageLabel = drunkStage(pct).label;
        if (nextLevel >= 4) {
          machine.fire("puke", { soul: true, force: true });
          if (settings.bubble) {
            say("blackout", { tag: "\u5455\u5FC3\u5410\u9B42 \xB7 " + pct.toFixed(0) + "%", meter: pct, force: true });
          }
        } else {
          machine.refreshContextLook();
          if (nextLevel >= 2 && settings.bubble) {
            say("drunk", { tag: stageLabel + " \xB7 " + pct.toFixed(0) + "%", meter: pct });
          }
        }
        return;
      }
      machine.refreshContextLook();
    }) : null;
    const sfx = createSfx(function() {
      return settings;
    });
    function size() {
      return Math.round(BASE_WIDTH * (Number(settings.size) || 1));
    }
    function box() {
      const w = size();
      return { w, h: Math.round(w * (canvas.h / canvas.w)) };
    }
    function viewport() {
      return { w: window.innerWidth, h: window.innerHeight };
    }
    function defaultPos() {
      return defaultAnchoredPos(viewport(), box(), MARGIN);
    }
    function clampPos(x, y) {
      const vp = viewport();
      const b = box();
      return {
        x: clamp(x, -b.w * 0.25, vp.w - b.w * 0.75),
        y: clamp(y, -b.h * 0.2, vp.h - b.h * 0.55)
      };
    }
    function applyPosition() {
      if (!pet.pos) return;
      host.style.left = Math.round(pet.pos.x) + "px";
      host.style.top = Math.round(pet.pos.y) + "px";
    }
    function resolveFlip() {
      const vp = viewport();
      const b = box();
      const cx = (pet.pos ? pet.pos.x : 0) + b.w / 2;
      let flip = false;
      if (settings.mirror === "always") flip = true;
      else if (settings.mirror === "auto") flip = cx > vp.w / 2;
      if (flip === pet.flipped) return;
      pet.flipped = flip;
      stage.style.transform = flip ? "scaleX(-1)" : "none";
    }
    function applyOpacity() {
      host.style.opacity = String(clamp(Number(settings.opacity) || 1, 0.2, 1));
    }
    function commitPlacement(placed, persist) {
      pet.pos = { x: placed.x, y: placed.y };
      pet.anchor = placed.anchor;
      pet.rx = placed.rx;
      pet.ry = placed.ry;
      applyPosition();
      resolveFlip();
      if (persist) {
        savePos({
          x: pet.pos.x,
          y: pet.pos.y,
          flipped: pet.flipped,
          anchor: pet.anchor,
          rx: pet.rx,
          ry: pet.ry
        });
      }
    }
    function reflowPosition(persist) {
      const cur = pet.pos ? { x: pet.pos.x, y: pet.pos.y, anchor: pet.anchor, rx: pet.rx, ry: pet.ry } : null;
      const placed = resolveAnchoredPos(cur, viewport(), box(), settings.snapStrength, MARGIN);
      commitPlacement(placed, !!persist);
    }
    function layout() {
      const b = box();
      host.style.width = b.w + "px";
      host.style.height = b.h + "px";
      applyPosition();
      resolveFlip();
      applyOpacity();
    }
    function settle() {
      const cur = pet.pos || defaultPos();
      const placed = snapPosition(cur.x, cur.y, viewport(), box(), settings.snapStrength, MARGIN);
      host.style.transition = "left .2s ease, top .2s ease, opacity .35s ease";
      commitPlacement(placed, true);
    }
    let hitMask = null;
    function hitTest(clientX, clientY) {
      const rect = host.getBoundingClientRect();
      if (!rect.width || !rect.height) return false;
      let nx = (clientX - rect.left) / rect.width;
      const ny = (clientY - rect.top) / rect.height;
      if (!hitMask) return true;
      if (pet.flipped) nx = 1 - nx;
      return hitMask.hit(nx, ny);
    }
    let lastSayAt = 0;
    let lastForceAt = 0;
    function say(pool, options2) {
      const opts = options2 || {};
      if (!settings.bubble) return null;
      const now = Date.now();
      if (opts.force) {
        if (now - lastForceAt < 4e3) return null;
      } else if (bubble.visible && now - lastSayAt < 1600) {
        return null;
      }
      const list = pickPool(pool);
      if (!list || list.length === 0) return null;
      const text = pick(list);
      lastSayAt = now;
      if (opts.force) lastForceAt = now;
      bubble.show(Object.assign({ text }, opts));
      if (opts.sound !== false) sfx.play("pop");
      return text;
    }
    function pickPool(name) {
      const level = clamp(drunkLevel2(), 0, 4);
      if (name === "interact") {
        const stagePool = INTERACT_BY_LEVEL[level];
        const stageLines = lines[stagePool] || [];
        const extra = level >= 4 ? lines.interactWasted || [] : [];
        const merged = [].concat(stageLines, stageLines, extra, lines.interact || []);
        return merged.length ? merged : lines.idle;
      }
      if (name === "idle") {
        if (level >= 4) return [].concat(lines.blackout || [], lines.drunk || []);
        if (level >= 2) return [].concat(lines.drunk || [], lines.idle || []);
      }
      if (name === "turnEnd" && lines.happy && lines.happy.length && Math.random() < 0.35) {
        return lines.happy;
      }
      if ((name === "toolFail" || name === "turnInterrupted") && lines.sad && lines.sad.length && Math.random() < 0.3) {
        return lines.sad;
      }
      return lines[name] || lines.idle;
    }
    function statusTag() {
      const stageLabel = drunkStage(drunkPercentNow()).label;
      const percent = contextPercent();
      return percent === null ? stageLabel : stageLabel + " " + percent.toFixed(0) + "%";
    }
    function showBill(extraText) {
      if (!settings.bubble) return;
      const text = extraText || pick(pickPool("idle")) || "\u2026\u2026";
      lastSayAt = Date.now();
      bubble.show({
        text,
        tag: statusTag(),
        meter: drunkPercentNow()
      });
      sfx.play("pop");
    }
    function teachOnce() {
      if (seen.teachDone || !settings.bubble) return;
      seen.teachDone = Date.now();
      saveSeen(seen);
      lastSayAt = Date.now();
      lastForceAt = Date.now();
      bubble.show({
        text: "\u6B22\u8FCE\u8BEF\u5165\u4E07\u9B54\u6BBF\uFF0C\u4EB2\u7231\u7684\u2661 \u62D6\u7740\u6211\u5C31\u80FD\u968F\u4FBF\u632A\uFF1B\u53F3\u952E\u70B9\u6211\u80FD\u8C03\u5927\u5C0F\u3001\u97F3\u6548\u548C\u62A5\u8D26\uFF1B\u60F3\u6539\u6211\u7684\u53F0\u8BCD\u548C\u9608\u503C\uFF0C\u53BB\u300CDSH \u8BBE\u7F6E \u2192 \u68B5\xB7\u91BA\u513F\u300D\u5427\uFF1F",
        tag: "\u6B22\u8FCE\u5149\u4E34\u4E07\u9B54\u6BBF"
      });
      sfx.play("pop");
    }
    function anchorRect() {
      const r = host.getBoundingClientRect();
      if (!r.width) return null;
      return r;
    }
    function usage() {
      const s = lastState;
      return [deepseekUsage(s && {
        title: activeContext?.title,
        today: s.spend?.today,
        tokens: s.spend?.tokensToday,
        balance: s.balance?.ok ? s.balance.total : null,
        currency: s.balance?.currency,
        signedOut: s.balance?.signedOut,
        stale: s.balance?.stale,
        period: s.period
      })];
    }
    const bubble = createBubble({
      usage,
      settings,
      anchorRect
    });
    const panel = createPanel({
      usage,
      getSettings: function() {
        return settings;
      },
      onChange: function(patch) {
        applySettings(patch);
      },
      onAction: function(action) {
        if (action === "bill") showBill();
        else if (action === "resetPosition") resetPosition();
      },
      anchorRect
    });
    function applySettings(patch) {
      const sizeChanged = !!(patch && patch.size !== void 0);
      Object.assign(settings, patch);
      saveSettings();
      if (sizeChanged) {
        stopScoot(true);
        host.style.transition = "opacity .35s ease";
      }
      layout();
      if (sizeChanged) reflowPosition(true);
      panel.sync();
      if (bubble.visible) bubble.follow();
      if (patch && ("bubblePersist" in patch || "bubbleDwell" in patch)) bubble.retime();
      if (!settings.bubble) bubble.hide();
    }
    function resetPosition() {
      stopScoot(true);
      host.style.transition = "left .22s ease, top .22s ease, opacity .35s ease";
      commitPlacement(defaultPos(), true);
      if (bubble.visible) bubble.follow();
      if (panel.isOpen) panel.place();
    }
    let scootRaf = 0;
    function stopScoot(restoreTransform) {
      if (scootRaf) {
        cancelAnimationFrame(scootRaf);
        scootRaf = 0;
      }
      if (restoreTransform) {
        stage.style.transform = pet.flipped ? "scaleX(-1)" : "none";
      }
    }
    function scootAcrossScreen() {
      stopScoot(true);
      const vp = viewport();
      const b = box();
      const cur = pet.pos || defaultPos();
      const startX = cur.x;
      const startY = cur.y;
      const onRight = startX + b.w / 2 >= vp.w / 2;
      const nextH = onRight ? "left" : "right";
      const targetPlaced = resolveAnchoredPos(
        { x: startX, y: startY, anchor: { h: nextH, v: pet.anchor ? pet.anchor.v : "bottom" }, rx: nextH === "left" ? 0 : 1, ry: pet.ry },
        vp,
        b,
        settings.snapStrength,
        MARGIN
      );
      const targetX = targetPlaced.x;
      const motion = createScoot(targetX - startX);
      const t0 = performance.now();
      host.style.transition = "opacity .35s ease";
      function step(now) {
        scootRaf = 0;
        if (!running || drag && drag.isDragging()) {
          stopScoot(true);
          return;
        }
        const { progress, transform, done } = motion.frame(now - t0);
        pet.pos = { x: startX + (targetX - startX) * progress, y: startY };
        applyPosition();
        stage.style.transform = transform;
        if (bubble.visible) bubble.follow();
        if (!done) {
          scootRaf = requestAnimationFrame(step);
        } else {
          commitPlacement(targetPlaced, true);
          stage.style.transform = pet.flipped ? "scaleX(-1)" : "none";
          if (bubble.visible) bubble.follow();
        }
      }
      scootRaf = requestAnimationFrame(step);
      return motion.duration;
    }
    function showInteractBubble() {
      if (!settings.bubble) return;
      showBill(pick(pickPool("interact")));
    }
    let lastClickAt = 0;
    function onClick() {
      const now = Date.now();
      if (now - lastClickAt < 260) return;
      lastClickAt = now;
      ensureAudio();
      const ctxPct = contextPercent();
      if (machine.base === "idle" && settings.scoot !== false && ctxPct !== null && ctxPct > 60) {
        const moveMs = scootAcrossScreen();
        machine.fire("interact", { force: true, durationMs: moveMs + 120 });
        showInteractBubble();
        bubble.extend(moveMs + 2500);
        return;
      }
      if (!settings.bubble) {
        const acts = ["interact", "cheer", "drink", "victory", "bow"];
        machine.fire(acts[Math.floor(Math.random() * acts.length)]);
        return;
      }
      machine.fire("interact");
      showInteractBubble();
    }
    function ensureAudio() {
      sfx.play("clink");
    }
    const drag = createDrag({
      hitTest,
      pet,
      host,
      clampPos,
      applyPosition,
      settle,
      followBubble: function() {
        bubble.follow();
      },
      refreshBubble: function() {
        if (bubble.visible) bubble.follow();
      },
      onClick,
      openPanel: function() {
        panel.show();
      },
      closePanel: function() {
        panel.close();
      },
      panelIsOpen: function() {
        return panel.isOpen;
      },
      insidePanel: function(t) {
        return panel.contains(t);
      },
      isRunning: function() {
        return running;
      }
    });
    let lastBillAt = 0;
    let lastThinkSayAt = 0;
    let lastChatAt = Date.now();
    let desktopActive = null;
    let lastDesktopAt = 0;
    function setDesktopActive(active) {
      if (active) lastDesktopAt = Date.now();
      if (active === desktopActive) return;
      desktopActive = active;
      running = !active;
      host.style.display = active ? "none" : "";
      window.__dshFamPet.phase = active ? "desktop" : "running";
      if (active) {
        drag.cancelDrag();
        stopScoot(true);
        panel.close();
        bubble.hide();
        machine.clearActions();
        player.pause();
        return;
      }
      layout();
      reflowPosition(false);
      lastChatAt = Date.now();
      machine.setBase(lastState?.work?.mode && lastState.work.mode !== "idle" ? "think" : "idle");
      machine.start();
      if (document.hidden) player.pause();
      else if (player.isPaused) player.resume();
    }
    const state = createState({
      contextPercent,
      contextTitle: () => activeContext?.title,
      contextSession: () => activeContext && activeContext.sessionId || "",
      onState: function(s) {
        lastState = s;
        if (linesRevision && s.linesRevision > linesRevision && !refreshing) {
          refreshing = true;
          state.loadConfig().then(updateDialogues).finally(() => {
            refreshing = false;
          });
        }
        setDesktopActive(s.desktopActive === true);
        if (panel.isOpen) panel.refreshUsage();
        if (bubble.visible) bubble.follow();
        if (running) machine.setBase(s.work && s.work.mode === "idle" ? "idle" : "think");
      },
      onUnavailable: function() {
        if (Date.now() - lastDesktopAt > 7e3) setDesktopActive(false);
      },
      onEvent: onHostEvent
    });
    function onHostEvent(type, payload) {
      if (!running) return;
      const now = Date.now();
      if (type === "work") {
        const nextMode = payload.mode === "idle" ? "idle" : "think";
        machine.setBase(nextMode);
        if (nextMode === "think" && payload.prev === "idle" && now - lastThinkSayAt > 45e3 && Math.random() < 0.35) {
          if (say("think", { tag: "\u6D17\u9152\u676F\u4E2D" })) lastThinkSayAt = now;
        }
        return;
      }
      if (type === "toolOk") {
        machine.fire("victory");
        if (Math.random() < 0.18) say("toolSuccess");
        return;
      }
      if (type === "toolFail") {
        machine.fire("puke");
        say("toolFail", { tag: "\u9152\u8BE1\u5931\u624B", force: true });
        return;
      }
      if (type === "error") {
        machine.fire("puke");
        say("error", { tag: "\u70C8\u9152\u70B8\u676F", force: true });
        return;
      }
      if (type === "compaction") {
        const activeSid = activeContext && activeContext.sessionId;
        if (activeSid && payload && payload.sessionId && payload.sessionId !== activeSid) return;
        machine.fire("compaction");
        say("compaction", { tag: "\u4E0A\u4E0B\u6587\u538B\u7F29", force: true });
        return;
      }
      if (type === "turnEnd") {
        const kind = String(payload && payload.kind || "completed");
        if (kind.indexOf("interrupt") !== -1 || kind.indexOf("abort") !== -1 || kind.indexOf("error") !== -1) {
          machine.fire("interrupt");
          say("turnInterrupted", { tag: "\u626B\u5174\u6253\u65AD", force: true });
        } else {
          machine.fire("cheer");
          say("turnEnd", { tag: "\u5E72\u676F\u6536\u5C40", force: true });
        }
        return;
      }
      if (type === "topUp") {
        machine.fire("cheer");
        say("credited", { tag: "\u786C\u5E01\u5230\u8D26", meter: drunkPercentNow(), force: true });
        return;
      }
      if (type === "lowBalance") {
        if (seen.lowBalanceAt) return;
        seen.lowBalanceAt = now;
        saveSeen(seen);
        machine.fire("interrupt");
        say("lowBalance", { tag: "\u4F59\u989D\u89C1\u5E95", force: true });
        return;
      }
      if (type === "balanceRecovered") {
        delete seen.lowBalanceAt;
        saveSeen(seen);
        return;
      }
      if (type === "period") {
        const isPeak = payload.period === "peak";
        say(isPeak ? "peakTime" : "valleyTime", {
          tag: isPeak ? "\u5CF0\u4EF7 \xB7 \u8D35\u9152" : "\u8C37\u4EF7 \xB7 \u7545\u996E",
          force: true
        });
        return;
      }
      if (type === "spend") {
        if (payload.deltaTokens > 120) {
          if (machine.fire("drink", { heavy: payload.deltaTokens >= 5e4 })) sfx.play("clink");
        }
        if (now - lastBillAt > 3e4 && settings.bubble) {
          lastBillAt = now;
          showBill();
        }
        return;
      }
      if (type === "drunkUp") {
        return;
      }
    }
    const chatTimer = setInterval(function() {
      if (!running || !settings.bubble || panel.isOpen) return;
      const minutes = Number(settings.idleChatterMinutes) || 0;
      const chance = Number(settings.idleChatterChance);
      if (minutes <= 0) return;
      const gap = minutes * 6e4;
      if (Date.now() - lastChatAt < gap) return;
      if (Math.random() > (Number.isFinite(chance) ? chance : 0.5)) return;
      lastChatAt = Date.now();
      if (bubble.visible) return;
      const lv = drunkLevel2();
      say(lv >= 4 ? "blackout" : lv >= 2 ? "drunk" : "idle");
    }, 3e4);
    let resizeRaf = 0;
    let resizeSaveTimer = 0;
    function onResize() {
      if (!running) return;
      if (!resizeRaf) {
        resizeRaf = requestAnimationFrame(function() {
          resizeRaf = 0;
          if (!running) return;
          stopScoot(true);
          host.style.transition = "opacity .35s ease";
          layout();
          reflowPosition(false);
          if (bubble.visible) bubble.follow();
          if (panel.isOpen) panel.place();
        });
      }
      clearTimeout(resizeSaveTimer);
      resizeSaveTimer = setTimeout(function() {
        resizeSaveTimer = 0;
        if (!running) return;
        reflowPosition(true);
      }, 220);
    }
    window.addEventListener("resize", onResize);
    function onVisibility() {
      if (document.hidden) {
        drag.cancelDrag();
        player.pause();
        state.setIntervalMs(5e3);
      } else {
        if (running) player.resume();
        state.setIntervalMs(1e3);
        state.poll();
      }
    }
    document.addEventListener("visibilitychange", onVisibility);
    let startupTimer = 0;
    let bootReflowRaf = 0;
    function boot() {
      try {
        const stored = loadPos();
        const placed = resolveAnchoredPos(stored, viewport(), box(), settings.snapStrength, MARGIN);
        layout();
        commitPlacement(placed, !stored || !stored.anchor);
        host.style.display = "none";
        state.start();
        bootReflowRaf = requestAnimationFrame(function() {
          bootReflowRaf = 0;
          if (!running) return;
          layout();
          reflowPosition(false);
        });
        buildHitMask(assetBase + (manifest_default.poster || "poster.png") + "?v=" + version).then(function(mask) {
          hitMask = mask;
          log("\u547D\u4E2D\u533A\u5C31\u7EEA", mask.cols + "x" + mask.rows, "\u8986\u76D6\u7387", mask.coverage && mask.coverage.toFixed(2));
        });
        state.loadLines().then(function(remote) {
          if (remote && typeof remote === "object") {
            defaults = mergeLines(BUILTIN, remote);
            lines = mergeLines(defaults, overrides);
            log("\u53F0\u8BCD\u5E93\u5DF2\u66F4\u65B0", Object.keys(remote).length + " \u6C60");
          }
        });
        state.loadConfig().then(function(cfg) {
          if (cfg && cfg.settings) {
            updateDialogues(cfg);
            if (Number.isFinite(Number(cfg.settings.idleChatterMinutes))) {
              settings.idleChatterMinutes = Number(cfg.settings.idleChatterMinutes);
            }
            if (Number.isFinite(Number(cfg.settings.idleChatterChance))) {
              settings.idleChatterChance = Number(cfg.settings.idleChatterChance);
            }
          }
        });
        startupTimer = setTimeout(function() {
          if (!running) return;
          const busy = lastState && lastState.work && lastState.work.mode !== "idle";
          if (busy) return;
          machine.fire("bow");
          teachOnce();
        }, STARTUP_DELAY);
        log("\u542F\u52A8\u5B8C\u6210 \xB7", Object.keys(manifest_default.clips).length, "\u6BB5\u52A8\u4F5C \xB7 \u5C3A\u5BF8", settings.size);
      } catch (err) {
        fail("\u684C\u5BA0\u52A0\u8F7D\u5931\u8D25\uFF1A" + String(err && err.message || err));
      }
    }
    function dispose() {
      running = false;
      window.__dshFamPet.phase = "disposed";
      if (startupTimer) clearTimeout(startupTimer);
      if (bootReflowRaf) cancelAnimationFrame(bootReflowRaf);
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      if (resizeSaveTimer) clearTimeout(resizeSaveTimer);
      stopScoot(true);
      clearInterval(chatTimer);
      if (typeof unsubContext === "function") {
        try {
          unsubContext();
        } catch (err) {
        }
      }
      try {
        state.dispose();
      } catch (err) {
      }
      try {
        drag.dispose();
      } catch (err) {
      }
      try {
        panel.dispose();
      } catch (err) {
      }
      try {
        bubble.dispose();
      } catch (err) {
      }
      try {
        machine.dispose();
      } catch (err) {
      }
      try {
        player.dispose();
      } catch (err) {
      }
      try {
        sfx.dispose();
      } catch (err) {
      }
      window.removeEventListener("resize", onResize);
      window.removeEventListener("dshfam-lines-saved", onLinesSaved);
      document.removeEventListener("visibilitychange", onVisibility);
      if (maskStyle.parentNode) maskStyle.parentNode.removeChild(maskStyle);
      if (host.parentNode) host.parentNode.removeChild(host);
    }
    window.__dshFamPet = {
      phase: "booting",
      clips: Object.keys(manifest_default.clips),
      play: function(name) {
        return machine.fire(name);
      },
      showBill,
      say,
      openPanel: function() {
        panel.show();
      },
      closePanel: function() {
        panel.close();
      },
      resetPosition,
      get settings() {
        return settings;
      },
      setSettings: function(patch) {
        applySettings(patch || {});
      },
      get machine() {
        return { base: machine.base, overlay: machine.overlay, queued: machine.queued, clip: player.name };
      },
      get position() {
        return pet.pos && { x: pet.pos.x, y: pet.pos.y, flipped: pet.flipped, anchor: pet.anchor, rx: pet.rx, ry: pet.ry };
      },
      get hitMask() {
        return hitMask && { cols: hitMask.cols, rows: hitMask.rows, coverage: hitMask.coverage };
      },
      hitTest,
      get lastState() {
        return lastState;
      },
      get context() {
        return activeContext;
      },
      get drunk() {
        const p = drunkPercentNow();
        const st = drunkStage(p);
        return { percent: p, level: drunkLevel2(), stage: st.id, stageLabel: st.label, source: "active-session-context" };
      },
      get lines() {
        return lines;
      },
      dispose
    };
    boot();
    return dispose;
  }

  // assets/src/shared/updates.js
  var RELEASE_PAGE = "https://github.com/ste1lifex/dsh-fam-pet/releases/latest";

  // assets/src/shared/dialogues.js
  var MAX_BYTES = 1024 * 1024;
  function readPools(input, complete = false) {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw Error("\u9700\u8981 JSON \u53F0\u8BCD\u5BF9\u8C61");
    const out = {};
    for (const [key, rows] of Object.entries(input)) {
      if (key === "_readme" && typeof rows === "string") continue;
      if (!DIALOGUE_KEYS.includes(key)) throw Error("\u672A\u77E5\u5206\u7C7B " + key.slice(0, 32));
      if (!Array.isArray(rows) || rows.some((s) => typeof s !== "string" || /[\r\n]/.test(s))) {
        throw Error(key + " \u9700\u8981\u5355\u884C\u6587\u672C\u6570\u7EC4");
      }
      const list = rows.map((s) => s.trim()).filter(Boolean);
      if (!list.length || list.length > 40 || list.some((s) => s.length > 200)) {
        throw Error(key + " \u9700 1\u201340 \u53E5\uFF0C\u6BCF\u53E5\u6700\u591A 200 \u5B57");
      }
      out[key] = list;
    }
    if (complete && DIALOGUE_KEYS.some((k) => !out[k])) throw Error("\u540C\u6B65\u6587\u4EF6\u7F3A\u5C11\u5206\u7C7B\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001");
    return out;
  }
  function parsePools(text, complete = false) {
    if (new TextEncoder().encode(text).length > MAX_BYTES) throw Error("\u6587\u4EF6\u4E0D\u80FD\u8D85\u8FC7 1 MB");
    let value;
    try {
      value = JSON.parse(text.replace(/^\uFEFF/, ""));
    } catch {
      throw Error("JSON \u683C\u5F0F\u9519\u8BEF");
    }
    return readPools(value, complete);
  }
  function planImport(base, saved, incoming) {
    const patch = {};
    const next = { ...saved };
    for (const [key, rows] of Object.entries(incoming)) {
      if (JSON.stringify(saved[key] || base[key]) === JSON.stringify(rows)) continue;
      if (JSON.stringify(base[key]) === JSON.stringify(rows)) {
        patch[key] = [];
        delete next[key];
      } else {
        patch[key] = next[key] = rows;
      }
    }
    return { patch, next, changed: Object.keys(patch) };
  }

  // assets/src/ui/settings-page.js
  var S = {
    wrap: { display: "flex", flexDirection: "column", gap: "14px", padding: "4px 2px 8px" },
    card: {
      border: "1px solid color-mix(in srgb, currentColor 18%, transparent)",
      borderRadius: "10px",
      padding: "12px 14px",
      display: "flex",
      flexDirection: "column",
      gap: "10px"
    },
    row: { display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" },
    label: { flex: "0 0 132px", fontSize: "12px", opacity: 0.78 },
    input: {
      width: "108px",
      padding: "4px 7px",
      fontSize: "12px",
      borderRadius: "6px",
      border: "1px solid color-mix(in srgb, currentColor 26%, transparent)",
      background: "color-mix(in srgb, currentColor 5%, transparent)",
      color: "inherit"
    },
    hint: { fontSize: "11.5px", lineHeight: 1.5, opacity: 0.62, flex: "1 1 100%", marginTop: "-4px" },
    select: {
      padding: "4px 7px",
      fontSize: "12px",
      borderRadius: "6px",
      border: "1px solid color-mix(in srgb, currentColor 26%, transparent)",
      background: "color-mix(in srgb, currentColor 5%, transparent)",
      color: "inherit"
    },
    textarea: {
      width: "100%",
      minHeight: "132px",
      resize: "vertical",
      boxSizing: "border-box",
      padding: "8px 10px",
      fontSize: "12px",
      lineHeight: 1.7,
      borderRadius: "8px",
      border: "1px solid color-mix(in srgb, currentColor 26%, transparent)",
      background: "color-mix(in srgb, currentColor 5%, transparent)",
      color: "inherit",
      fontFamily: "inherit"
    },
    btn: {
      padding: "5px 14px",
      fontSize: "12px",
      borderRadius: "7px",
      cursor: "pointer",
      border: "1px solid color-mix(in srgb, currentColor 30%, transparent)",
      background: "color-mix(in srgb, currentColor 8%, transparent)",
      color: "inherit"
    },
    btnPrimary: {
      padding: "5px 14px",
      fontSize: "12px",
      borderRadius: "7px",
      cursor: "pointer",
      border: "1px solid #f0a2c0",
      background: "#8d2b52",
      color: "#fff3f8"
    },
    status: { fontSize: "11.5px", opacity: 0.7 },
    dirty: { fontSize: "11.5px", color: "#ffb457" },
    title: { fontSize: "12px", fontWeight: 700, opacity: 0.9 }
  };
  var FOCUS_CSS = `
#dshfam-settings input:focus-visible,#dshfam-settings select:focus-visible,
#dshfam-settings textarea:focus-visible,#dshfam-settings button:focus-visible{
  outline:1px solid #f0a2c0;outline-offset:1px}
`;
  function makeSettingsSection(React) {
    const h = React.createElement;
    return function SettingsSection() {
      const [config, setConfig] = React.useState(null);
      const [update, setUpdate] = React.useState("");
      async function checkUpdates() {
        setUpdate("\u6B63\u5728\u67E5\u8BE2 GitHub\u2026");
        try {
          const res = await fetch(CONFIG_URL, {
            method: "PUT",
            headers: { "Content-Type": "application/json", "X-Fam-Updates": "1" },
            body: JSON.stringify({ action: "checkUpdates" })
          });
          if (!res.ok) throw Error();
          setUpdate((await res.json()).message);
        } catch {
          setUpdate("\u68C0\u67E5\u5931\u8D25\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u6216\u67E5\u770B\u53D1\u5E03\u9875");
        }
      }
      const [draft, setDraft] = React.useState({});
      const [pool, setPool] = React.useState("idle");
      const [text, setText] = React.useState("");
      const [dirty, setDirty] = React.useState(false);
      const [paramStatus, setParamStatus] = React.useState("");
      const [linesStatus, setLinesStatus] = React.useState("");
      const [busy, setBusy] = React.useState(false);
      const [defaults, setDefaults] = React.useState(BUILTIN);
      const picker = React.useRef(null);
      React.useEffect(function() {
        let alive = true;
        Promise.all([
          fetch(CONFIG_URL, { cache: "no-store" }).then((r) => r.ok ? r.json() : Promise.reject(Error())),
          fetch("/dsh-fam/assets/lines.json", { cache: "no-store" }).then((r) => r.json()).catch(() => null)
        ]).then(function([json, remote]) {
          if (!alive || !json) return;
          setDefaults(mergeLines(BUILTIN, remote));
          setConfig(json);
          const s = json.settings || {};
          setDraft({
            lowThreshold: s.lowThreshold,
            idleChatterMinutes: s.idleChatterMinutes,
            idleChatterChance: s.idleChatterChance
          });
        }).catch(function() {
          if (alive) setParamStatus("\u8BFB\u4E0D\u5230\u5BBF\u4E3B\u914D\u7F6E\uFF08\u63D2\u4EF6\u53EF\u80FD\u672A\u542F\u7528\uFF09");
        });
        return function() {
          alive = false;
        };
      }, []);
      React.useEffect(function() {
        const saved2 = config && config.settings && config.settings.dialogues || {};
        const override = saved2 && Array.isArray(saved2[pool]) && saved2[pool].length ? saved2[pool] : null;
        setText((override || defaults[pool] || []).join("\n"));
        setDirty(false);
      }, [pool, config, defaults]);
      function save(patch, done) {
        setBusy(true);
        return fetch(CONFIG_URL, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...patch, linesRevision: config?.linesRevision })
        }).then(function(r) {
          return r.ok ? r.json() : Promise.reject(new Error(r.status === 409 ? "\u53E6\u4E00\u9875\u9762\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u91CD\u65B0\u6253\u5F00\u8BBE\u7F6E" : "HTTP " + r.status));
        }).then(function(json) {
          setConfig(json);
          if (patch.settings?.dialogues) {
            window.dispatchEvent(new CustomEvent("dshfam-lines-saved", {
              detail: { linesRevision: json.linesRevision, settings: { dialogues: json.settings.dialogues } }
            }));
          }
          if (done) done("\u5DF2\u4FDD\u5B58 \u2713");
        }).catch(function(err) {
          if (done) done("\u4FDD\u5B58\u5931\u8D25\uFF1A" + (err && err.message));
        }).finally(function() {
          setBusy(false);
        });
      }
      function num(key, label, hint, step) {
        return h(
          "div",
          { style: S.row, key },
          h("label", { style: S.label, htmlFor: "dshfam-" + key }, label),
          h("input", {
            id: "dshfam-" + key,
            style: S.input,
            type: "number",
            step: step || 1,
            value: draft[key] === void 0 ? "" : draft[key],
            onChange: function(e) {
              const raw = e.target.value;
              setDraft(Object.assign({}, draft, { [key]: raw === "" ? "" : Number(raw) }));
            }
          }),
          h("span", { style: S.hint }, hint)
        );
      }
      function commitNumbers() {
        const patch = {};
        for (const key of ["lowThreshold", "idleChatterMinutes", "idleChatterChance"]) {
          const v = draft[key];
          if (v !== "" && Number.isFinite(Number(v))) patch[key] = Number(v);
        }
        save({ settings: patch }, function(msg) {
          setParamStatus(msg);
        });
      }
      function switchPool(next) {
        if (next === pool) return;
        if (dirty) {
          const ok = typeof window !== "undefined" && typeof window.confirm === "function" ? window.confirm("\u300C" + (POOL_LABELS[pool] || pool) + "\u300D\u8FD8\u6709\u6CA1\u4FDD\u5B58\u7684\u4FEE\u6539\uFF0C\u5207\u6362\u4F1A\u4E22\u6389\u3002\u7EE7\u7EED\u5417\uFF1F") : true;
          if (!ok) return;
        }
        setPool(next);
        setLinesStatus("");
      }
      function applyPool() {
        const list = text.split("\n").map(function(l) {
          return l.trim();
        }).filter(Boolean);
        try {
          readPools({ [pool]: list });
        } catch (e) {
          setLinesStatus(e.message);
          return;
        }
        const dialogues = {};
        dialogues[pool] = list;
        save({ settings: { dialogues } }, function(msg) {
          setLinesStatus(msg + "\uFF08" + list.length + " \u53E5\uFF09");
        });
      }
      function resetPool() {
        if (!window.confirm("\u5C06\u300C" + POOL_LABELS[pool] + "\u300D\u6062\u590D\u4E3A\u9ED8\u8BA4\u53F0\u8BCD\uFF1F\u5F53\u524D\u4FEE\u6539\u4F1A\u88AB\u6E05\u9664\u3002")) return;
        const dialogues = {};
        dialogues[pool] = [];
        save({ settings: { dialogues } }, function(msg) {
          setLinesStatus(msg);
        });
      }
      const saved = config && config.settings && config.settings.dialogues || {};
      const savedCount = Object.keys(normalizeDialogues(saved)).length;
      async function transfer(action, file) {
        if (dirty || busy || !config) return;
        setBusy(true);
        try {
          const pools = mergeLines(defaults, saved);
          if (action === "export") {
            const link = document.createElement("a");
            link.href = URL.createObjectURL(new Blob([JSON.stringify(pools, null, 2)], { type: "application/json" }));
            link.download = "lines.json";
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 3e4);
            return;
          }
          let incoming;
          if (file) {
            if (file.size > MAX_BYTES) throw Error("\u6587\u4EF6\u4E0D\u80FD\u8D85\u8FC7 1 MB");
            incoming = parsePools(await file.text());
          } else {
            const send = action === "sendLines";
            if (send && !window.confirm("\u66F4\u65B0\u672C\u673A\u53D1\u7ED9\u684C\u9762\u7248\u7684\u6574\u672C\u53F0\u8BCD\u526F\u672C\uFF1F\u4E0D\u4F1A\u76F4\u63A5\u6539\u52A8\u684C\u9762\u7248\u3002")) return;
            const res = await fetch(CONFIG_URL, {
              method: "PUT",
              headers: { "Content-Type": "application/json", "X-Fam-Lines": "1" },
              body: JSON.stringify({ action, linesRevision: config.linesRevision, pools: send ? pools : void 0 })
            });
            const data = await res.json();
            if (!res.ok || !data.ok || data.settings) throw Error(data.error || "\u8BF7\u66F4\u65B0 DSH \u63D2\u4EF6");
            if (send) return setLinesStatus("\u5DF2\u53D1\u9001\uFF0C\u5728\u684C\u9762\u7248\u53F0\u8BCD\u5E93\u70B9\u300C\u63A5\u6536 DSH\u300D\u5373\u53EF");
            incoming = readPools(data.pools, true);
          }
          const { patch, changed } = planImport(defaults, saved, incoming);
          if (!changed.length) return setLinesStatus("\u6CA1\u6709\u9700\u8981\u66F4\u65B0\u7684\u5206\u7C7B");
          if (!window.confirm("\u7528" + (file ? "\u6587\u4EF6" : "\u684C\u9762\u7248") + "\u53F0\u8BCD\u8986\u76D6 DSH \u7684 " + changed.length + " \u4E2A\u5206\u7C7B\uFF1F\n" + changed.map((k) => POOL_LABELS[k]).join("\u3001"))) return;
          await save({ settings: { dialogues: patch } }, setLinesStatus);
        } catch (e) {
          setLinesStatus(e.message);
        } finally {
          setBusy(false);
        }
      }
      const locked = busy || dirty || !config;
      const overridden = !!(saved && Array.isArray(saved[pool]) && saved[pool].length);
      const lineCount = text.split("\n").filter(function(l) {
        return l.trim();
      }).length;
      return h(
        "div",
        { id: "dshfam-settings", style: S.wrap },
        h("style", { key: "css" }, FOCUS_CSS),
        h(
          "div",
          { style: S.card, key: "updates" },
          h(
            "div",
            { style: S.row },
            h("span", { style: S.title }, "\u68B5\xB7\u91BA\u513F" + (config?.pluginVersion ? " v" + config.pluginVersion : "")),
            h("button", { type: "button", style: S.btn, disabled: !config || update === "\u6B63\u5728\u67E5\u8BE2 GitHub\u2026", onClick: checkUpdates }, "\u68C0\u67E5\u66F4\u65B0"),
            h("a", { href: RELEASE_PAGE, target: "_blank", rel: "noreferrer", style: S.btn }, "\u53D1\u5E03\u9875")
          ),
          h("div", { style: S.hint, "aria-live": "polite" }, update || "\u624B\u52A8\u68C0\u67E5 GitHub \u6B63\u5F0F\u7248\uFF0C\u4E0D\u4F1A\u81EA\u52A8\u5B89\u88C5\u3002")
        ),
        h(
          "div",
          { style: S.card, key: "params" },
          h("div", { style: S.title }, "\u4E07\u9B54\u6BBF\u9152\u5C40\u4E0E\u8BA1\u4EF7"),
          h(
            "div",
            { style: S.hint },
            "\u9189\u5EA6\u76F4\u63A5\u540C\u6B65\u5F53\u524D\u6FC0\u6D3B\u4F1A\u8BDD\u7684\u4E0A\u4E0B\u6587\u4F7F\u7528\u91CF\uFF08%\uFF09\uFF1A<30% \u6E05\u9192/\u5FAE\u91BA\uFF08Standby_B01 \xB7 \u601D\u8003 Result_A2\uFF09\u300130%\u201360% \u4E0A\u5934\uFF08Standby_B02 \xB7 \u601D\u8003 Result_B2\uFF09\u3001>60% \u70C2\u9189/\u72C2\u9189\uFF08Standby_C03\uFF09\uFF0C\u89E6\u53D1\u4E0A\u4E0B\u6587\u538B\u7F29\u4F1A\u81EA\u52A8\u5410\u9152\u9192\u9152\u3002"
          ),
          num("lowThreshold", "\u4F59\u989D\u89C1\u5E95\u9608\u503C\uFF08\u5143\uFF09", "\u4F59\u989D\u8DCC\u7834\u8FD9\u4E2A\u6570\uFF0C\u91BA\u513F\u5C31\u4F1A\u50AC\u4F60\u7EED\u8D39\uFF08\u4E0D\u7136\u62FF\u7075\u9B42\u62B5\u8D26\u54E6\uFF09\uFF1B\u9ED8\u8BA4 10\u3002"),
          num("idleChatterMinutes", "\u95F2\u65F6\u642D\u8BDD\u95F4\u9694\uFF08\u5206\u949F\uFF09", "0 = \u5B89\u9759\u966A\u4F60\u559D\u4E0D\u4E3B\u52A8\u5F00\u53E3\uFF1B\u9ED8\u8BA4 12\u3002"),
          num("idleChatterChance", "\u95F2\u65F6\u642D\u8BDD\u6982\u7387\uFF080\u20131\uFF09", "\u5230\u70B9\u4E86\u6309\u8FD9\u4E2A\u6982\u7387\u5F00\u53E3\u64A9\u4F60\uFF0C\u9ED8\u8BA4 0.5\u3002", 0.05),
          h(
            "div",
            { style: S.row },
            h("button", { style: S.btnPrimary, type: "button", disabled: locked, onClick: commitNumbers }, "\u4FDD\u5B58\u53C2\u6570"),
            h("span", { style: S.status }, paramStatus)
          )
        ),
        h(
          "div",
          { style: S.card, key: "lines" },
          h("div", { style: S.title }, "\u53F0\u8BCD\u5E93"),
          h(
            "div",
            { style: S.hint },
            "\u4E00\u884C\u4E00\u53E5\u3002\u53EF\u76F4\u63A5\u5728\u8FD9\u91CC\u8C03\u6559\u91BA\u513F\u7684\u8BDD\u672F\uFF0C\u6216\u76F4\u63A5\u7F16\u8F91 assets/lines.json\uFF08\u6539\u5B8C\u5237\u65B0\u9875\u9762\u5373\u751F\u6548\uFF09\u3002",
            savedCount ? " \u5F53\u524D\u6709 " + savedCount + " \u4E2A\u6C60\u5B50\u88AB\u8BBE\u7F6E\u9875\u8986\u76D6\u3002" : ""
          ),
          h(
            "div",
            { style: S.row },
            h("label", { style: S.label, htmlFor: "dshfam-pool" }, "\u9009\u62E9\u6C60\u5B50"),
            h("select", {
              id: "dshfam-pool",
              disabled: busy || !config,
              style: S.select,
              value: pool,
              onChange: function(e) {
                switchPool(e.target.value);
              }
            }, DIALOGUE_KEYS.map(function(key) {
              return h("option", { key, value: key }, (POOL_LABELS[key] || key) + "  \xB7  " + key);
            })),
            h("span", { style: S.status }, overridden ? "\u5DF2\u5728\u672C\u673A\u8986\u76D6" : "\u5F53\u524D\u7528\u5185\u7F6E\u53F0\u8BCD")
          ),
          h("textarea", {
            style: S.textarea,
            disabled: busy || !config,
            value: text,
            spellCheck: false,
            "aria-label": "\u53F0\u8BCD\uFF0C\u4E00\u884C\u4E00\u53E5",
            placeholder: "\u6BCF\u884C\u4E00\u53E5\uFF0C\u7A7A\u884C\u4F1A\u88AB\u5FFD\u7565\u3002",
            onChange: function(e) {
              setText(e.target.value);
              setDirty(true);
            }
          }),
          h(
            "div",
            { style: S.row },
            h("button", { style: S.btnPrimary, type: "button", disabled: busy || !config, onClick: applyPool }, "\u4FDD\u5B58\u8FD9\u4E2A\u6C60\u5B50"),
            h("button", { style: S.btn, type: "button", disabled: busy || !config, onClick: resetPool }, "\u6062\u590D\u9ED8\u8BA4"),
            dirty ? h("span", { style: S.dirty }, "\u672A\u4FDD\u5B58") : null,
            h("span", { style: S.status }, "\u5171 " + lineCount + " \u53E5"),
            h("span", { style: S.status, role: "status" }, linesStatus)
          ),
          h("div", { style: S.hint }, "\u6BCF\u7C7B\u6700\u591A 40 \u53E5\uFF0C\u6BCF\u53E5\u6700\u591A 200 \u5B57\u3002\u8BF7\u5148\u4FDD\u5B58\uFF0C\u518D\u53D1\u9001\u6574\u672C\u53F0\u8BCD\u5E93\u3002\u540C\u4E00 Windows \u7528\u6237\u53EF\u5728\u53E6\u4E00\u7AEF\u786E\u8BA4\u63A5\u6536\uFF0C\u65E0\u9700\u540C\u65F6\u8FD0\u884C\u3002"),
          h(
            "div",
            { style: S.row },
            h("button", { style: S.btn, type: "button", disabled: locked, onClick: () => transfer("sendLines") }, "\u53D1\u9001\u5230\u684C\u9762\u7248"),
            h("button", { style: S.btn, type: "button", disabled: locked, onClick: () => transfer("receiveLines") }, "\u63A5\u6536\u684C\u9762\u7248"),
            h("button", { style: S.btn, type: "button", disabled: locked, onClick: () => transfer("export") }, "\u5BFC\u51FA JSON"),
            h("button", { style: S.btn, type: "button", disabled: locked, onClick: () => picker.current.click() }, "\u5BFC\u5165 JSON"),
            h("input", { type: "file", hidden: true, ref: picker, accept: ".json", onChange: (e) => {
              const file = e.target.files[0];
              e.target.value = "";
              if (file) transfer("import", file);
            } })
          )
        )
      );
    };
  }

  // assets/src/client-entry.js
  function calcContextOccupancy(pressure) {
    if (!pressure || typeof pressure !== "object") return null;
    var used = pressure.projectedTokens !== void 0 ? pressure.projectedTokens : pressure.pressureTokens;
    var win = pressure.contextWindow;
    if (typeof used !== "number" || typeof win !== "number" || !Number.isFinite(used) || !Number.isFinite(win) || win <= 0) {
      return null;
    }
    return {
      percent: Math.min(100, Math.max(0, Math.round(used / win * 100))),
      usedTokens: used,
      contextWindow: win
    };
  }
  function createContextSource() {
    var state = { sessionId: null, percent: null, usedTokens: null, contextWindow: null };
    var listeners = [];
    function emit(next) {
      if (next.sessionId === state.sessionId && next.title === state.title && next.percent === state.percent && next.usedTokens === state.usedTokens && next.contextWindow === state.contextWindow) {
        return;
      }
      state = next;
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i](state);
        } catch (err) {
        }
      }
    }
    return {
      emit,
      getSnapshot: function() {
        return state;
      },
      subscribe: function(fn) {
        listeners.push(fn);
        return function() {
          var idx = listeners.indexOf(fn);
          if (idx >= 0) listeners.splice(idx, 1);
        };
      }
    };
  }
  function makeFactory() {
    return function factory(require2) {
      var React = require2("react");
      var current = null;
      var contextSource = createContextSource();
      function PetLayer() {
        var ref = React.useRef(null);
        React.useEffect(function() {
          var node = ref.current;
          if (!node) return;
          var mountEl = document.createElement("div");
          mountEl.id = "dsh-fam-pet-mount";
          mountEl.style.cssText = "display:contents";
          node.appendChild(mountEl);
          current = startPet(mountEl, { contextSource });
          return function() {
            var dispose = current;
            current = null;
            if (typeof dispose === "function") {
              try {
                dispose();
              } catch (err) {
              }
            }
            if (mountEl.parentNode) mountEl.parentNode.removeChild(mountEl);
          };
        }, []);
        return React.createElement("div", {
          ref,
          style: { position: "fixed", left: 0, top: 0, width: 0, height: 0, overflow: "visible", pointerEvents: "none" }
        });
      }
      var SettingsSection = makeSettingsSection(React);
      function bindActiveSessionContext(scope) {
        var sessions = scope && scope.sessions;
        if (!sessions || !sessions.list || typeof sessions.list.getSnapshot !== "function") return;
        var activeId = null;
        var activeTitle = "";
        var unsubFace = null;
        function clearFace() {
          if (typeof unsubFace === "function") {
            try {
              unsubFace();
            } catch (err) {
            }
          }
          unsubFace = null;
        }
        function readFace(sid, face) {
          var pressure = null;
          try {
            pressure = face.getSnapshot();
          } catch (err) {
            pressure = null;
          }
          var occ = calcContextOccupancy(pressure);
          contextSource.emit({
            sessionId: sid,
            title: activeTitle,
            percent: occ ? occ.percent : null,
            usedTokens: occ ? occ.usedTokens : null,
            contextWindow: occ ? occ.contextWindow : null
          });
        }
        function syncCurrent() {
          var snap = null;
          try {
            snap = sessions.list.getSnapshot();
          } catch (err) {
            snap = null;
          }
          var sid = pickActiveSessionId(snap);
          var row = sid && snap && snap.byId ? snap.byId[sid] : null;
          var title = row && typeof row.title === "string" ? row.title.trim() : "";
          if (sid === activeId && title === activeTitle && (sid === null || unsubFace !== null)) return;
          clearFace();
          activeId = sid;
          activeTitle = title;
          if (!sid) {
            contextSource.emit({ sessionId: null, percent: null, usedTokens: null, contextWindow: null });
            return;
          }
          var binding = null;
          try {
            binding = typeof sessions.binding === "function" ? sessions.binding(sid) : null;
          } catch (err) {
            binding = null;
          }
          var session = binding && binding.session;
          var projections = session && session.projections;
          var face = projections && typeof projections.faceOf === "function" ? projections.faceOf("contextPressure") : null;
          if (!face || typeof face.getSnapshot !== "function") {
            var pv = row && row.projectionValues;
            var occ = calcContextOccupancy(pv && pv.contextPressure);
            contextSource.emit({
              sessionId: sid,
              title: activeTitle,
              percent: occ ? occ.percent : null,
              usedTokens: occ ? occ.usedTokens : null,
              contextWindow: occ ? occ.contextWindow : null
            });
            return;
          }
          if (typeof face.subscribe === "function") {
            unsubFace = face.subscribe(function() {
              readFace(sid, face);
            });
          }
          readFace(sid, face);
        }
        var unsubList = typeof sessions.list.subscribe === "function" ? sessions.list.subscribe(syncCurrent) : null;
        syncCurrent();
        if (typeof scope.effect === "function") {
          scope.effect(function() {
            return function() {
              clearFace();
              if (typeof unsubList === "function") {
                try {
                  unsubList();
                } catch (err) {
                }
              }
            };
          });
        }
      }
      return {
        inject: ["slots"],
        apply(ctx2) {
          ctx2.slots.inject("shell.overlay", function() {
            return ctx2.slots.register({
              name: "shell.overlay",
              id: "dsh-fam-pet",
              order: 100
            }, PetLayer);
          });
          ctx2.slots.inject("settings.section", function() {
            return ctx2.slots.register({
              name: "settings.section",
              id: "dsh-fam-pet",
              order: 50,
              label: "\u68B5\xB7\u91BA\u513F"
            }, SettingsSection);
          });
          if (typeof ctx2.inject === "function") {
            ctx2.inject(["sessions"], bindActiveSessionContext);
          }
        }
      };
    };
  }
  window.__ModuleLoader__.load({
    id: "dsh-fam-pet",
    factory: makeFactory()
  });
})();

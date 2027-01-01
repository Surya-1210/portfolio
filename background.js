// ASCII field background: vanilla JS port of AsciiFieldBackground (neutral, follows the theme).
(() => {
  const GLYPHS = ['#', 'S', '%', '?', '0', 'u', 'i'];
  const CELL_W = 10, CELL_H = 9, PAD = 6, REACH = 148, QUIET = 0.75;
  const HOVER_SPEED = 7; // pattern speed while the cursor is on the page
  const WAKE_SPEED = 2;  // how quickly glyphs react and settle
  const AMBIENT = [0.02, 0.034, 0.052, 0.072, 0.096, 0.122, 0.152, 0.184, 0.218, 0.25];
  const ACCENT = [0.14, 0.21, 0.28, 0.35, 0.42, 0.49, 0.56, 0.62];

  const canvas = document.createElement('canvas');
  canvas.id = 'ascii-bg';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.prepend(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const PERM = new Uint8Array(512);
  const p = Uint8Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255, seed = 7331; i > 0; i--) {
    seed = (seed * 16807) % 2147483647;
    const j = seed % (i + 1);
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const noise = (x, y) => {
    const xi = Math.floor(x) & 255, yi = Math.floor(y) & 255;
    const xf = x - Math.floor(x), yf = y - Math.floor(y);
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const aa = PERM[PERM[xi] + yi] / 255, ba = PERM[PERM[xi + 1] + yi] / 255;
    const ab = PERM[PERM[xi] + yi + 1] / 255, bb = PERM[PERM[xi + 1] + yi + 1] / 255;
    const top = aa + u * (ba - aa);
    return top + v * (ab + u * (bb - ab) - top);
  };
  const fbm = (x, y) => noise(x, y) * 0.65 + noise(x * 2.04 + 17.3, y * 2.04 - 9.2) * 0.35;

  // Spring used for the cursor position and presence
  const spring = (x, k, c, m) => ({
    x, v: 0, to: x,
    step(dt) { this.v += ((this.to - this.x) * k - this.v * c) / m * dt; this.x += this.v * dt; },
    jump(n) { this.x = this.to = n; this.v = 0; }
  });
  const sx = spring(0, 350, 24, 0.55), sy = spring(0, 350, 24, 0.55), on = spring(0, 140, 19, 0.6);

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const atlas = document.createElement('canvas');
  const TW = CELL_W + PAD * 2, TH = CELL_H + PAD * 2;
  let w, h, dpr, cols, rows, relief, mask, heat, vel, hash;
  let time = 0, last = performance.now(), raf = 0;

  function buildAtlas() {
    atlas.width = Math.ceil(GLYPHS.length * TW * dpr);
    atlas.height = Math.ceil((AMBIENT.length + ACCENT.length) * TH * dpr);
    const a = atlas.getContext('2d');
    a.setTransform(dpr, 0, 0, dpr, 0, 0);
    a.textAlign = 'center';
    a.textBaseline = 'middle';
    a.font = '600 10px ui-monospace, Menlo, Consolas, monospace';
    [...AMBIENT, ...ACCENT].forEach((alpha, row) => {
      const ink = document.documentElement.dataset.theme === 'dark' ? '255,255,255' : '0,0,0';
      a.fillStyle = `rgba(${ink},${alpha})`;
      GLYPHS.forEach((g, col) => a.fillText(g, col * TW + PAD + CELL_W / 2, row * TH + PAD + CELL_H / 2));
    });
  }

  function resize() {
    w = canvas.clientWidth; h = canvas.clientHeight;
    dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.floor(w * dpr); canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cols = Math.ceil(w / CELL_W) + 2; rows = Math.ceil(h / CELL_H) + 2;
    [relief, mask, heat, vel, hash] = Array.from({ length: 5 }, () => new Float32Array(cols * rows));
    for (let i = 0; i < hash.length; i++) {
      const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
      hash[i] = s - Math.floor(s);
    }
    buildAtlas();
    wake();
  }

  function draw(now) {
    const dt = clamp((now - last) / 1000, 0.004, 0.025);
    // Cap at 60 fps
    if (now - last < 16) { raf = requestAnimationFrame(draw); return; }
    last = now;
    const reduced = still.matches;
    sx.step(dt); sy.step(dt); on.step(dt);
    if (!reduced) time += dt * (1 + (HOVER_SPEED - 1) * clamp(on.x, 0, 1));
    const t = time;

    const speed = Math.hypot(sx.v, sy.v), fast = Math.min(1, speed / 950);
    const ux = speed > 12 ? sx.v / speed : 1, uy = speed > 12 ? sy.v / speed : 0;
    const reach = REACH * (1 + fast * 0.22), maxReach = reach * 1.65;
    const aspect = Math.min(w / h, 1.8);

    // Pass 1: heightfield and silhouette mask
    for (let r = 0; r < rows; r++) {
      const ny = (r - 1) * CELL_H / h;
      for (let c = 0; c < cols; c++) {
        const nx = (c - 1) * CELL_W / w, i = r * cols + c;
        const ax = nx * 2.15 * aspect, ay = ny * 2.15;
        const wx = fbm(ax + t * 0.042, ay - t * 0.036) - 0.5;
        const wy = fbm(ax - t * 0.034 + 5.1, ay + t * 0.04 + 2.4) - 0.5;
        const base = fbm(ax + wx * 1.85, ay + wy * 1.85);
        const fold = 1 - Math.abs(base * 2 - 1);
        relief[i] = base * 0.52 + fold * fold * 0.48;
        const sil = fbm(ax * 0.65 - t * 0.02 + 8.3, ay * 0.65 + t * 0.018 + 1.9);
        const dist = Math.hypot((nx - 0.5) * 1.3, (ny - 0.5) * 1.55);
        mask[i] = smooth(0.54, 0.86, (nx * 0.78 + ny * 0.58) * 0.64 + sil * 0.52 + relief[i] * 0.24)
          * (1 - QUIET + QUIET * smooth(0.14, 0.62, dist));
      }
    }

    // Pass 2: shading, cursor wake and glyph drawing
    ctx.clearRect(0, 0, w, h);
    let hot = false;
    for (let r = 1; r < rows - 1; r++) {
      const y = (r - 1) * CELL_H;
      for (let c = 1; c < cols - 1; c++) {
        const i = r * cols + c, x = (c - 1) * CELL_W;
        const near = on.x > 0.01 && Math.abs(x - sx.x) < maxReach && Math.abs(y - sy.x) < maxReach;
        if (mask[i] < 0.02 && heat[i] < 0.005 && Math.abs(vel[i]) < 0.005 && !near) continue;

        const gx = (relief[i + 1] - relief[i - 1]) * 4.4, gy = (relief[i + cols] - relief[i - cols]) * 4.4;
        const light = Math.max(0, (gx * 0.52 + gy * 0.44 + 0.73) / Math.hypot(gx, gy, 1));
        const lit = light ** 1.75 * 0.72 + relief[i] ** 1.5 * 0.34;
        const slope = Math.min(1, Math.hypot(gx, gy) * 1.35);

        let target = 0;
        if (near) {
          const dx = x - sx.x, dy = y - sy.x;
          const dist = Math.hypot((dx * ux + dy * uy) * (1 - fast * 0.36), (dy * ux - dx * uy) * (1 + fast * 0.16));
          const vein = fbm(x / w * 5.6 + t * 0.22 + 4.2, y / h * 4.2 - t * 0.18 + 7.1);
          const local = reach * (0.28 + vein * 0.76 + slope * 0.42 + Math.sin(c * 0.62 + t * 0.85) * 0.13);
          if (dist < local) {
            target = smooth(local, local * 0.05, dist) ** 1.25
              * smooth(0.12, 0.72, mask[i] * 0.68 + slope * 0.5 + vein * 0.26) * clamp(on.x, 0, 1);
          }
        }

        let q = heat[i], s = vel[i];
        if (target > 0 || q > 0.004 || Math.abs(s) > 0.004) {
          const up = target > q;
          const k = up ? 175 + hash[i] * 55 : 34 + hash[i] * 22;
          const d = up ? 12.5 + hash[i] * 2.5 : 9.5 + hash[i] * 3;
          s += ((target - q) * k - s * d) * dt * WAKE_SPEED;
          q += s * dt * WAKE_SPEED;
          if (q < 0) { q = 0; s = Math.max(0, s); }
          q = Math.min(q, 1.24);
          if (!target && q < 0.004 && Math.abs(s) < 0.004) q = s = 0; else hot = true;
          heat[i] = q; vel[i] = s;
        }

        const ambient = mask[i] * lit;
        if (ambient < 0.025 && q < 0.045) continue;

        const warm = Math.min(1, q), over = Math.max(0, q - 0.85);
        const ripple = !reduced && Math.abs(s) > 0.2 ? Math.sin(s * 2.2 + hash[i] * 6.28) * 0.085 * warm : 0;
        const lum = clamp(ambient ** 1.18 + warm * (0.3 + slope * 0.25) + over * 0.35 + ripple, 0, 0.999);
        const glyph = Math.floor(lum * GLYPHS.length);
        const row = q > 0.065
          ? AMBIENT.length + Math.min(7, Math.floor(Math.min(1, warm ** 0.85 + over * 0.25) * 8))
          : Math.min(9, Math.floor(ambient ** 1.15 * 10));

        let liftX = 0, liftY = 0;
        if (!reduced && q > 0.08) {
          const b = Math.min(2.2, warm * 1.15 + over * 2.6);
          liftX = ux * b * fast * 0.65;
          liftY = -b * 0.85 + uy * b * fast * 0.4;
        }
        ctx.drawImage(atlas, glyph * TW * dpr, row * TH * dpr, TW * dpr, TH * dpr,
          x - PAD + liftX, y - PAD + liftY, TW, TH);
      }
    }

    const moving = Math.abs(on.to - on.x) > 0.005 || Math.abs(on.v) > 0.005 || speed > 1;
    raf = !reduced || hot || moving ? requestAnimationFrame(draw) : 0;
  }

  function wake() {
    if (raf || document.hidden) return;
    last = performance.now() - 16;
    raf = requestAnimationFrame(draw);
  }

  addEventListener('pointermove', e => {
    if (on.x < 0.02) { sx.jump(e.clientX); sy.jump(e.clientY); }
    else { sx.to = e.clientX; sy.to = e.clientY; }
    on.to = 1;
    wake();
  }, { passive: true });
  const leave = () => { on.to = 0; wake(); };
  document.documentElement.addEventListener('pointerleave', leave);
  addEventListener('blur', leave);
  addEventListener('pointerup', e => { if (e.pointerType === 'touch') leave(); });
  addEventListener('pointercancel', leave);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else wake();
  });
  still.addEventListener('change', wake);
  addEventListener('themechange', () => { if (dpr) { buildAtlas(); wake(); } });
  new ResizeObserver(resize).observe(canvas);
})();
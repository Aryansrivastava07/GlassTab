import { useEffect, useRef } from 'react';

// Seven distinct daily motion scenes so each day changes both atmosphere and animation style.
const scenes = [
  { kind: 'ocean', name: 'Moonlit inlet', top: '#10192f', mid: '#626e91', bottom: '#071827', accent: '#c9dfff', sunX: 0.24 },
  { kind: 'aurora', name: 'Northern lights', top: '#050c1a', mid: '#0e293d', bottom: '#071522', accent: '#5eead4', sunX: 0.68 },
  { kind: 'fireflies', name: 'Firefly glade', top: '#12182b', mid: '#2d3250', bottom: '#0b101d', accent: '#fde68a', sunX: 0.72 },
  { kind: 'cosmos', name: 'Deep cosmos', top: '#070818', mid: '#1d1b3a', bottom: '#0b0c1e', accent: '#c4b5fd', sunX: 0.35 },
  { kind: 'rain', name: 'Monsoon ripples', top: '#101d2e', mid: '#2c4257', bottom: '#091521', accent: '#93c5fd', sunX: 0.5 },
  { kind: 'embers', name: 'Amber drift', top: '#24182b', mid: '#7c3f38', bottom: '#171019', accent: '#fdba74', sunX: 0.33 },
  { kind: 'snow', name: 'Alpine snowfall', top: '#131d33', mid: '#3b4e73', bottom: '#0c1424', accent: '#e0f2fe', sunX: 0.76 },
];

function noise(i) {
  const value = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
}

export default function OceanWallpaper({ day, still }) {
  const ref = useRef(null);
  const sceneIndex = ((Number(day) || 0) % scenes.length + scenes.length) % scenes.length;
  const scene = scenes[sceneIndex];

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { kind, top, mid, bottom, accent, sunX } = scene;
    const backdrop = document.createElement('canvas');
    const bg = backdrop.getContext('2d');
    let width = 1;
    let height = 1;
    let coast = 1;
    let frame;
    let previous = 0;
    let time = still ? 1.25 : 0;

    function paintMountains(targetCtx, horizonY, baseColor, layerCount = 2) {
      for (let layer = 0; layer < layerCount; layer++) {
        targetCtx.fillStyle = baseColor + (layer ? 'cc' : '66');
        targetCtx.beginPath();
        targetCtx.moveTo(0, horizonY);
        for (let x = 0; x <= width + 2; x += 2) {
          const u = x / width;
          const phase = day + layer * 3.1;
          const ridge =
            Math.sin(u * 12 + phase) * 0.6 +
            Math.sin(u * 31 + phase) * 0.24 +
            Math.sin(u * 73 + phase) * 0.1;
          targetCtx.lineTo(x, horizonY - height * (0.025 + 0.024 * ridge) * (layerCount - layer));
        }
        targetCtx.lineTo(width, horizonY);
        targetCtx.fill();
      }
    }

    function paintBackdrop() {
      const scale = Math.min(1, 1440 / Math.max(canvas.clientWidth, canvas.clientHeight, 1));
      width = canvas.width = backdrop.width = Math.max(1, Math.round(canvas.clientWidth * scale));
      height = canvas.height = backdrop.height = Math.max(1, Math.round(canvas.clientHeight * scale));
      coast = Math.round(height * (kind === 'ocean' ? 0.52 : 0.76));

      const wash = bg.createLinearGradient(0, 0, 0, height);
      wash.addColorStop(0, top);
      wash.addColorStop(kind === 'ocean' ? 0.52 : 0.65, mid);
      if (kind === 'ocean') {
        wash.addColorStop(0.53, top);
      }
      wash.addColorStop(1, bottom);
      bg.fillStyle = wash;
      bg.fillRect(0, 0, width, height);

      if (kind === 'ocean' || kind === 'embers' || kind === 'snow') {
        const x = width * sunX;
        const y = height * (kind === 'ocean' ? 0.36 : 0.28);
        const radius = Math.min(width, height) * (kind === 'ocean' ? 0.04 : 0.032);
        const glow = bg.createRadialGradient(x, y, radius, x, y, radius * 6.5);
        glow.addColorStop(0, accent + '66');
        glow.addColorStop(1, accent + '00');
        bg.fillStyle = glow;
        bg.fillRect(0, 0, width, coast);
        bg.fillStyle = accent;
        bg.beginPath();
        bg.arc(x, y, radius, 0, Math.PI * 2);
        bg.fill();
      }

      if (kind === 'cosmos') {
        const neb1 = bg.createRadialGradient(width * 0.32, height * 0.38, 10, width * 0.32, height * 0.38, Math.max(width, height) * 0.45);
        neb1.addColorStop(0, 'rgba(139, 92, 246, 0.24)');
        neb1.addColorStop(1, 'rgba(139, 92, 246, 0)');
        bg.fillStyle = neb1;
        bg.fillRect(0, 0, width, height);

        const neb2 = bg.createRadialGradient(width * 0.72, height * 0.62, 10, width * 0.72, height * 0.62, Math.max(width, height) * 0.42);
        neb2.addColorStop(0, 'rgba(56, 189, 248, 0.18)');
        neb2.addColorStop(1, 'rgba(56, 189, 248, 0)');
        bg.fillStyle = neb2;
        bg.fillRect(0, 0, width, height);
      }

      if (kind === 'ocean') {
        paintMountains(bg, coast, top, 2);
      } else if (kind === 'aurora' || kind === 'fireflies' || kind === 'embers' || kind === 'snow') {
        paintMountains(bg, height, bottom, 2);
      }
    }

    function drawOcean() {
      for (let i = 0; i < 46; i++) {
        const z = ((i + time * 0.85) % 46) / 46;
        const depth = z * z;
        const baseline = coast + depth * (height - coast + 20);
        const amplitude = height * (0.0007 + 0.011 * depth);
        const wavelength = width * (0.055 + 0.19 * depth);
        const phase = noise(i) * 25 - time * (0.65 + noise(i + 3));
        const surface = (x) =>
          baseline + amplitude * (Math.sin(x / wavelength + phase) + 0.38 * Math.sin(2.8 * x / wavelength - phase));
        ctx.lineWidth = 0.6 + 2.2 * depth;
        ctx.strokeStyle = accent;
        ctx.globalAlpha = (0.06 + 0.15 * noise(i + 4)) * Math.min(1, z * 40);
        ctx.beginPath();
        for (let x = 0; x <= width + 12; x += 12) ctx.lineTo(x, surface(x));
        ctx.stroke();

        const center = width * sunX + wavelength * 0.23 * Math.sin(phase);
        ctx.globalAlpha *= 2.7;
        ctx.beginPath();
        for (let j = 0; j < 5; j++) {
          const x = center + (noise(i * 5 + j) - 0.5) * width * (0.05 + 0.35 * depth);
          const end = x + width * (0.004 + 0.04 * depth) * (0.5 + noise(i + j));
          ctx.moveTo(x, surface(x));
          ctx.lineTo(end, surface(end));
        }
        ctx.stroke();
      }
    }

    function drawAurora() {
      // Twinkling stars
      ctx.fillStyle = '#e2e8f0';
      for (let i = 0; i < 75; i++) {
        const sx = noise(i * 3 + 1) * width;
        const sy = noise(i * 3 + 2) * height * 0.65;
        const twinkle = 0.25 + 0.65 * (0.5 + 0.5 * Math.sin(time * (1.2 + noise(i)) + i));
        ctx.globalAlpha = twinkle;
        ctx.fillRect(sx, sy, 1.5, 1.5);
      }

      // Flowing aurora curtains
      const ribbons = [
        { yBase: 0.28, amp: 0.08, hue: 'rgba(52, 211, 153, 0.34)', speed: 0.45 },
        { yBase: 0.35, amp: 0.1, hue: 'rgba(56, 189, 248, 0.26)', speed: -0.35 },
        { yBase: 0.24, amp: 0.07, hue: 'rgba(167, 139, 250, 0.24)', speed: 0.55 },
      ];
      ribbons.forEach((ribbon, rIdx) => {
        ctx.globalAlpha = 1;
        const grad = ctx.createLinearGradient(0, height * (ribbon.yBase - 0.18), 0, height * (ribbon.yBase + 0.22));
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(0.45, ribbon.hue);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(0, height * 0.72);
        for (let x = 0; x <= width; x += 14) {
          const u = x / width;
          const wave =
            Math.sin(u * 5.2 + time * ribbon.speed + rIdx * 2) * height * ribbon.amp +
            Math.cos(u * 11 - time * ribbon.speed * 1.4) * height * (ribbon.amp * 0.4);
          ctx.lineTo(x, height * ribbon.yBase + wave);
        }
        ctx.lineTo(width, height * 0.72);
        ctx.closePath();
        ctx.fill();
      });
    }

    function drawFireflies() {
      for (let i = 0; i < 48; i++) {
        const baseX = noise(i * 7 + 1);
        const baseY = noise(i * 7 + 2);
        const speedX = 0.015 + noise(i + 5) * 0.025;
        const speedY = 0.02 + noise(i + 9) * 0.03;
        const x = ((baseX + Math.sin(time * 0.4 + i) * 0.04 + time * speedX * (i % 2 ? 1 : -1)) % 1 + 1) % 1 * width;
        const y = ((baseY - time * speedY + Math.cos(time * 0.55 + i * 2) * 0.03) % 1 + 1) % 1 * height;
        const pulse = 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(time * (1.8 + noise(i) * 2) + i));
        const r = (2 + noise(i + 12) * 3.5) * (0.7 + pulse * 0.5);

        const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 5);
        glow.addColorStop(0, `rgba(253, 230, 138, ${0.85 * pulse})`);
        glow.addColorStop(0.4, `rgba(163, 230, 53, ${0.35 * pulse})`);
        glow.addColorStop(1, 'rgba(163, 230, 53, 0)');
        ctx.globalAlpha = 1;
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(x, y, r * 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    function drawCosmos() {
      for (let i = 0; i < 120; i++) {
        const layer = (i % 3) + 1;
        const x = ((noise(i * 4 + 1) + time * 0.008 * layer) % 1) * width;
        const y = noise(i * 4 + 2) * height;
        const twinkle = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(time * (1 + noise(i) * 2) + i));
        ctx.globalAlpha = twinkle;
        ctx.fillStyle = i % 7 === 0 ? accent : '#f8fafc';
        ctx.beginPath();
        ctx.arc(x, y, layer * 0.65, 0, Math.PI * 2);
        ctx.fill();
      }

      // Periodic shooting star
      const cycle = time % 5.5;
      if (cycle < 1.3) {
        const p = cycle / 1.3;
        const startX = width * 0.15 + p * width * 0.55;
        const startY = height * 0.12 + p * height * 0.28;
        const grad = ctx.createLinearGradient(startX - 90, startY - 45, startX, startY);
        grad.addColorStop(0, 'rgba(255,255,255,0)');
        grad.addColorStop(1, 'rgba(224,231,255,0.95)');
        ctx.globalAlpha = Math.sin(p * Math.PI);
        ctx.strokeStyle = grad;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(startX - 90, startY - 45);
        ctx.lineTo(startX, startY);
        ctx.stroke();
      }
    }

    function drawRain() {
      // Diagonal rain streaks
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1;
      for (let i = 0; i < 85; i++) {
        const rx = ((noise(i * 5 + 1) + time * 0.12) % 1) * width;
        const ry = ((noise(i * 5 + 2) + time * (0.55 + noise(i) * 0.45)) % 1) * height;
        const len = 14 + noise(i + 3) * 18;
        ctx.globalAlpha = 0.14 + noise(i + 7) * 0.2;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - len * 0.22, ry + len);
        ctx.stroke();
      }

      // Expanding concentric ripples on pond surface
      for (let i = 0; i < 14; i++) {
        const life = (time * 0.45 + noise(i * 11)) % 1;
        const cx = noise(i * 13 + 2) * width;
        const cy = height * (0.42 + noise(i * 17 + 3) * 0.52);
        const rx = 8 + life * 75;
        const ry = rx * 0.34;
        ctx.globalAlpha = (1 - life) * 0.42;
        ctx.lineWidth = 1.4 - life * 0.8;
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    function drawEmbers() {
      for (let i = 0; i < 55; i++) {
        const speed = 0.04 + noise(i + 2) * 0.06;
        const y = (1 - ((noise(i * 3 + 1) + time * speed) % 1)) * height;
        const x = ((noise(i * 3 + 2) + Math.sin(time * 0.9 + i) * 0.025) % 1 + 1) % 1 * width;
        const size = 1.6 + noise(i + 8) * 3.2;
        const alpha = (0.35 + 0.55 * (y / height)) * (0.6 + 0.4 * Math.sin(time * 2.5 + i));
        const glow = ctx.createRadialGradient(x, y, 0, x, y, size * 3.5);
        glow.addColorStop(0, `rgba(254, 215, 170, ${alpha})`);
        glow.addColorStop(0.5, `rgba(249, 115, 22, ${alpha * 0.45})`);
        glow.addColorStop(1, 'rgba(249, 115, 22, 0)');
        ctx.globalAlpha = 1;
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(x, y, size * 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    function drawSnow() {
      ctx.fillStyle = accent;
      for (let i = 0; i < 95; i++) {
        const layer = (i % 3) + 1;
        const speed = 0.03 + layer * 0.022;
        const y = ((noise(i * 6 + 1) + time * speed) % 1) * height;
        const sway = Math.sin(time * (0.7 + noise(i)) + i) * (0.015 * layer);
        const x = ((noise(i * 6 + 2) + sway + time * 0.008) % 1 + 1) % 1 * width;
        ctx.globalAlpha = 0.25 + layer * 0.2;
        ctx.beginPath();
        ctx.arc(x, y, 1 + layer * 0.85, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    function draw() {
      ctx.drawImage(backdrop, 0, 0);
      if (kind === 'ocean') drawOcean();
      else if (kind === 'aurora') drawAurora();
      else if (kind === 'fireflies') drawFireflies();
      else if (kind === 'cosmos') drawCosmos();
      else if (kind === 'rain') drawRain();
      else if (kind === 'embers') drawEmbers();
      else if (kind === 'snow') drawSnow();
      ctx.globalAlpha = 1;
    }

    function tick(now) {
      if (!previous || now - previous >= 40) {
        if (previous) time += Math.min(now - previous, 100) / 1000;
        previous = now;
        draw();
      }
      frame = requestAnimationFrame(tick);
    }

    function updatePlayback() {
      cancelAnimationFrame(frame);
      previous = 0;
      if (!still && !document.hidden) frame = requestAnimationFrame(tick);
    }

    function resize() {
      paintBackdrop();
      draw();
    }

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    updatePlayback();
    document.addEventListener('visibilitychange', updatePlayback);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener('visibilitychange', updatePlayback);
    };
  }, [day, scene, still]);

  return (
    <div
      className="wallpaper-container daily-landscape"
      aria-hidden="true"
      data-motion={!still}
      data-scene={scene.name}
      style={{ background: `linear-gradient(${scene.top}, ${scene.mid}, ${scene.bottom})` }}
    >
      <canvas ref={ref} className="block h-full w-full" />
    </div>
  );
}

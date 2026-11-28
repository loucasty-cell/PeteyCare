import React, { useEffect, useRef } from 'react';
import { LeafShape, UrgencyLevel } from '../types/lab';
import { getSpeciesById } from '../engine/careEngine';

interface PlantCanvasProps {
  speciesId: string;
  level?: UrgencyLevel;
  ruleId?: string;
  statusLabel?: string;
  animated?: boolean;
  compact?: boolean;
  className?: string;
}

/**
 * Enhanced procedural botanical specimen renderer built upon the supplied
 * Petey Plant Care Lab canvas character.
 * - Serene indoor windowsill atmosphere (flat matte architectural tones, zero loud gradients)
 * - Distinct silhouettes for all 8 canonical species + unknown seedling fallback
 * - Status-driven expressions, subtle droop/posture, and calm contextual cues
 * - Unhurried breathing & sway motion that strictly honors prefers-reduced-motion
 */
export const PlantCanvas: React.FC<PlantCanvasProps> = ({
  speciesId,
  level = 'Routine',
  ruleId = 'steady',
  statusLabel = 'Moisture in range',
  animated = true,
  compact = false,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const species = getSpeciesById(speciesId);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = 460;
    const height = 340;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width * dpr;
    canvas.height = height * dpr;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const shouldAnimate = animated && !reducedMotion;

    let rafId = 0;
    const startTime = performance.now();

    const drawScene = (elapsedSec: number) => {
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      // Motion parameters driven by urgency status
      const swaySpeed =
        level === 'Emergency'
          ? 4.4
          : level === 'Today'
            ? 1.5
            : level === 'Check'
              ? 1.2
              : 0.95;
      const swayAmp = shouldAnimate
        ? level === 'Emergency'
          ? 0.022
          : level === 'Routine'
            ? 0.018
            : 0.012
        : 0;
      const sway = Math.sin(elapsedSec * swaySpeed) * swayAmp;
      const breathe = shouldAnimate ? Math.sin(elapsedSec * 1.45) * 1.4 : 0;

      // Subtle blink cycle every ~4.6 seconds
      const blinkPhase = elapsedSec % 4.6;
      const isBlinking = shouldAnimate && level !== 'Emergency' && blinkPhase > 4.42;

      // Droop factor for thirsty / wilting / emergency states
      const isWilting = ['rot', 'heat', 'wiltwet', 'drywilt', 'verydry', 'wilt'].includes(ruleId);
      const isCold = ruleId === 'freeze' || ruleId === 'cool';
      const isSaturated = ruleId === 'standing' || ruleId === 'flood' || ruleId === 'wet';
      const isYellowing = ruleId === 'yellow' || ruleId === 'burn' || ruleId === 'tips';
      const droopAngle = isWilting ? 0.14 : level === 'Today' ? 0.055 : 0;
      const shiverX = shouldAnimate && isCold ? Math.sin(elapsedSec * 22) * 1.3 : 0;

      // 1. Calm sunlit indoor conservatory backdrop (flat architectural tones, zero gradients)
      ctx.fillStyle = level === 'Emergency' ? '#EFE8E3' : '#E8EDE4';
      ctx.fillRect(0, 0, width, height);

      // Subtle architectural sunlit window panes cast across the matte plaster wall
      ctx.fillStyle =
        level === 'Emergency'
          ? 'rgba(255, 250, 245, 0.34)'
          : ruleId === 'shade'
            ? 'rgba(252, 253, 248, 0.22)'
            : 'rgba(252, 253, 248, 0.54)';
      ctx.beginPath();
      ctx.moveTo(42, 0);
      ctx.lineTo(156, 0);
      ctx.lineTo(116, 286);
      ctx.lineTo(12, 286);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(176, 0);
      ctx.lineTo(286, 0);
      ctx.lineTo(244, 286);
      ctx.lineTo(136, 286);
      ctx.closePath();
      ctx.fill();

      // Subtle architectural wall botanical shadow cast gently behind specimen
      ctx.save();
      ctx.translate(254 + sway * 160, 214);
      ctx.fillStyle = 'rgba(34, 68, 52, 0.045)';
      ctx.beginPath();
      ctx.ellipse(-28, -58, 34, 54, -0.35, 0, Math.PI * 2);
      ctx.ellipse(22, -74, 30, 50, 0.28, 0, Math.PI * 2);
      ctx.ellipse(46, -24, 28, 38, 0.65, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Quiet indoor limestone windowsill ledge with crisp macOS-grade edge line
      ctx.fillStyle = '#DFE2D9';
      ctx.fillRect(0, 286, width, 54);
      ctx.fillStyle = '#CFD4C8';
      ctx.fillRect(0, 286, width, 1.5);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.fillRect(0, 287.5, width, 1);

      // Soft botanical contact shadow beneath saucer
      ctx.beginPath();
      ctx.ellipse(230, 305, 106, 13, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(27, 38, 30, 0.1)';
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(230, 303, 82, 9, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(27, 38, 30, 0.09)';
      ctx.fill();

      // Hand-thrown terracotta saucer / standing water cue
      ctx.beginPath();
      ctx.ellipse(230, 299, 77, 11.5, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#C48163';
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(230, 297, 68, 8, 0, 0, Math.PI * 2);
      ctx.fillStyle = isSaturated ? '#7BA6B0' : '#AC6B4E';
      ctx.fill();

      // Subtle standing water sheen for standing/flood emergencies
      if (isSaturated) {
        ctx.beginPath();
        ctx.ellipse(230, 297, 62, 6, 0, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.62)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      // Apply shiver / calm origin transform for plant & pot
      ctx.save();
      ctx.translate(shiverX, 0);

      // 2. Foliage layer (species-distinct silhouettes)
      ctx.save();
      ctx.translate(230, 224);
      ctx.rotate(sway);
      ctx.translate(-230, -224 + breathe);
      drawFoliage(ctx, species.leafShape, droopAngle, isYellowing, level);
      ctx.restore();

      // 3. Handcrafted terracotta pot (flat warm matte clay tones with crisp rim)
      drawTerracottaPot(ctx, level, ruleId, isBlinking, isSaturated, species.leafShape === 'unknown');

      // 4. Calm minimal contextual indicator
      if (!compact) {
        drawStatusCue(ctx, level, ruleId, elapsedSec, shouldAnimate);
      }

      ctx.restore();
      ctx.restore();
    };

    if (shouldAnimate) {
      const tick = (now: number) => {
        drawScene((now - startTime) / 1000);
        rafId = window.requestAnimationFrame(tick);
      };
      rafId = window.requestAnimationFrame(tick);
    } else {
      drawScene(0.5);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [species.leafShape, level, ruleId, animated, compact]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={`${species.commonName} botanical character showing ${statusLabel} (${level})`}
      className={`block w-full h-auto select-none ${className}`}
      style={{ aspectRatio: '460 / 340' }}
    />
  );
};

function drawFoliage(
  ctx: CanvasRenderingContext2D,
  shape: LeafShape,
  droop: number,
  yellowing: boolean,
  level: UrgencyLevel
) {
  const palette = yellowing
    ? ['#7D8B4C', '#677C45', '#969850']
    : level === 'Emergency'
      ? ['#4F6F4E', '#3F5D42', '#64805C']
      : ['#456F4B', '#315A3E', '#5D875B'];
  const stemColor = yellowing ? '#6A7B47' : '#3C5E41';

  if (shape === 'unknown') {
    // Serene unconfirmed botanical seedling
    const sprouts = [
      { dx: -26, dy: -66, rot: -0.58 - droop },
      { dx: 26, dy: -66, rot: 0.58 + droop },
    ];
    ctx.beginPath();
    ctx.moveTo(230, 224);
    ctx.quadraticCurveTo(228, 186, 230, 158);
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.strokeStyle = stemColor;
    ctx.stroke();

    sprouts.forEach((s, idx) => {
      ctx.save();
      ctx.translate(230 + s.dx * 0.45, 162);
      ctx.rotate(s.rot);
      ctx.beginPath();
      ctx.ellipse(0, -18, 17, 26, 0, 0, Math.PI * 2);
      ctx.fillStyle = palette[idx % palette.length];
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, 6);
      ctx.lineTo(0, -36);
      ctx.strokeStyle = 'rgba(227, 236, 224, 0.55)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();
    });

    // Subtle botanical specimen wooden tag stuck in soil ("?")
    ctx.save();
    ctx.translate(264, 214);
    ctx.rotate(0.14);
    ctx.fillStyle = '#E7DEC8';
    ctx.strokeStyle = '#B8AD92';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(-10, -44, 20, 48, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#5B523E';
    ctx.font = '600 13px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('?', 0, -24);
    ctx.restore();
    return;
  }

  if (shape === 'rosette') {
    // Distinct Aloe Vera desert succulent rosette
    const blades = [
      { ang: -0.82 - droop, len: 112, w: 18, c: palette[0] },
      { ang: 0.82 + droop, len: 112, w: 18, c: palette[0] },
      { ang: -0.48 - droop * 0.6, len: 146, w: 20, c: palette[2] },
      { ang: 0.48 + droop * 0.6, len: 146, w: 20, c: palette[2] },
      { ang: -0.18, len: 168, w: 21, c: palette[1] },
      { ang: 0.18, len: 164, w: 21, c: palette[1] },
      { ang: 0, len: 176, w: 19, c: palette[2] },
    ];
    blades.forEach((b) => {
      ctx.save();
      ctx.translate(230, 226);
      ctx.rotate(b.ang);
      ctx.beginPath();
      ctx.moveTo(-b.w, 0);
      ctx.quadraticCurveTo(-b.w * 0.85, -b.len * 0.55, 0, -b.len);
      ctx.quadraticCurveTo(b.w * 0.85, -b.len * 0.55, b.w, 0);
      ctx.closePath();
      ctx.fillStyle = b.c;
      ctx.fill();
      // Subtle pale succulent edge highlight & tiny serrations
      ctx.strokeStyle = 'rgba(225, 238, 214, 0.48)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();
    });
    return;
  }

  if (shape === 'spear') {
    // Upright architectural Snake Plant blades with gentle horizontal banding
    const spears = [
      { x: -46, h: 138, rot: -0.14 - droop * 0.5, w: 17 },
      { x: -24, h: 176, rot: -0.05, w: 19 },
      { x: 0, h: 196, rot: 0.01, w: 20 },
      { x: 24, h: 170, rot: 0.07, w: 18 },
      { x: 46, h: 134, rot: 0.15 + droop * 0.5, w: 16 },
    ];
    spears.forEach((s, idx) => {
      ctx.save();
      ctx.translate(230 + s.x, 226);
      ctx.rotate(s.rot);
      ctx.beginPath();
      ctx.moveTo(-s.w * 0.85, 0);
      ctx.quadraticCurveTo(-s.w * 1.15, -s.h * 0.52, 0, -s.h);
      ctx.quadraticCurveTo(s.w * 1.15, -s.h * 0.52, s.w * 0.85, 0);
      ctx.closePath();
      ctx.fillStyle = palette[idx % palette.length];
      ctx.fill();

      // Clip for subtle variegated bands + pale chartreuse margin
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = 'rgba(210, 226, 178, 0.28)';
      ctx.lineWidth = 4;
      for (let y = -22; y > -s.h + 14; y -= 20) {
        ctx.beginPath();
        ctx.moveTo(-s.w, y);
        ctx.quadraticCurveTo(0, y - 5, s.w, y + 2);
        ctx.stroke();
      }
      ctx.restore();

      ctx.strokeStyle = '#C9D38E';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    });
    return;
  }

  if (shape === 'palm') {
    // Graceful feathered Areca Palm fronds
    const fronds = [
      { ex: -102, ey: -96, rot: -0.78 - droop },
      { ex: -62, ey: -148, rot: -0.44 - droop * 0.6 },
      { ex: 0, ey: -172, rot: -0.04 },
      { ex: 66, ey: -146, rot: 0.44 + droop * 0.6 },
      { ex: 104, ey: -94, rot: 0.78 + droop },
    ];
    fronds.forEach((f, i) => {
      const sx = 230 + (i - 2) * 7;
      const sy = 224;
      const tx = 230 + f.ex;
      const ty = 222 + f.ey;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(230 + f.ex * 0.35, ty + 34, tx, ty);
      ctx.strokeStyle = stemColor;
      ctx.lineWidth = 3.2;
      ctx.stroke();

      // Draw pinnate leaflets along upper two-thirds of each frond
      for (let t = 0.32; t <= 0.96; t += 0.13) {
        const px = (1 - t) * (1 - t) * sx + 2 * (1 - t) * t * (230 + f.ex * 0.35) + t * t * tx;
        const py = (1 - t) * (1 - t) * sy + 2 * (1 - t) * t * (ty + 34) + t * t * ty;
        const leafLen = 28 * (1 - (t - 0.5) * 0.7);
        for (const side of [-1, 1]) {
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(f.rot + side * 0.85);
          ctx.beginPath();
          ctx.ellipse(0, -leafLen * 0.5, 4.2, leafLen * 0.55, 0, 0, Math.PI * 2);
          ctx.fillStyle = palette[i % palette.length];
          ctx.fill();
          ctx.restore();
        }
      }
    });
    return;
  }

  if (shape === 'ribbon') {
    // Arching variegated Spider Plant ribbons
    const ribbons = [
      [-126, -24],
      [-104, -74],
      [-70, -118],
      [-32, -148],
      [26, -152],
      [76, -108],
      [116, -42],
    ];
    ribbons.forEach(([rx, ry], i) => {
      const sx = 230 + (i - 3) * 6;
      const sy = 224;
      const ex = 230 + rx;
      const ey = 220 + ry + droop * 95;
      const cx = 230 + rx * 0.42;
      const cy = Math.min(sy, ey) - 44;

      ctx.beginPath();
      ctx.moveTo(sx - 5, sy);
      ctx.quadraticCurveTo(cx, cy - 8, ex, ey);
      ctx.quadraticCurveTo(cx, cy + 5, sx + 5, sy);
      ctx.closePath();
      ctx.fillStyle = palette[i % palette.length];
      ctx.fill();

      // Cream variegated center stripe
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(cx, cy - 2, ex, ey);
      ctx.strokeStyle = '#E5E9B8';
      ctx.lineWidth = 2.6;
      ctx.stroke();
    });
    return;
  }

  // Broad-leaf botanical species: split (Monstera), heart (Pothos), oval (Peacock), fiddle (Fiddle-Leaf Fig)
  const stems: Array<[number, number]> = [
    [-92, -68],
    [-68, -134],
    [-8, -162],
    [58, -140],
    [96, -82],
    [28, -80],
  ];

  stems.forEach(([x, y], i) => {
    const sx = 230 + i * 5 - 12;
    const sy = 224;
    const ex = 230 + x;
    const ey = 216 + y + droop * 80;

    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(230 + x * 0.25, ey + 44, ex, ey);
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.strokeStyle = stemColor;
    ctx.stroke();

    ctx.save();
    ctx.translate(ex, ey);
    const angle = x / 162 + (x < 0 ? -droop : droop);
    ctx.rotate(angle);

    const w = shape === 'fiddle' ? 35 : 37;
    const h = shape === 'fiddle' ? 46 : 43;

    ctx.beginPath();
    ctx.moveTo(0, h * 0.58);
    if (shape === 'split') {
      for (const side of [-1, 1]) {
        const direction =
          side === -1
            ? [0.65, 0.33, 0, -0.35, -0.65, -1]
            : [-0.65, -0.35, 0, 0.33, 0.65, 0.8];
        direction.forEach((t, j) => {
          ctx.quadraticCurveTo(
            side * w,
            t * h - 5,
            side * (j % 2 === 0 ? w * 0.86 : w * 0.48),
            t * h
          );
        });
      }
    } else if (shape === 'heart') {
      ctx.bezierCurveTo(-w, -2, -w, -h, 0, -h * 0.42);
      ctx.bezierCurveTo(w, -h, w, -2, 0, h * 0.58);
    } else if (shape === 'fiddle') {
      ctx.bezierCurveTo(-w, -4, -w * 0.35, -7, -w * 0.84, -h * 0.6);
      ctx.bezierCurveTo(-w, -h * 1.18, w, -h * 1.18, w * 0.84, -h * 0.6);
      ctx.bezierCurveTo(w * 0.35, -7, w, -4, 0, h * 0.58);
    } else {
      ctx.quadraticCurveTo(-w * 1.48, -6, 0, -h);
      ctx.quadraticCurveTo(w * 1.42, -5, 0, h * 0.58);
    }
    ctx.closePath();

    ctx.fillStyle = palette[i % palette.length];
    ctx.fill();

    // Subtle botanical leaf veins clipped cleanly inside the leaf silhouette
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.quadraticCurveTo(-3, 0, 0, -h);
    ctx.strokeStyle = 'rgba(187, 210, 160, 0.55)';
    ctx.lineWidth = 1.7;
    ctx.stroke();

    for (let j = 0; j < 4; j++) {
      const yy = -18 + j * 10;
      ctx.beginPath();
      ctx.moveTo(-w * 0.74, yy - 9);
      ctx.lineTo(0, yy);
      ctx.lineTo(w * 0.74, yy - 9);
      ctx.lineWidth = shape === 'oval' ? 3.2 : 1.15;
      ctx.strokeStyle =
        shape === 'oval' ? 'rgba(218, 229, 198, 0.45)' : 'rgba(187, 210, 160, 0.38)';
      ctx.stroke();
    }
    ctx.restore();

    ctx.restore();
  });
}

function drawTerracottaPot(
  ctx: CanvasRenderingContext2D,
  level: UrgencyLevel,
  ruleId: string,
  isBlinking: boolean,
  isSaturated: boolean,
  isUnknown: boolean
) {
  // Pot body (matte flat terracotta with crisp architectural shading strip—no shiny gradients)
  ctx.beginPath();
  ctx.moveTo(170, 224);
  ctx.lineTo(184, 279);
  ctx.quadraticCurveTo(189, 297, 230, 296);
  ctx.quadraticCurveTo(270, 297, 277, 279);
  ctx.lineTo(290, 224);
  ctx.closePath();
  ctx.fillStyle = isUnknown ? '#B9886B' : '#C47958';
  ctx.fill();

  // Soft sunlit side highlight band (flat polygon)
  ctx.beginPath();
  ctx.moveTo(174, 226);
  ctx.lineTo(186, 278);
  ctx.quadraticCurveTo(192, 290, 206, 293);
  ctx.lineTo(198, 226);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 240, 226, 0.22)';
  ctx.fill();

  // Clay lip rim
  ctx.beginPath();
  ctx.ellipse(230, 224, 62, 13, 0, 0, Math.PI * 2);
  ctx.fillStyle = isUnknown ? '#C99A7D' : '#D38B6A';
  ctx.fill();

  // Organic potting soil
  ctx.beginPath();
  ctx.ellipse(230, 224, 53, 8.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = isSaturated ? '#3B3028' : '#564538';
  ctx.fill();

  // Expressive botanical face reflecting the exact evaluated CareResult level
  const eyeY = 254;
  const leftEyeX = 213;
  const rightEyeX = 247;

  // Rosy clay cheeks
  ctx.fillStyle = level === 'Emergency' ? 'rgba(138, 43, 36, 0.22)' : 'rgba(168, 86, 78, 0.34)';
  ctx.beginPath();
  ctx.ellipse(202, 263, 6.5, 3.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(258, 263, 6.5, 3.2, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#3B251E';
  ctx.fillStyle = '#3B251E';
  ctx.lineWidth = 2.1;
  ctx.lineCap = 'round';

  // Eyes
  if (isBlinking) {
    for (const ex of [leftEyeX, rightEyeX]) {
      ctx.beginPath();
      ctx.moveTo(ex - 4.5, eyeY);
      ctx.quadraticCurveTo(ex, eyeY + 2.5, ex + 4.5, eyeY);
      ctx.stroke();
    }
  } else if (level === 'Emergency') {
    // Wide alert eyes + furrowed worried brows
    for (const ex of [leftEyeX, rightEyeX]) {
      ctx.beginPath();
      ctx.ellipse(ex, eyeY, 4.4, 5.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FCFBF8';
      ctx.beginPath();
      ctx.arc(ex - 1.2, eyeY - 1.6, 1.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3B251E';
    }
    // Furrowed brows
    ctx.beginPath();
    ctx.moveTo(leftEyeX - 6, eyeY - 9);
    ctx.lineTo(leftEyeX + 4, eyeY - 6);
    ctx.moveTo(rightEyeX + 6, eyeY - 9);
    ctx.lineTo(rightEyeX - 4, eyeY - 6);
    ctx.stroke();
  } else if (level === 'Check') {
    // One curious raised brow, focused eyes
    for (const ex of [leftEyeX, rightEyeX]) {
      ctx.beginPath();
      ctx.ellipse(ex, eyeY, 3.8, 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(leftEyeX - 5, eyeY - 8);
    ctx.lineTo(leftEyeX + 4, eyeY - 8);
    ctx.moveTo(rightEyeX - 4, eyeY - 11);
    ctx.quadraticCurveTo(rightEyeX + 1, eyeY - 13, rightEyeX + 6, eyeY - 9);
    ctx.stroke();
  } else if (level === 'Today') {
    // Soft pleading thirsty eyes
    for (const ex of [leftEyeX, rightEyeX]) {
      ctx.beginPath();
      ctx.ellipse(ex, eyeY + 1, 4, 5.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FCFBF8';
      ctx.beginPath();
      ctx.arc(ex - 1, eyeY - 0.8, 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3B251E';
    }
  } else {
    // Serene Routine / Monitor eyes
    for (const ex of [leftEyeX, rightEyeX]) {
      ctx.beginPath();
      ctx.ellipse(ex, eyeY, 3.8, 5.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FCFBF8';
      ctx.beginPath();
      ctx.arc(ex - 1.1, eyeY - 1.8, 1.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3B251E';
    }
  }

  // Mouth based on exact status / urgency
  ctx.beginPath();
  if (level === 'Emergency') {
    ctx.moveTo(223, 267);
    ctx.quadraticCurveTo(230, 258, 237, 267);
  } else if (level === 'Check') {
    ctx.moveTo(224, 263);
    ctx.quadraticCurveTo(230, 261, 236, 263);
  } else if (level === 'Today') {
    if (ruleId === 'pest') {
      ctx.moveTo(224, 264);
      ctx.lineTo(236, 264);
    } else {
      ctx.ellipse(230, 264, 3.2, 4, 0, 0, Math.PI * 2);
    }
  } else if (level === 'Monitor') {
    ctx.moveTo(224, 261);
    ctx.quadraticCurveTo(230, 266, 236, 261);
  } else {
    // Calm, warm smile for Routine
    ctx.moveTo(223, 259);
    ctx.quadraticCurveTo(230, 268, 237, 259);
  }
  ctx.stroke();
}

function drawStatusCue(
  ctx: CanvasRenderingContext2D,
  level: UrgencyLevel,
  ruleId: string,
  elapsedSec: number,
  shouldAnimate: boolean
) {
  const bob = shouldAnimate ? Math.sin(elapsedSec * 2.2) * 3 : 0;

  if (level === 'Today' && ['dry', 'verydry', 'drywilt'].includes(ruleId)) {
    // Single calm botanical water droplet cue on upper right
    ctx.save();
    ctx.translate(342, 86 + bob);
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.bezierCurveTo(8, 0, 9, 8, 0, 11);
    ctx.bezierCurveTo(-9, 8, -8, 0, 0, -11);
    ctx.closePath();
    ctx.fillStyle = '#5F8D8B';
    ctx.fill();
    ctx.restore();
  } else if (level === 'Emergency') {
    // Crisp matte alert triangle badge on upper right
    ctx.save();
    ctx.translate(344, 82 + bob * 0.5);
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.lineTo(13, 10);
    ctx.lineTo(-13, 10);
    ctx.closePath();
    ctx.fillStyle = '#8A2B24';
    ctx.fill();
    ctx.fillStyle = '#FCFBF8';
    ctx.fillRect(-1.2, -5, 2.4, 7.5);
    ctx.fillRect(-1.2, 4.5, 2.4, 2.4);
    ctx.restore();
  }
}

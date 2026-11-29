import React from 'react';

export interface PeteyLogoProps {
  /** Pixel width and height of the square logo mark. */
  size?: number;
  /** Enables a subtle tactile Duolingo-grade canopy hover spring. */
  interactive?: boolean;
  /** Optional accessible label (defaults to decorative when paired with adjacent text). */
  title?: string;
  className?: string;
}

/**
 * Official PeteyCare Lab potted monstera mascot brand mark.
 * Crisp scalable vector matching the lab emblem with dark botanical ink outlines,
 * chartreuse-lime fenestrated leaves, and smiling specimen pot.
 */
export const PeteyLogo: React.FC<PeteyLogoProps> = ({
  size = 32,
  interactive = false,
  title,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 120 120"
    fill="none"
    role={title ? 'img' : undefined}
    aria-label={title}
    aria-hidden={title ? undefined : true}
    className={`shrink-0 ${interactive ? 'petey-logo-interactive' : ''} ${className}`}
  >
    <g className={interactive ? 'petey-logo-canopy' : undefined}>
      {/* Top center sprouting bud leaf */}
      <path
        d="M59 35 C51 27 51 17 61 10 C68 17 68 27 59 35 Z"
        fill="#A5D332"
        stroke="#0E4D12"
        strokeWidth="4.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M59.2 31.5 C59.2 25 60.4 20 61.5 16.5"
        stroke="#0E4D12"
        strokeWidth="2.6"
        strokeLinecap="round"
      />

      {/* Large upper-left fenestrated monstera leaf */}
      <path
        d="M56 61 C56 41 44 26 28 28 C17 29 14 38 16 43 C21 39 27 40 28 43 C23 45 18 48 19 54 C21 60 30 61 36 56 C38 54 39 58 37 61 C44 62 50 60 56 61 Z"
        fill="#A3D130"
        stroke="#0E4D12"
        strokeWidth="4.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M54.5 57 C50 47 43 39 33 35"
        stroke="#0E4D12"
        strokeWidth="2.8"
        strokeLinecap="round"
      />

      {/* Large upper-right fenestrated monstera leaf */}
      <path
        d="M60 61 C58 43 68 27 84 29 C87 29.5 89 31 86 34 C83 36.5 85 39 90 36 C94 33.5 99 36 101 40 C102 47 93 58 81 60 C72 61.5 65 59 60 61 Z"
        fill="#A6D433"
        stroke="#0E4D12"
        strokeWidth="4.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M61.5 57 C67 47 75 41 85 39"
        stroke="#0E4D12"
        strokeWidth="2.8"
        strokeLinecap="round"
      />

      {/* Lower-left small leaf */}
      <path
        d="M55 81 C46 72 34 65 21 68 C26 77 38 82 55 81 Z"
        fill="#86BC21"
        stroke="#0E4D12"
        strokeWidth="4.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M50 79 C43 74 36 71.5 29.5 71"
        stroke="#0E4D12"
        strokeWidth="2.4"
        strokeLinecap="round"
      />

      {/* Lower-right small leaf */}
      <path
        d="M61 81 C65 70 76 66 90 69 C85 78 74 82 61 81 Z"
        fill="#9BCD2C"
        stroke="#0E4D12"
        strokeWidth="4.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M65 79 C71 74.5 77 72 83 71.5"
        stroke="#0E4D12"
        strokeWidth="2.4"
        strokeLinecap="round"
      />

      {/* Central stem */}
      <path
        d="M58 81 C57.5 72 58 65 58.5 57"
        stroke="#0E4D12"
        strokeWidth="5.2"
        strokeLinecap="round"
      />
    </g>

    {/* Rounded flower pot body */}
    <path
      d="M36 90 L84 90 L81 102 C79.5 107.8 74.5 111 68 111 L52 111 C45.5 111 40.5 107.8 39 102 Z"
      fill="#FCFBF8"
      stroke="#0E4D12"
      strokeWidth="5"
      strokeLinejoin="round"
    />

    {/* Flower pot rim collar */}
    <rect
      x="31"
      y="80"
      width="58"
      height="11.5"
      rx="5.75"
      fill="#FCFBF8"
      stroke="#0E4D12"
      strokeWidth="5"
      strokeLinejoin="round"
    />

    {/* Cute pot face: vertical eyes and smile */}
    <rect x="48.8" y="96.2" width="4.4" height="7.6" rx="2.2" fill="#0E4D12" />
    <rect x="66.8" y="96.2" width="4.4" height="7.6" rx="2.2" fill="#0E4D12" />
    <path
      d="M55.8 101.6 C57.5 104.6 62.5 104.6 64.2 101.6"
      stroke="#0E4D12"
      strokeWidth="3.6"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Synchronously draws the crisp vector PeteyCare Lab emblem onto a 2D HTMLCanvasElement
 * (used for publication-ready High-Resolution 3D PNG Snapshot telemetry plates).
 */
export function drawPeteyLogoOnCanvas(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number
): void {
  const scale = size / 120;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const drawPath = (
    d: string,
    fill: string | null,
    stroke: string | null,
    lineWidth: number
  ) => {
    const p = new Path2D(d);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill(p);
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.stroke(p);
    }
  };

  // Top center sprouting bud leaf
  drawPath('M59 35 C51 27 51 17 61 10 C68 17 68 27 59 35 Z', '#A5D332', '#0E4D12', 4.4);
  drawPath('M59.2 31.5 C59.2 25 60.4 20 61.5 16.5', null, '#0E4D12', 2.6);

  // Upper-left fenestrated leaf
  drawPath(
    'M56 61 C56 41 44 26 28 28 C17 29 14 38 16 43 C21 39 27 40 28 43 C23 45 18 48 19 54 C21 60 30 61 36 56 C38 54 39 58 37 61 C44 62 50 60 56 61 Z',
    '#A3D130',
    '#0E4D12',
    4.6
  );
  drawPath('M54.5 57 C50 47 43 39 33 35', null, '#0E4D12', 2.8);

  // Upper-right fenestrated leaf
  drawPath(
    'M60 61 C58 43 68 27 84 29 C87 29.5 89 31 86 34 C83 36.5 85 39 90 36 C94 33.5 99 36 101 40 C102 47 93 58 81 60 C72 61.5 65 59 60 61 Z',
    '#A6D433',
    '#0E4D12',
    4.6
  );
  drawPath('M61.5 57 C67 47 75 41 85 39', null, '#0E4D12', 2.8);

  // Lower-left & lower-right small leaves
  drawPath('M55 81 C46 72 34 65 21 68 C26 77 38 82 55 81 Z', '#86BC21', '#0E4D12', 4.4);
  drawPath('M50 79 C43 74 36 71.5 29.5 71', null, '#0E4D12', 2.4);

  drawPath('M61 81 C65 70 76 66 90 69 C85 78 74 82 61 81 Z', '#9BCD2C', '#0E4D12', 4.4);
  drawPath('M65 79 C71 74.5 77 72 83 71.5', null, '#0E4D12', 2.4);

  // Central stem
  drawPath('M58 81 C57.5 72 58 65 58.5 57', null, '#0E4D12', 5.2);

  // Flower pot body
  drawPath(
    'M36 90 L84 90 L81 102 C79.5 107.8 74.5 111 68 111 L52 111 C45.5 111 40.5 107.8 39 102 Z',
    '#FCFBF8',
    '#0E4D12',
    5
  );

  // Flower pot rim collar
  ctx.fillStyle = '#FCFBF8';
  ctx.strokeStyle = '#0E4D12';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(31, 80, 58, 11.5, 5.75);
  ctx.fill();
  ctx.stroke();

  // Eyes & smile
  ctx.fillStyle = '#0E4D12';
  ctx.beginPath();
  ctx.roundRect(48.8, 96.2, 4.4, 7.6, 2.2);
  ctx.roundRect(66.8, 96.2, 4.4, 7.6, 2.2);
  ctx.fill();
  drawPath('M55.8 101.6 C57.5 104.6 62.5 104.6 64.2 101.6', null, '#0E4D12', 3.6);

  ctx.restore();
}

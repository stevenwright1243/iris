// Draws dictation's bars (voice-bars.ts) on a page's canvas.
import { BARS, type VoiceBars } from './voice-bars';

/**
 * Draws `bars` over the whole of a canvas `width` by `height`; in greys
 * unless `live` (the mic isn't open yet).
 */
export const drawVoice = (
  pen: CanvasRenderingContext2D,
  bars: VoiceBars,
  width: number,
  height: number,
  live: boolean,
) => {
  const middle = height / 2;
  const colour = (hue: number, light: number, alpha: number) =>
    `hsl(${hue} ${live ? 100 : 0}% ${live ? light : light * 0.6}% / ${alpha})`;
  pen.clearRect(0, 0, width, height);

  // A glow behind them, as bright as it's lively.
  const energy = bars.energy();
  const glow = pen.createRadialGradient(0, 0, 0, 0, 0, middle);
  glow.addColorStop(0, colour(bars.hue(0), 60, 0.1 + 0.45 * energy));
  glow.addColorStop(1, colour(bars.hue(0), 60, 0));
  // Round, then stretched as wide as the canvas.
  pen.save();
  pen.translate(width / 2, middle);
  pen.scale(width / height, 1);
  pen.fillStyle = glow;
  pen.fillRect(-middle, -middle, height, height);
  pen.restore();

  const step = width / BARS;
  pen.lineCap = 'round';
  bars.heights.forEach((each, n) => {
    const thick = step * 0.42;
    const x = step * (n + 0.5);
    // Less the round ends.
    const half = Math.min(1, each) * (middle - thick * 1.1);
    const line = (wide: number, style: string) => {
      pen.lineWidth = wide;
      pen.strokeStyle = style;
      pen.beginPath();
      pen.moveTo(x, middle - half);
      pen.lineTo(x, middle + half);
      pen.stroke();
    };
    // Neon: a wide faint line under a bright one.
    line(thick * 2.2, colour(bars.hue(n), 60, 0.28));
    line(thick, colour(bars.hue(n), 72, 1));
  });

  for (const spark of bars.sparks()) {
    pen.fillStyle = colour(spark.hue, 80, spark.left);
    pen.beginPath();
    pen.arc(
      spark.x * width,
      middle - spark.y * middle,
      height * 0.035 * (0.4 + spark.left),
      0,
      Math.PI * 2,
    );
    pen.fill();
  }
};

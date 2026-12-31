// THE HORIZON's art in a 100 by 100 box: a half sun on a straight horizon,
// five rays above it, two short waves below. BadgeIcon and the share card both
// draw from here, so the two can never drift apart.
const HORIZON_Y = 55;
const RAYS = [160, 125, 90, 55, 20]
  .map((deg) => {
    const at = (r: number) => `${(50 + r * Math.cos((deg * Math.PI) / 180)).toFixed(1)} ${(HORIZON_Y - r * Math.sin((deg * Math.PI) / 180)).toFixed(1)}`;
    return `M${at(29)}L${at(42)}`;
  })
  .join('');
const wave = (x: number, y: number) => `M${x} ${y}q5 -7 10 0t10 0t10 0t10 0`;

export const HORIZON_SUN = `M31 ${HORIZON_Y}a19 19 0 0 1 38 0z`;
export const HORIZON_LINES = `M7 ${HORIZON_Y}H93${RAYS}${wave(30, 73)}${wave(30, 88)}`;
export const HORIZON_STROKE = 6;

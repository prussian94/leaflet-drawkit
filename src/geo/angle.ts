// Angles are in degrees, and directions are clockwise from north.

/** Degrees times this are radians. */
export const RADIANS = Math.PI / 180;

/** Holding Shift turns in steps of this many degrees. */
export const STEP = 15;

/** An angle from 0 to 360, without 360. */
export const turned = (degrees: number): number => (degrees % 360 + 360) % 360;

/** The shortest turn to an angle: from -180, which is left, to 180. */
export const shortest = (degrees: number): number => -(turned(180 - degrees) - 180);

/** An angle in whole steps while Shift is down. */
export const inSteps = (degrees: number, lock: boolean): number => lock ? Math.round(degrees / STEP) * STEP : degrees;

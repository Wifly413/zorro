const THETA = { min: -1.85, max: -0.75, start: -1.05 };
const PHI = { min: 0.62, max: 1.52, start: 1.38 };
const RADIUS = { min: 3.4, max: 8.2, start: 4.4 };

/** @param {string | null} value @param {number} fallback */
function readNumber(value, fallback) {
  const parsed = Number.parseFloat(value ?? '');
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** @param {number} value @param {{ min: number, max: number }} limits @param {number} fallback */
function bound(value, limits, fallback) {
  return Number.isNaN(value) ? fallback : Math.max(limits.min, Math.min(limits.max, value));
}

/** @param {number} current @param {number} goal @param {number} amount */
function approach(current, goal, amount) {
  const next = current + (goal - current) * amount;
  return Math.abs(goal - next) < 1e-4 ? goal : next;
}

export class Orbit {
  #home;
  #goal;
  #current;
  #startsMoving;
  #direction = 1;

  /** @param {string} search */
  constructor(search) {
    const params = new URLSearchParams(search);
    this.#home = {
      theta: bound(readNumber(params.get('theta'), THETA.start), THETA, THETA.start),
      phi: bound(readNumber(params.get('phi'), PHI.start), PHI, PHI.start),
      radius: bound(readNumber(params.get('r'), RADIUS.start), RADIUS, RADIUS.start),
    };
    this.#goal = { ...this.#home };
    this.#current = { ...this.#home };
    this.#startsMoving = readNumber(params.get('spin'), 1) > 0;
  }

  get theta() { return this.#current.theta; }
  get phi() { return this.#current.phi; }
  get radius() { return this.#current.radius; }
  get goalRadius() { return this.#goal.radius; }
  get startsMoving() { return this.#startsMoving; }
  get isSettled() {
    return (
      this.#current.theta === this.#goal.theta &&
      this.#current.phi === this.#goal.phi &&
      this.#current.radius === this.#goal.radius
    );
  }

  rotate(thetaDelta = 0, phiDelta = 0) {
    this.#goal.theta = bound(this.#goal.theta + thetaDelta, THETA, this.#goal.theta);
    this.#goal.phi = bound(this.#goal.phi + phiDelta, PHI, this.#goal.phi);
  }

  /** @param {number} radius */
  dollyTo(radius) {
    this.#goal.radius = bound(radius, RADIUS, this.#goal.radius);
  }

  reset() {
    Object.assign(this.#goal, this.#home);
    this.#direction = 1;
  }

  /** @param {number} dt @param {'drift' | 'settle' | 'snap'} mode */
  advance(dt, mode) {
    if (mode === 'drift') {
      this.rotate(dt * 0.05 * this.#direction);
      if (this.#goal.theta < THETA.min + 0.03) this.#direction = 1;
      if (this.#goal.theta > THETA.max - 0.03) this.#direction = -1;
    }

    const amount = mode === 'snap' ? 1 : Math.min(1, dt * 6);
    this.#current.theta = approach(this.#current.theta, this.#goal.theta, amount);
    this.#current.phi = approach(this.#current.phi, this.#goal.phi, amount);
    this.#current.radius = approach(this.#current.radius, this.#goal.radius, amount);
  }
}

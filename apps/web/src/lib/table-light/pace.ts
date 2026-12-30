/** Over this between two animation frames, one came late (30 a second, as when saving power, is fine). */
export const LATE_MS = 42;
/** This much late time in a row costs the light a step; the frame guard needs a second. */
const ENOUGH_MS = 250;
/** One long stop is a page loading or a tab coming back, not a slow device. */
const MOST_MS = 90;

/**
 * What the light gives up as frames come late: 0 nothing; 1 most of its pixels, haze, shafts
 * and reflection; 2 all of it. Feed it the time between animation frames, not between the
 * map's: a hand drawing the map slowly makes few of those on any device.
 */
export function pacer(onLevel: (level: 1 | 2) => void): (ms: number) => void {
  let level = 0;
  let late = 0;
  return (ms) => {
    late = ms > LATE_MS ? late + Math.min(ms, MOST_MS) : Math.max(0, late - ms);
    if (late < ENOUGH_MS || level === 2) return;
    late = 0;
    level++;
    onLevel(level as 1 | 2);
  };
}

/** What the graphics have been handed and have not finished yet. */
export type Fence = { set(): void; passed(): boolean };

export function fenceOf(gl: WebGL2RenderingContext): Fence {
  let sync: WebGLSync | null = null;
  return {
    set() {
      gl.deleteSync(sync);
      sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
    },
    // a lost context has none, and nothing to wait for
    passed: () =>
      !sync ||
      gl.isContextLost() ||
      gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.SIGNALED,
  };
}

/** Good graphics may say a few frames late that one is done; over this they are behind. */
export const BEHIND_MS = 100;

/**
 * How far the graphics are behind. The browser only queues what is drawn: on a slow device the page
 * goes on at 60 frames a second while the queue grows, and then stops for many seconds. So one
 * frame at a time is watched until the graphics are done with it.
 */
export function backlog(fence: Fence) {
  let since: number | null = null;
  let held = false;
  return {
    get pending() {
      return since !== null;
    },
    drawn(now: number) {
      if (since !== null) return;
      since = now;
      fence.set();
    },
    /**
     * `waiting`: the one watched is not done, so the page's own pace says nothing yet; `behind`:
     * draw no more until it is; `ms`: what it took, once it is done, if that was too long.
     */
    look(now: number): { waiting: boolean; behind: boolean; ms: number } {
      if (since === null) return { waiting: false, behind: false, ms: 0 };
      const ms = now - since;
      if (!fence.passed()) {
        if (ms > BEHIND_MS && !held) {
          held = true;
          fence.set(); // after all that was drawn since, which has to be done too
        }
        return { waiting: true, behind: held, ms: 0 };
      }
      since = null;
      held = false;
      return { waiting: false, behind: false, ms: ms > BEHIND_MS ? ms : 0 };
    },
  };
}

/** Up to three frame samples per projection, stopping on the first recovery.
 * A new projection changes the rendering load. Ordinary wakes do not. */
export function recoveryBudget() {
  const attempts = 3;
  let left = attempts;
  return {
    take() {
      if (!left) return false;
      left--;
      return true;
    },
    recovered() {
      left = 0;
    },
    projectionChanged() {
      left = attempts;
    },
  };
}

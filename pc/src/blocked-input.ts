// Shared by the parts of the real Windows port that press keys.

// Warns when Windows took fewer presses than sent: it blocks input to a
// program running as administrator in front. How many, never what: the log
// may be read by others.
export const warnIfBlocked = (
  what: string,
  { taken, sent }: { taken: number; sent: number },
) => {
  if (taken < sent) {
    console.warn(
      `Windows took ${taken} of ${sent} presses for ${what} (a program running as administrator in front?)`,
    );
  }
};

export const redirectSystemPath = ({
  initial,
  path,
}: {
  initial: boolean;
  path: string;
}): string | null => {
  if (!initial) {
    try {
      const url = new URL(path);

      if (
        url.protocol === "gloups-health:" &&
        url.hostname === "auth-complete" &&
        /^\/[^/]+$/u.test(url.pathname)
      ) {
        // WebBrowser resolves the active provider promise. Router navigation
        // would remount its screen before it can show cancellation or errors.
        return null;
      }
    } catch {
      // Leave malformed or relative paths to Router's normal handling.
    }
  }

  return path;
};

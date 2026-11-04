export const mobileRelease = (
  configured: string | undefined,
  version: string | undefined
) => {
  if (configured && /^[\w.+-]{1,64}$/u.test(configured)) {
    return configured;
  }

  return `gloups-mobile.${version ?? "unknown"}`;
};

const photos = {
  // Giza and Luxor photos by Muhammed Fatih Beki on Pexels (36224716 and 35433028).
  giza: {
    avif: "/media/auth/giza-1080-62355a944885.avif 1080w, /media/auth/giza-1620-21b8653e2347.avif 1620w",
    webp: "/media/auth/giza-1080-92e6927201fb.webp 1080w, /media/auth/giza-1620-49c2edd2a3d0.webp 1620w",
  },
  luxor: {
    avif: "/media/auth/luxor-1080-636250ee81a0.avif 1080w, /media/auth/luxor-1620-753dc3b4e7cc.avif 1620w",
    webp: "/media/auth/luxor-1080-2262d1d4b4fc.webp 1080w, /media/auth/luxor-1620-21bae6f84289.webp 1620w",
  },
};

const desktopMedia = "(min-width: 64rem)";
const transparentPixel = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
// The crop is 0.9 times as wide as it is tall. A tall panel can need more pixels than its width suggests.
const widthToCoverHeight = "calc(90vh - 3.6rem)";
const photoSizes = {
  giza: `max(52.4vw, ${widthToCoverHeight})`,
  luxor: `(min-width: 80rem) max(47vw, ${widthToCoverHeight}), max(43.2vw, ${widthToCoverHeight})`,
};

export function AuthScenicPhoto({ scene }: Readonly<{ scene: keyof typeof photos }>) {
  const { avif, webp } = photos[scene];
  return (
    <>
      <picture aria-hidden="true">
        <source type="image/avif" media={desktopMedia} srcSet={avif} sizes={photoSizes[scene]} />
        <source type="image/webp" media={desktopMedia} srcSet={webp} sizes={photoSizes[scene]} />
        {/* eslint-disable-next-line @next/next/no-img-element -- pre-encoded desktop photos with an inline fallback */}
        <img
          src={transparentPixel}
          alt=""
          decoding="async"
          className="absolute inset-0 -z-20 size-full object-cover opacity-95 dark:opacity-85"
        />
      </picture>
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-t from-black/75 via-black/10 to-black/35" />
    </>
  );
}

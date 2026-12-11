// Giza photo from Unsplash, originally served as photo-1677775766807-ff09c770da6e.
const portraitMedia = "(max-width: 39.999rem)";
const portraitSizes = "calc(100vw - 2rem)";
const wideSizes = "(min-width: 64rem) min(96rem, calc(100vw - 17rem)), calc(100vw - 3rem)";
const wideWebp = "/media/dashboard/giza-wide-1280-a7c716668f56.webp";

export function DashboardScenicPhoto() {
  return (
    <picture aria-hidden="true">
      <source
        type="image/avif"
        media={portraitMedia}
        sizes={portraitSizes}
        srcSet="/media/dashboard/giza-portrait-720-a773e250cd63.avif 720w, /media/dashboard/giza-portrait-960-f98f7da83c5c.avif 960w"
      />
      <source
        type="image/webp"
        media={portraitMedia}
        sizes={portraitSizes}
        srcSet="/media/dashboard/giza-portrait-720-d3910e63801a.webp 720w, /media/dashboard/giza-portrait-960-4e152d896395.webp 960w"
      />
      <source
        type="image/avif"
        sizes={wideSizes}
        srcSet="/media/dashboard/giza-wide-1280-5d5140f63b57.avif 1280w, /media/dashboard/giza-wide-1600-be983a0cf37c.avif 1600w"
      />
      {/* eslint-disable-next-line @next/next/no-img-element -- responsive crops are encoded and served as static files */}
      <img
        src={wideWebp}
        srcSet={`${wideWebp} 1280w, /media/dashboard/giza-wide-1600-fec0c4ce7daf.webp 1600w`}
        sizes={wideSizes}
        alt=""
        decoding="async"
        className="absolute inset-0 -z-20 size-full object-cover object-center opacity-90 contrast-[1.08] brightness-[1.12] transition-all duration-300 sm:object-[70%_center] dark:opacity-95 dark:contrast-[1.10] dark:brightness-[1.20]"
      />
    </picture>
  );
}

import { PublicFooter, PublicHeader } from "@/components/public-site";
import { T } from "@/components/localization-provider";
import { getInternalApiUrl } from "@/lib/internal-api-url";

type PhotoCredit = Readonly<{
  key: string;
  caption: string;
  artist: string;
  source: string;
  license: string;
  licenseUrl: string;
}>;

export default async function PhotoCreditsPage() {
  let credits: PhotoCredit[] | undefined;
  try {
    const response = await fetch(`${getInternalApiUrl()}/api/public/catalog/photo-credits`, {
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (response.ok) credits = (await response.json() as { data: PhotoCredit[] }).data;
  } catch {
    // The page still renders if the credits service is unavailable.
  }

  return (
    <>
      <PublicHeader />
      <main className="mx-auto max-w-5xl px-6 py-12">
        <h1 className="text-3xl font-semibold"><T source="Tour photo credits" /></h1>
        {credits?.length ? (
          <>
            <p className="mt-3 text-sm text-muted-foreground">
              <T source="Resized, converted to WebP, and cropped for display. Adapted images retain their original licenses." />
            </p>
            <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {credits.map(photo => (
                <li key={photo.key} className="space-y-2 rounded-xl border bg-card p-4 text-sm">
                  <p className="font-medium"><T source={photo.caption} /></p>
                  <p>{photo.artist}</p>
                  <p>
                    <a href={photo.source} target="_blank" rel="noreferrer" className="underline"><T source="Original photo" /></a>
                    {" · "}
                    <a href={photo.licenseUrl} target="_blank" rel="noreferrer" className="underline">{photo.license}</a>
                  </p>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">
            {credits ? <T source="No tour photo credits to display." /> : <T source="Tour photo credits are temporarily unavailable." />}
          </p>
        )}
      </main>
      <PublicFooter />
    </>
  );
}

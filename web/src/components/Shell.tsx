import type { ReactNode } from "react";
import { Nav } from "./Nav";
import { Footer } from "./Footer";
import { SimulatedVenueBanner, PreviewDataBanner } from "./Banners";

export function Shell({
  children,
  banners = true,
}: {
  children: ReactNode;
  banners?: boolean;
}) {
  return (
    <>
      {banners && (
        <>
          <SimulatedVenueBanner />
          <PreviewDataBanner />
        </>
      )}
      <Nav />
      <main className="flex-1">{children}</main>
      <Footer />
    </>
  );
}

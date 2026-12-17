import { useCallback, useEffect, useRef, useState } from "react";
import useEmblaCarousel from "embla-carousel-react";
import type { EmblaCarouselType, EmblaEventType } from "embla-carousel";
import { Link } from "react-router-dom";
import AppreciateButton from "@/components/AppreciateButton";
import { getProfileImageVariantUrl } from "@/lib/profileImageVariants";
import { DisplayPortraitKind, INTERIM_CAPTION, INTERIM_ILLUSTRATION_LABEL } from "@/lib/displayPortrait";

export interface CoverflowProfile {
  id: string;
  slug: string;
  name: string;
  role: string;
  department: string | null;
  portrait_url: string | null;
  portrait_kind?: DisplayPortraitKind | null;
  school_name?: string | null;
  href?: string;
}

const TWEEN_FACTOR_BASE = 0.6;

const numberWithinRange = (number: number, min: number, max: number) =>
  Math.min(Math.max(number, min), max);

export const CoverflowCarousel = ({ profiles }: { profiles: CoverflowProfile[] }) => {
  const [emblaRef, emblaApi] = useEmblaCarousel({
    loop: profiles.length > 2,
    align: "center",
    containScroll: false,
    skipSnaps: false,
    dragFree: false,
  });
  const tweenFactor = useRef(0);
  const tweenNodes = useRef<HTMLElement[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);

  const setTweenNodes = useCallback((api: EmblaCarouselType) => {
    tweenNodes.current = api.slideNodes().map(
      (slideNode) => slideNode.querySelector(".coverflow-card") as HTMLElement
    );
  }, []);

  const setTweenFactor = useCallback((api: EmblaCarouselType) => {
    tweenFactor.current = TWEEN_FACTOR_BASE * api.scrollSnapList().length;
  }, []);

  const tweenScale = useCallback((api: EmblaCarouselType, eventName?: EmblaEventType) => {
    const engine = api.internalEngine();
    const scrollProgress = api.scrollProgress();
    const slidesInView = api.slidesInView();
    const isScrollEvent = eventName === "scroll";

    api.scrollSnapList().forEach((scrollSnap, snapIndex) => {
      let diffToTarget = scrollSnap - scrollProgress;
      const slidesInSnap = engine.slideRegistry[snapIndex];

      slidesInSnap.forEach((slideIndex) => {
        if (isScrollEvent && !slidesInView.includes(slideIndex)) return;

        if (engine.options.loop) {
          engine.slideLooper.loopPoints.forEach((loopItem) => {
            const target = loopItem.target();
            if (slideIndex === loopItem.index && target !== 0) {
              const sign = Math.sign(target);
              if (sign === -1) diffToTarget = scrollSnap - (1 + scrollProgress);
              if (sign === 1) diffToTarget = scrollSnap + (1 - scrollProgress);
            }
          });
        }

        const tweenValue = 1 - Math.abs(diffToTarget * tweenFactor.current);
        const scale = numberWithinRange(tweenValue, 0.55, 1).toString();
        const opacity = numberWithinRange(tweenValue + 0.1, 0.45, 1).toString();
        const node = tweenNodes.current[slideIndex];
        if (node) {
          node.style.transform = `scale(${scale})`;
          node.style.opacity = opacity;
        }
      });
    });
  }, []);

  useEffect(() => {
    if (!emblaApi) return;
    setTweenNodes(emblaApi);
    setTweenFactor(emblaApi);
    tweenScale(emblaApi);

    const onSelect = () => setSelectedIndex(emblaApi.selectedScrollSnap());
    onSelect();

    emblaApi
      .on("reInit", (api) => {
        setTweenNodes(api);
        setTweenFactor(api);
        tweenScale(api);
      })
      .on("scroll", tweenScale)
      .on("slideFocus", tweenScale)
      .on("select", onSelect);
  }, [emblaApi, setTweenNodes, setTweenFactor, tweenScale]);

  if (profiles.length === 0) return null;

  return (
    <div className="relative">
      <div className="overflow-hidden" ref={emblaRef}>
        <div className="flex touch-pan-y -ml-4">
          {profiles.map((p, index) => (
            <div
              key={p.id}
              className="flex-[0_0_60%] sm:flex-[0_0_42%] md:flex-[0_0_32%] lg:flex-[0_0_26%] pl-4 min-w-0"
            >
              {/* Portrait, name, role and school now reserve stable heights. */}
              <div className="coverflow-card relative block transition-[transform,opacity] duration-200 ease-out will-change-transform origin-center">
                <Link to={p.href ?? `/gallery/${p.slug}`} className="block">
                  <div className="relative aspect-[3/4] bg-card rounded-2xl overflow-hidden border border-border shadow-lg">
                    {p.portrait_url ? (
                      <img
                        src={getProfileImageVariantUrl(p.portrait_url, "card")}
                        alt={
                          p.portrait_kind === "interim_illustration"
                            ? `${p.name}, interim digital illustration`
                            : p.portrait_kind === "interim_photo"
                              ? `${p.name}, photograph`
                              : `${p.name}, hand-drawn portrait`
                        }
                        loading={index < 2 ? "eager" : "lazy"}
                        decoding="async"
                        draggable={false}
                        className="w-full h-full object-cover select-none"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-muted to-card">
                        <span className="font-display text-6xl opacity-30">{p.name[0]}</span>
                      </div>
                    )}
                    {/* Kept inside the image so the card's reserved heights stay stable. */}
                    {p.portrait_kind && p.portrait_kind !== "original" && (
                      <div className="absolute inset-x-0 bottom-0 bg-background/85 px-2 py-1.5 text-center text-muted-foreground">
                        {p.portrait_kind === "interim_illustration" && (
                          <p className="text-[9px] uppercase tracking-wider">{INTERIM_ILLUSTRATION_LABEL}</p>
                        )}
                        <p className="text-[10px] italic">{INTERIM_CAPTION}</p>
                      </div>
                    )}
                  </div>
                  <h3 className="font-display text-base text-foreground mt-3 text-center truncate min-h-[24px]">{p.name}</h3>
                  <p className="text-muted-foreground text-xs text-center truncate px-2 min-h-[18px]">
                    {p.role}
                    {p.department && `, ${p.department}`}
                  </p>
                  <p className="text-[10px] text-muted-foreground/70 text-center truncate px-2 mt-0.5 min-h-[16px]">
                    {p.school_name ?? ""}
                  </p>
                </Link>
                {p.id !== "evaan-creator" && (
                  <div className="absolute top-3 right-3 z-10">
                    <AppreciateButton
                      profileId={p.id}
                      personName={p.name}
                      compact
                    />
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex justify-center gap-1.5 mt-5 min-h-[24px]">
        {profiles.map((_, i) => (
          <button
            key={i}
            onClick={() => emblaApi?.scrollTo(i)}
            aria-label={`Go to slide ${i + 1}`}
            className={`h-1.5 rounded-full transition-all ${
              i === selectedIndex ? "w-6 bg-secondary" : "w-1.5 bg-border hover:bg-muted-foreground/40"
            }`}
          />
        ))}
      </div>
    </div>
  );
};

export default CoverflowCarousel;

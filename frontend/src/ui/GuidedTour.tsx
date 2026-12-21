import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

export type TourStep = {
  /** Target selectors in preference order. The first visible match gets the spotlight. */
  target: string | string[];
  title: string;
  body: string;
  /** Optional selector for a click inside the step that advances the tour. */
  advanceOnClick?: string;
};

type SpotlightRect = { top: number; left: number; width: number; height: number };
type CardSize = { width: number; height: number };
type CardPosition = { top: number; left: number };

const SPOT_PAD = 4;
const CARD_GAP = 14;
const VIEW_MARGIN = 12;
const TRACK_INTERVAL_MS = 120;

function findTarget(selectors: string | string[] | undefined): Element | null {
  if (!selectors) return null;
  const list = Array.isArray(selectors) ? selectors : [selectors];
  for (const selector of list) {
    const element = document.querySelector(selector);
    if (!element) continue;
    const box = element.getBoundingClientRect();
    if (box.width > 0 && box.height > 0) return element;
  }
  return null;
}

function rectFor(element: Element): SpotlightRect {
  const box = element.getBoundingClientRect();
  const viewWidth = window.innerWidth;
  const viewHeight = window.innerHeight;
  const left = Math.max(0, Math.min(viewWidth, box.left - SPOT_PAD));
  const top = Math.max(0, Math.min(viewHeight, box.top - SPOT_PAD));
  const right = Math.max(left, Math.min(viewWidth, box.right + SPOT_PAD));
  const bottom = Math.max(top, Math.min(viewHeight, box.bottom + SPOT_PAD));
  return { top, left, width: right - left, height: bottom - top };
}

/** Picks the first side of the target with room for the card; falls back to bottom edge. */
function cardPosition(rect: SpotlightRect | null, card: CardSize): CardPosition | null {
  if (!rect) return null;
  const viewWidth = window.innerWidth;
  const viewHeight = window.innerHeight;
  const clampLeft = (value: number): number =>
    Math.max(VIEW_MARGIN, Math.min(viewWidth - card.width - VIEW_MARGIN, value));
  const clampTop = (value: number): number =>
    Math.max(VIEW_MARGIN, Math.min(viewHeight - card.height - VIEW_MARGIN, value));
  const centeredLeft = (): number => clampLeft(rect.left + rect.width / 2 - card.width / 2);
  const fitsBelow = rect.top + rect.height + CARD_GAP + card.height <= viewHeight - VIEW_MARGIN;
  const fitsAbove = rect.top - CARD_GAP - card.height >= VIEW_MARGIN;
  const fitsRight = rect.left + rect.width + CARD_GAP + card.width <= viewWidth - VIEW_MARGIN;
  const fitsLeft = rect.left - CARD_GAP - card.width >= VIEW_MARGIN;
  if (fitsBelow) return { top: rect.top + rect.height + CARD_GAP, left: centeredLeft() };
  if (fitsAbove) return { top: rect.top - CARD_GAP - card.height, left: centeredLeft() };
  if (fitsRight) return { top: clampTop(rect.top), left: rect.left + rect.width + CARD_GAP };
  if (fitsLeft) return { top: clampTop(rect.top), left: rect.left - CARD_GAP - card.width };
  return {
    top: clampTop(viewHeight - card.height - VIEW_MARGIN),
    left: clampLeft(viewWidth / 2 - card.width / 2),
  };
}

/** Tracks the target box in viewport pixels while the step is open. */
function useTargetRect(target: string | string[] | undefined): SpotlightRect | null {
  const [rect, setRect] = useState<SpotlightRect | null>(null);
  useEffect(() => {
    if (!target) return;
    let lastKey = "";
    const update = (): void => {
      const element = findTarget(target);
      const nextRect = element ? rectFor(element) : null;
      const key = nextRect
        ? `${nextRect.top}:${nextRect.left}:${nextRect.width}:${nextRect.height}`
        : "none";
      if (key === lastKey) return;
      lastKey = key;
      setRect(nextRect);
    };
    findTarget(target)?.scrollIntoView({ block: "center", inline: "nearest", behavior: "auto" });
    update();
    const timer = window.setInterval(update, TRACK_INTERVAL_MS);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [target]);
  return rect;
}

function useCardPlacement(
  cardRef: RefObject<HTMLDivElement | null>,
  rect: SpotlightRect | null,
  stepKey: string,
): CardPosition | null {
  const [position, setPosition] = useState<CardPosition | null>(null);
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const size = { width: card.offsetWidth, height: card.offsetHeight };
    setPosition(cardPosition(rect, size));
  }, [rect, stepKey, cardRef]);
  return position;
}

function TourBackdrop({ rect }: { rect: SpotlightRect | null }) {
  if (!rect) return <div className="tour-blocker tour-blocker-full" />;
  return (
    <>
      <div className="tour-blocker" style={{ top: 0, left: 0, right: 0, height: rect.top }} />
      <div
        className="tour-blocker"
        style={{ top: rect.top + rect.height, left: 0, right: 0, bottom: 0 }}
      />
      <div
        className="tour-blocker"
        style={{ top: rect.top, left: 0, width: rect.left, height: rect.height }}
      />
      <div
        className="tour-blocker"
        style={{ top: rect.top, left: rect.left + rect.width, right: 0, height: rect.height }}
      />
      <div
        className="tour-spotlight"
        style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }}
        aria-hidden="true"
      />
    </>
  );
}

type TourCardProps = {
  cardRef: RefObject<HTMLDivElement | null>;
  step: TourStep;
  index: number;
  total: number;
  position: CardPosition | null;
  onSkip: () => void;
  onBack: () => void;
  onNext: () => void;
};

function TourCard({ cardRef, step, index, total, position, onSkip, onBack, onNext }: TourCardProps) {
  const dots = Array.from({ length: total }, (_, dotIndex) => (
    <span key={dotIndex} className={`tour-dot${dotIndex === index ? " active" : ""}`} />
  ));
  return (
    <div
      ref={cardRef}
      className="tour-card"
      style={position ?? undefined}
      role="dialog"
      aria-labelledby="tour-title"
      aria-describedby="tour-body"
      tabIndex={-1}
    >
      <div className="tour-top">
        <span className="tour-count">Step {index + 1} of {total}</span>
        <div className="tour-dots" aria-hidden="true">{dots}</div>
      </div>
      <h2 className="tour-title" id="tour-title">{step.title}</h2>
      <p className="tour-body" id="tour-body">{step.body}</p>
      <div className="tour-actions">
        <button type="button" className="tour-skip" onClick={onSkip}>Skip tour</button>
        <div className="tour-nav">
          {index > 0 ? (
            <button type="button" className="btn sm" onClick={onBack}>Back</button>
          ) : null}
          <button type="button" className="btn primary sm" onClick={onNext}>
            {index === total - 1 ? "Done" : "Next"}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Coach-mark walkthrough. The page is dimmed, the current target stays clickable
 * and outlined, and a small card explains what the control does. Skip, Esc, Done,
 * Back, Next, and arrow keys are supported. The parent mounts it to open the tour.
 */
export function GuidedTour({ steps, onClose }: { steps: TourStep[]; onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const cardRef = useRef<HTMLDivElement>(null);
  const total = steps.length;
  const step = steps[index] ?? steps[0];
  const rect = useTargetRect(step?.target);
  const position = useCardPlacement(cardRef, rect, String(index));

  const next = useCallback(() => {
    if (index >= total - 1) onClose();
    else setIndex(index + 1);
  }, [index, total, onClose]);
  const back = useCallback(() => setIndex((current) => Math.max(0, current - 1)), []);

  useEffect(() => {
    cardRef.current?.focus({ preventScroll: true });
  }, [index]);

  useEffect(() => {
    const selector = step?.advanceOnClick;
    if (!selector) return;
    const onClick = (event: MouseEvent): void => {
      const element = event.target instanceof Element ? event.target : null;
      if (element?.closest(selector)) next();
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [step, next]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "ArrowRight") {
        next();
      } else if (event.key === "ArrowLeft") {
        back();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [next, back, onClose]);

  if (!step) return null;
  return createPortal(
    <div className="tour-root">
      <TourBackdrop rect={rect} />
      <TourCard
        cardRef={cardRef}
        step={step}
        index={index}
        total={total}
        position={position}
        onSkip={onClose}
        onBack={back}
        onNext={next}
      />
    </div>,
    document.body,
  );
}

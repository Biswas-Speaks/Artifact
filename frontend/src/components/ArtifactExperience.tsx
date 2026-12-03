import { useRef, useState, type ComponentType } from "react";
import { Maximize2, Minimize2 } from "lucide-react";
import type { Artifact } from "@/lib/artifacts";
import { BuildNetwork } from "./gallery/experiences/BuildNetwork";
import { CityPulse } from "./gallery/experiences/CityPulse";
import { ControlRoom } from "./gallery/experiences/ControlRoom";
import { EmailJourney } from "./gallery/experiences/EmailJourney";
import { GravityPlayground } from "./gallery/experiences/GravityPlayground";
import { IpGuide } from "./gallery/experiences/IpGuide";
import { LivingResume } from "./gallery/experiences/LivingResume";
import { PitchDeck } from "./gallery/experiences/PitchDeck";
import { SiteSurvey } from "./gallery/experiences/SiteSurvey";
import { SmartCity } from "./gallery/experiences/SmartCity";
import { SortingRace } from "./gallery/experiences/SortingRace";
import { SoundPainter } from "./gallery/experiences/SoundPainter";

const EXPERIENCES: Record<string, ComponentType> = {
  "city-pulse": CityPulse,
  "site-survey-command": SiteSurvey,
  "build-your-network": BuildNetwork,
  "sorting-race": SortingRace,
  "gravity-playground": GravityPlayground,
  "sound-painter": SoundPainter,
  "journey-of-an-email": EmailJourney,
  "smart-city-day": SmartCity,
  "pitch-in-five-slides": PitchDeck,
  "control-room": ControlRoom,
  "living-resume": LivingResume,
  "ip-address-field-guide": IpGuide,
};

export function ArtifactExperience({ artifact }: { artifact: Artifact }) {
  const Experience = EXPERIENCES[artifact.slug];
  const box = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) { await document.exitFullscreen(); setFull(false); }
      else if (box.current) { await box.current.requestFullscreen(); setFull(true); }
    } catch {
      setFull((f) => !f);
    }
  }

  return (
    <div ref={box} className={`overflow-hidden border border-border bg-card ${full ? "fixed inset-0 z-50 overflow-y-auto" : "rounded-xl"}`}
      onTransitionEnd={() => setFull(!!document.fullscreenElement)}>
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5 sm:px-6">
        <span className="font-mono text-xs">{artifact.title}</span>
        <button type="button" onClick={toggleFullscreen} className="inline-flex size-8 items-center justify-center rounded-full hover:bg-secondary" title="Full screen" aria-label={full ? "Exit full screen" : "Full screen"}>
          {full ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </button>
      </div>
      {Experience ? <Experience /> : <p className="p-8 text-muted-foreground">This artifact isn't available.</p>}
    </div>
  );
}

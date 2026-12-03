export type ArtifactCategory =
  | "Interactive Websites"
  | "Code & Experiments"
  | "Visual Stories"
  | "Presentations"
  | "Documents";

export interface Artifact {
  slug: string;
  title: string;
  category: ArtifactCategory;
  description: string;
  publishedAt: string;
  action: "Play" | "Explore" | "Read";
}

export const CATEGORIES: Array<"All Creations" | ArtifactCategory> = [
  "All Creations",
  "Interactive Websites",
  "Code & Experiments",
  "Visual Stories",
  "Presentations",
  "Documents",
];

// Showcase artifacts: each one opens a working demo at /a/<slug> (components/gallery/experiences).
export const ARTIFACTS: Artifact[] = [
  { slug: "city-pulse", title: "City Pulse", category: "Interactive Websites", action: "Explore", publishedAt: "2026-12-02",
    description: "Explore live weather and air quality across Indian cities." },
  { slug: "sorting-race", title: "Sorting Race", category: "Code & Experiments", action: "Play", publishedAt: "2026-12-01",
    description: "Watch sorting algorithms compete in real time." },
  { slug: "journey-of-an-email", title: "Journey of an Email", category: "Visual Stories", action: "Explore", publishedAt: "2026-11-30",
    description: "Follow one message from your phone to its inbox." },
  { slug: "pitch-in-five-slides", title: "Pitch in Five Slides", category: "Presentations", action: "Play", publishedAt: "2026-11-28",
    description: "A startup story with animated numbers and a quick poll." },
  { slug: "living-resume", title: "The Living Resume", category: "Documents", action: "Read", publishedAt: "2026-11-27",
    description: "Filter skills and open project stories." },
  { slug: "build-your-network", title: "Build Your Network", category: "Interactive Websites", action: "Play", publishedAt: "2026-11-25",
    description: "Drag routers and cameras, then check your connections." },
  { slug: "gravity-playground", title: "Gravity Playground", category: "Code & Experiments", action: "Play", publishedAt: "2026-11-23",
    description: "Add planets and watch their orbits change." },
  { slug: "smart-city-day", title: "A Day in a Smart City", category: "Visual Stories", action: "Explore", publishedAt: "2026-11-21",
    description: "Scroll from sunrise to night and see systems respond." },
  { slug: "control-room", title: "Inside a Control Room", category: "Presentations", action: "Explore", publishedAt: "2026-11-19",
    description: "See how cameras, alerts and teams work together." },
  { slug: "ip-address-field-guide", title: "The IP Address Field Guide", category: "Documents", action: "Read", publishedAt: "2026-11-17",
    description: "Learn subnetting with a built-in calculator." },
  { slug: "site-survey-command", title: "Site Survey Command", category: "Interactive Websites", action: "Explore", publishedAt: "2026-11-15",
    description: "Track sample survey sites by route, status and pole type." },
  { slug: "sound-painter", title: "Sound Painter", category: "Code & Experiments", action: "Play", publishedAt: "2026-11-13",
    description: "Turn your voice into moving shapes." },
];

export function getArtifact(slug: string) {
  return ARTIFACTS.find((a) => a.slug === slug);
}

export function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

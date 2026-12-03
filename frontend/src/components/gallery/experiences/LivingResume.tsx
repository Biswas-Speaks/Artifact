import { useState } from "react";
import { ChevronDown, Mail, MapPin } from "lucide-react";

const SKILLS = ["Code", "Design", "Data", "Writing"] as const;
type Skill = (typeof SKILLS)[number];
const PROJECTS: { title: string; year: string; tags: Skill[]; summary: string; problem: string; did: string; result: string; metric: string }[] = [
  { title: "Canteen pre-order app", year: "2026", tags: ["Code", "Design"], summary: "Order lunch before the bell rings.", problem: "The college canteen had a 25-minute queue at lunch.", did: "Built a small web app: students order and pay ahead, the kitchen sees a live list.", result: "Queue time fell to 6 minutes in the first month.", metric: "−76% wait" },
  { title: "Bus delay dashboard", year: "2026", tags: ["Data", "Code"], summary: "Which college buses run late, and when.", problem: "Nobody knew which routes were usually late.", did: "Logged 3 months of arrival times in a Sheet and charted delays by route and weather.", result: "Two routes were re-timed by 10 minutes.", metric: "3 months of data" },
  { title: "Fest poster system", year: "2025", tags: ["Design"], summary: "One visual style for 14 events.", problem: "Every club made posters in a different style.", did: "Designed a grid, colours and templates any club could fill in Canva.", result: "Used for all 14 events of the annual fest.", metric: "14 events" },
  { title: "Campus newsletter", year: "2025", tags: ["Writing", "Design"], summary: "A weekly two-minute read.", problem: "Notices were lost in group chats.", did: "Wrote and laid out a weekly newsletter with the five things students needed to know.", result: "Grew to 1,900 readers, 62% open rate.", metric: "1,900 readers" },
  { title: "Attendance analysis", year: "2025", tags: ["Data", "Writing"], summary: "Why Monday classes are half empty.", problem: "Attendance dropped sharply on Mondays.", did: "Analysed a year of attendance and surveyed 300 students; wrote a 2-page report.", result: "Monday labs moved to Wednesday.", metric: "300 survey answers" },
  { title: "Portfolio generator", year: "2024", tags: ["Code"], summary: "Turns a JSON file into a resume site.", problem: "Friends wanted portfolios but didn't code.", did: "Wrote a script that builds a site like this one from a simple data file.", result: "Used by 40 classmates.", metric: "40 users" },
];

export function LivingResume() {
  const [on, setOn] = useState<Skill[]>([]);
  const [open, setOpen] = useState<string | null>(PROJECTS[0].title);
  const shown = PROJECTS.filter((p) => !on.length || p.tags.some((t) => on.includes(t)));
  const toggle = (s: Skill) => setOn((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));

  return (
    <div className="bg-[#bff0d4] p-4 text-[#0e3b2a] sm:p-8">
      <div className="mx-auto max-w-3xl rounded-2xl border-2 border-[#0e3b2a] bg-white p-5 sm:p-8">
        <div className="flex flex-wrap items-center gap-5">
          <div className="grid size-20 place-items-center rounded-full bg-[#0e3b2a] font-display text-2xl font-bold text-[#bff0d4]">AS</div>
          <div className="flex-1">
            <h2 className="font-display text-3xl font-bold">Aarav Sen</h2>
            <p className="text-sm">Final-year B.Tech student · builds small tools that fix campus problems</p>
            <p className="mt-1 flex flex-wrap gap-3 text-xs opacity-70"><span className="inline-flex items-center gap-1"><MapPin size={12} />Bhubaneswar</span><span className="inline-flex items-center gap-1"><Mail size={12} />aarav@example.com</span></p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">Filter by skill:</span>
          {SKILLS.map((s) => <button key={s} type="button" aria-pressed={on.includes(s)} onClick={() => toggle(s)} className={`rounded-full border-2 border-[#0e3b2a] px-3.5 py-1 text-sm font-medium transition-colors ${on.includes(s) ? "bg-[#0e3b2a] text-[#bff0d4]" : "hover:bg-[#e6f7ee]"}`}>{s} <span className="opacity-60">{PROJECTS.filter((p) => p.tags.includes(s)).length}</span></button>)}
          {on.length > 0 && <button type="button" onClick={() => setOn([])} className="text-sm underline">Clear</button>}
        </div>

        <ul className="mt-5 grid gap-3">
          {shown.map((p) => {
            const isOpen = open === p.title;
            return (
              <li key={p.title} className="ia-caption rounded-xl border-2 border-[#0e3b2a]/15">
                <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : p.title)} className="flex w-full items-center gap-3 p-4 text-left">
                  <span className="font-mono text-xs opacity-60">{p.year}</span>
                  <span className="flex-1"><span className="block font-display text-lg font-semibold">{p.title}</span><span className="text-sm opacity-75">{p.summary}</span></span>
                  <span className="hidden gap-1 sm:flex">{p.tags.map((t) => <span key={t} className="rounded-full bg-[#e6f7ee] px-2 py-0.5 text-[11px]">{t}</span>)}</span>
                  <ChevronDown size={18} className={`shrink-0 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                </button>
                {isOpen && (
                  <div className="ia-caption grid gap-3 border-t-2 border-[#0e3b2a]/10 p-4 text-sm sm:grid-cols-[1fr_auto]">
                    <div className="grid gap-2">
                      <p><b>The problem.</b> {p.problem}</p><p><b>What I did.</b> {p.did}</p><p><b>The result.</b> {p.result}</p>
                    </div>
                    <div className="self-start rounded-xl bg-[#0e3b2a] px-4 py-3 text-center text-[#bff0d4]"><p className="font-display text-xl font-bold">{p.metric}</p><p className="text-[10px] uppercase tracking-widest">outcome</p></div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <p className="mt-5 text-xs opacity-60">Aarav Sen is a sample person. Make your own: the Library has a step-by-step resume tutorial.</p>
      </div>
    </div>
  );
}

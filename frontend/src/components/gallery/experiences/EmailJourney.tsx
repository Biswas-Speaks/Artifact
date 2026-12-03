import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Pause, Play } from "lucide-react";
import { Btn, reducedMotion } from "./parts";

const PATH = "M50 300 C120 180 190 330 260 220 S360 80 430 150 S560 300 640 210 S760 60 830 110";
const STOPS = [
  { at: 0, label: "Your phone", t: "0 ms", title: "You press Send", text: "Your mail app sends the message over an encrypted (TLS) connection to your provider's outgoing server.", code: "From: asha@mail.in\nTo: ravi@shop.example\nSubject: Order #42" },
  { at: 15, label: "Outgoing server", t: "+120 ms", title: "The SMTP server checks you", text: "It confirms you're signed in, then adds a DKIM signature: a stamp proving the message really came from mail.in.", code: "DKIM-Signature: d=mail.in; s=key1;\n  b=3fA9…" },
  { at: 31, label: "DNS", t: "+180 ms", title: "Where does ravi@shop.example live?", text: "The server asks DNS for the MX record of shop.example and gets the name of the receiving mail server.", code: "shop.example.  MX  10 mx.shop.example." },
  { at: 49, label: "Internet", t: "+400 ms", title: "Across the internet", text: "The message travels server-to-server over SMTP with TLS, hopping through routers in milliseconds.", code: "EHLO smtp.mail.in\nSTARTTLS\nMAIL FROM:<asha@mail.in>" },
  { at: 66, label: "Receiving server", t: "+700 ms", title: "Security checks", text: "SPF, DKIM and DMARC confirm the sender is genuine; a spam filter scores the content.", code: "spf=pass dkim=pass dmarc=pass\nspam-score: 0.4 (low)" },
  { at: 83, label: "Mailbox", t: "+900 ms", title: "Stored in the mailbox", text: "The message is saved in Ravi's inbox on the server, ready to be fetched by any of his devices.", code: "INBOX ← 1 new message" },
  { at: 100, label: "Ravi's phone", t: "≈ 2 s", title: "Ping! It arrives", text: "Ravi's phone is told there's new mail (push / IMAP IDLE), downloads it and shows a notification.", code: "NOTIFY  New mail · Asha · Order #42" },
];

export function EmailJourney() {
  const [i, setI] = useState(0);
  const [play, setPlay] = useState(!reducedMotion());
  useEffect(() => {
    if (!play) return;
    const t = setTimeout(() => setI((x) => (x + 1) % STOPS.length), i === STOPS.length - 1 ? 4200 : 3000);
    return () => clearTimeout(t);
  }, [i, play]);
  const s = STOPS[i];
  const go = (n: number) => { setPlay(false); setI(Math.max(0, Math.min(STOPS.length - 1, n))); };

  return (
    <div className="p-4 sm:p-6">
      <div className="overflow-hidden rounded-xl bg-[#ffd84d] p-2 text-[#1a1a1a]">
        <svg viewBox="0 0 880 380" className="h-auto w-full" role="img" aria-label={`Step ${i + 1}: ${s.title}`}>
          <path d={PATH} stroke="#1a1a1a" strokeOpacity=".25" strokeWidth="3" strokeDasharray="2 10" strokeLinecap="round" fill="none" />
          <path d={PATH} stroke="#1a1a1a" strokeWidth="3" strokeDasharray="2 10" strokeLinecap="round" fill="none" pathLength={100} style={{ strokeDasharray: `${s.at} 100`, transition: "stroke-dasharray .9s ease" }} />
          {STOPS.map((st, k) => (
            <g key={k} style={{ offsetPath: `path("${PATH}")`, offsetDistance: `${st.at}%`, offsetRotate: "0deg" }} className="cursor-pointer" onClick={() => go(k)}>
              <circle r={k <= i ? 16 : 12} fill={k <= i ? "#1a1a1a" : "#ffd84d"} stroke="#1a1a1a" strokeWidth="3" style={{ transition: "r .3s" }} />
              <text y={5} fontSize="12" fontWeight="700" textAnchor="middle" fill={k <= i ? "#ffd84d" : "#1a1a1a"}>{k + 1}</text>
              <text y={k % 2 ? -26 : 36} fontSize="13" fontWeight="600" textAnchor="middle" fill="#1a1a1a">{st.label}</text>
            </g>
          ))}
          <g style={{ offsetPath: `path("${PATH}")`, offsetDistance: `${s.at}%`, offsetRotate: "0deg", transition: "offset-distance .9s cubic-bezier(.5,0,.3,1)" }}>
            <g transform="translate(0 -46)"><rect x={-22} y={-15} width={44} height={30} rx={4} fill="#fff" stroke="#1a1a1a" strokeWidth="2.5" /><path d="M-22 -15l22 16 22-16" fill="none" stroke="#1a1a1a" strokeWidth="2.5" /></g>
          </g>
        </svg>
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-[1fr_1fr]">
        <div key={i} className="ia-caption">
          <p className="font-mono text-[11px] uppercase tracking-widest text-accent">Stop {i + 1} of {STOPS.length} · {s.t}</p>
          <h3 className="mt-2 font-display text-2xl font-semibold">{s.title}</h3>
          <p className="mt-2 text-muted-foreground">{s.text}</p>
        </div>
        <pre key={`c${i}`} className="ia-caption overflow-x-auto rounded-xl bg-[#1a1a1a] p-4 font-mono text-xs leading-relaxed text-[#ffd84d]">{s.code}</pre>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Btn onClick={() => go(i - 1)} disabled={i === 0}><ArrowLeft size={14} />Back</Btn>
        <Btn onClick={() => setPlay((p) => !p)}>{play ? <><Pause size={14} />Pause</> : <><Play size={14} />Play</>}</Btn>
        <Btn on onClick={() => go(i + 1)} disabled={i === STOPS.length - 1}>Next stop<ArrowRight size={14} /></Btn>
        <div className="ml-auto flex gap-1">{STOPS.map((_, k) => <button key={k} type="button" aria-label={`Stop ${k + 1}`} onClick={() => go(k)} className={`h-1.5 w-6 rounded-full ${k <= i ? "bg-foreground" : "bg-border"}`} />)}</div>
      </div>
    </div>
  );
}

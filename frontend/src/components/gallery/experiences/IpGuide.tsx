import { useMemo, useState } from "react";

const toInt = (ip: string) => { const p = ip.trim().split("."); if (p.length !== 4 || p.some((x) => !/^\d{1,3}$/.test(x) || Number(x) > 255)) return null; return p.reduce((a, x) => ((a << 8) | Number(x)) >>> 0, 0); };
const toIp = (n: number) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join(".");
const bits = (n: number) => n.toString(2).padStart(32, "0");
const maskOf = (p: number) => (p === 0 ? 0 : (0xffffffff << (32 - p)) >>> 0);
function kind(n: number) {
  if ((n >>> 24) === 10 || (n >>> 20) === ((172 << 4) | 1) || (n >>> 16) === ((192 << 8) | 168)) return "Private (RFC 1918): used inside homes and offices, not on the internet.";
  if ((n >>> 24) === 127) return "Loopback: always means “this computer”.";
  if ((n >>> 16) === ((169 << 8) | 254)) return "Link-local: a device gave itself this when DHCP failed.";
  if ((n >>> 22) === ((100 << 2) | 1)) return "Carrier-grade NAT (100.64/10): shared by your ISP.";
  return "Public: reachable on the internet.";
}

const QUIZ = [
  { q: "How many usable hosts does a /26 have?", options: ["62", "64", "30"], a: 0, why: "2⁶ = 64 addresses, minus the network and broadcast addresses = 62." },
  { q: "What is the subnet mask of a /20?", options: ["255.255.240.0", "255.255.255.0", "255.255.248.0"], a: 0, why: "20 ones: 8 + 8 + 4, and 11110000 = 240." },
  { q: "Is 172.20.5.9 private?", options: ["Yes", "No"], a: 0, why: "172.16.0.0 – 172.31.255.255 is a private range." },
];

export function IpGuide() {
  const [ip, setIp] = useState("192.168.1.130");
  const [prefix, setPrefix] = useState(26);
  const [split, setSplit] = useState(28);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const n = toInt(ip);
  const calc = useMemo(() => {
    if (n === null) return null;
    const mask = maskOf(prefix), net = (n & mask) >>> 0, bc = (net | (~mask >>> 0)) >>> 0, size = 2 ** (32 - prefix);
    const usable = prefix >= 31 ? (prefix === 32 ? 1 : 2) : size - 2;
    return { mask, net, bc, size, usable, first: prefix >= 31 ? net : net + 1, last: prefix >= 31 ? bc : bc - 1 };
  }, [n, prefix]);
  const subnets = useMemo(() => {
    if (!calc || split <= prefix) return [];
    const count = 2 ** (split - prefix), step = 2 ** (32 - split);
    return Array.from({ length: Math.min(count, 8) }, (_, i) => ({ net: calc.net + i * step, bc: calc.net + (i + 1) * step - 1 }));
  }, [calc, split, prefix]);

  return (
    <div className="bg-[#f6efdf] p-4 text-[#1c1a16] sm:p-8">
      <div className="mx-auto max-w-3xl">
        <p className="font-mono text-[11px] uppercase tracking-[0.3em] text-[#c2410c]">Field guide · chapter 1–4</p>
        <h2 className="mt-2 font-display text-3xl font-bold sm:text-4xl">Subnetting, without the headache.</h2>
        <p className="mt-3 leading-relaxed">An IPv4 address is 32 bits, written as four numbers from 0 to 255. The <b>prefix</b> (the “/26”) says how many of those bits name the <b>network</b>; the rest number the <b>hosts</b> inside it. Change the address or the prefix and watch the bits.</p>

        <div className="mt-6 rounded-2xl border-2 border-[#1c1a16] bg-white p-4 sm:p-6">
          <div className="flex flex-wrap items-end gap-4">
            <label className="flex flex-col text-sm font-semibold">IP address
              <input value={ip} onChange={(e) => setIp(e.target.value)} spellCheck={false} inputMode="decimal" aria-invalid={n === null}
                className={`mt-1 w-48 rounded-lg border-2 px-3 py-2 font-mono text-lg outline-none ${n === null ? "border-[#e5484d]" : "border-[#1c1a16]/20 focus:border-[#c2410c]"}`} />
            </label>
            <label className="flex flex-1 flex-col text-sm font-semibold">Prefix: <span className="font-mono text-2xl text-[#c2410c]">/{prefix}</span>
              <input type="range" min={8} max={32} value={prefix} onChange={(e) => { const p = Number(e.target.value); setPrefix(p); setSplit((s) => Math.max(s, Math.min(32, p + 2))); }} className="accent-[#c2410c]" />
            </label>
          </div>
          {n === null ? <p role="alert" className="mt-4 text-sm text-[#e5484d]">That isn't a valid IPv4 address. Use four numbers from 0 to 255, like 10.0.0.1.</p> : calc && <>
            <div className="mt-5">
              <div className="grid grid-cols-2 gap-x-3 gap-y-2 font-mono text-sm sm:grid-cols-4">
                {[0, 1, 2, 3].map((o) => (
                  <div key={o}>
                    <div className="flex gap-[3px]">{bits(n).slice(o * 8, o * 8 + 8).split("").map((b, k) => { const i = o * 8 + k; return <span key={i} className={`grid h-8 flex-1 place-items-center rounded transition-colors ${i < prefix ? "bg-[#1c1a16] text-[#f6efdf]" : "bg-[#c2410c]/15 text-[#c2410c]"}`}>{b}</span>; })}</div>
                    <p className="mt-0.5 text-center text-[11px] opacity-60">{(n >>> (24 - o * 8)) & 255}</p>
                  </div>
                ))}
              </div>
              <div className="mt-1 flex justify-between text-[11px]"><span>■ network bits: {prefix}</span><span className="text-[#c2410c]">host bits: {32 - prefix} ■</span></div>
            </div>
            <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[["Network", toIp(calc.net)], ["Broadcast", toIp(calc.bc)], ["First host", toIp(calc.first)], ["Last host", toIp(calc.last)], ["Subnet mask", toIp(calc.mask)], ["Wildcard", toIp(~calc.mask >>> 0)], ["Addresses", calc.size.toLocaleString()], ["Usable hosts", calc.usable.toLocaleString()]].map(([k, v]) => <div key={k} className="rounded-xl bg-[#f6efdf] p-3"><dt className="text-[11px] uppercase tracking-wider opacity-60">{k}</dt><dd className="font-mono text-sm font-semibold sm:text-base">{v}</dd></div>)}
            </dl>
            <p className="mt-4 rounded-xl border-l-4 border-[#c2410c] bg-[#c2410c]/5 p-3 text-sm">{kind(n)}</p>
          </>}
        </div>

        {calc && <div className="mt-6 rounded-2xl border-2 border-[#1c1a16]/15 bg-white/60 p-4 sm:p-6">
          <h3 className="font-display text-xl font-bold">Split it into smaller subnets</h3>
          <label className="mt-2 flex items-center gap-3 text-sm">New prefix <span className="font-mono font-bold text-[#c2410c]">/{split}</span>
            <input type="range" min={Math.min(32, prefix + 1)} max={32} value={Math.max(split, prefix + 1)} onChange={(e) => setSplit(Number(e.target.value))} className="flex-1 accent-[#c2410c]" disabled={prefix >= 32} /></label>
          {subnets.length > 0 && <><p className="mt-2 text-sm">{(2 ** (split - prefix)).toLocaleString()} subnets of {(2 ** (32 - split)).toLocaleString()} addresses each{2 ** (split - prefix) > 8 ? " (first 8 shown)" : ""}.</p>
            <ol className="mt-3 grid gap-1 font-mono text-xs sm:grid-cols-2">{subnets.map((s, i) => <li key={i} className="rounded-lg bg-[#f6efdf] px-3 py-1.5">{toIp(s.net)}/{split} → {toIp(s.bc)}</li>)}</ol></>}
        </div>}

        <div className="mt-6">
          <h3 className="font-display text-xl font-bold">Check yourself</h3>
          <div className="mt-3 grid gap-3">{QUIZ.map((q, qi) => (
            <div key={qi} className="rounded-xl border-2 border-[#1c1a16]/15 bg-white p-4">
              <p className="font-medium">{q.q}</p>
              <div className="mt-2 flex flex-wrap gap-2">{q.options.map((o, oi) => { const picked = answers[qi] === oi; const right = oi === q.a; return <button key={o} type="button" onClick={() => setAnswers((a) => ({ ...a, [qi]: oi }))} className={`rounded-lg border-2 px-3 py-1.5 font-mono text-sm ${answers[qi] === undefined ? "border-[#1c1a16]/20 hover:border-[#c2410c]" : right ? "border-[#0f9f6e] bg-[#0f9f6e] text-white" : picked ? "border-[#e5484d] bg-[#e5484d]/10" : "border-[#1c1a16]/10 opacity-60"}`}>{o}</button>; })}</div>
              {answers[qi] !== undefined && <p className="ia-caption mt-2 text-sm">{answers[qi] === q.a ? "Correct. " : "Not quite. "}{q.why}</p>}
            </div>
          ))}</div>
        </div>
      </div>
    </div>
  );
}

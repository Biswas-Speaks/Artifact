import { PaymentRecovery } from '@/components/PaymentRecovery';
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Check, Loader2, Sparkles, X } from "lucide-react";
import { PlanGlyph } from "@/components/svg";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/pricing")({ component: PricingPage });

interface Plan {
  id: string;
  name: string;
  price: number;
  priceDisplay: string;
  period: number;
  artifacts: number;
  published: number;
  diagrams: number;
  images: number;
  imageMB: number;
  artifactKB: number;
  collaborators: number;
  notebooks: number;
  apiTokens: number;
  aiPerDay: number;
  fileMB: number;
  passwordSharing: boolean;
}

interface CurrentSub {
  planId: string;
  active: boolean;
  expiresAt: string | null;
}

const fmtMB = (mb: number) => mb >= 1024 ? `${+(mb / 1024).toFixed(1)} GB` : `${mb} MB`;
const fmtCount = (n: number) => n.toLocaleString("en-IN");
const fmtDesc: Record<string, string> = {
  free: "Try Biswa",
  nano: "Casual users",
  mini_creator: "Students",
  creator: "Individuals",
  creator_plus: "Regular creators",
  professional: "Freelancers",
  studio: "Power users",
  business: "Small teams",
};

async function apiFetch<T>(path: string, opts?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(opts?.headers ?? {}) },
    ...opts,
  });
  return res.json() as Promise<T>;
}

function PricingPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [current, setCurrent] = useState<CurrentSub | null>(null);
  const [processing, setProcessing] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    document.title = "Pricing — Biswa Artifacts";
  }, []);

  useEffect(() => {
    apiFetch<{ plans: Plan[] }>("/api/subscriptions/plans").then(r => setPlans(r.plans ?? [])).catch(() => setError("Failed to load plans. Please retry."));
    if (user) {
      apiFetch<{ planId: string; active: boolean; expiresAt: string | null }>("/api/subscriptions/current")
        .then(r => setCurrent(r))
        .catch(() => {});
    }
  }, [user]);

  const handleSubscribe = async (planId: string) => {
    if (planId === "free") return;
    if (!user) { void navigate({ to: "/login" }); return; }
    if (current?.active && current.planId !== planId &&
        !window.confirm("Your current plan ends as soon as the new one is activated, and unused days are not carried over. Continue?")) return;
    setProcessing(planId); setError("");
    try {
      const res = await apiFetch<{ orderId: string; keyId: string; amount: number; planName: string; error?: string }>(
        "/api/subscriptions/create-order",
        { method: "POST", body: JSON.stringify({ planId }) }
      );
      if (res.error) { setError(res.error); setProcessing(null); return; }

      // Load Razorpay checkout
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.onload = () => {
        const rzp = new (window as any).Razorpay({
          key: res.keyId,
          amount: res.amount,
          currency: "INR",
          name: "Biswa Artifacts",
          description: res.planName + " subscription",
          order_id: res.orderId,
          handler: async (response: any) => {
            try {
              const vr = await apiFetch<{ ok: boolean; error?: string }>(
                "/api/subscriptions/verify-payment",
                {
                  method: "POST",
                  body: JSON.stringify({
                    razorpay_order_id: response.razorpay_order_id,
                    razorpay_payment_id: response.razorpay_payment_id,
                    razorpay_signature: response.razorpay_signature,
                    planId,
                  }),
                }
              );
              if (vr.error) { setError(vr.error); setProcessing(null); return; }
              setProcessing(null);
              alert("Subscription activated! Thank you.");
              void navigate({ to: "/settings" });
            } catch {
              setError("Payment verification failed. Please contact support.");
              setProcessing(null);
            }
          },
          modal: { ondismiss: () => setProcessing(null) },
          prefill: {
            name: user?.full_name || "",
            email: user?.email || "",
          },
          theme: { color: "#6755f6" },
        });
        rzp.on("payment.failed", () => { setError("Payment failed. Please try again."); setProcessing(null); });
        rzp.open();
      };
      script.onerror = () => { setError("Failed to load payment gateway. Please try again."); setProcessing(null); };
      document.body.appendChild(script);
    } catch {
      setError("Failed to start payment. Please try again.");
      setProcessing(null);
    }
  };

  return (
    <div className="min-h-screen pt-28 pb-24">
      <div className="mx-auto max-w-6xl px-6">
        {/* Header */}
        <div className="text-center">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-border bg-secondary/50 px-4 py-1.5 text-xs font-mono text-muted-foreground">
            <Sparkles size={12} /> PRICING
          </div>
          <h1 className="font-display text-4xl font-bold sm:text-5xl">
            Choose your plan
          </h1>
          <p className="mt-3 text-muted-foreground max-w-xl mx-auto">
            Simple, transparent pricing. Upgrade anytime to unlock more artifacts, diagrams, and storage.
          </p>
        </div>

        {error && (
          <div className="mx-auto mt-6 max-w-md rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive text-center">
            {error}
          </div>
        )}

        {/* Current plan badge */}
        {current?.active && (
          <div className="mt-6 text-center">
            <span className="inline-flex items-center gap-2 rounded-full bg-accent/10 px-4 py-1.5 text-sm text-accent">
              <Check size={14} /> Active: {current.planId.replace(/_/g, " ")}
              {current.expiresAt && ` · expires ${new Date(current.expiresAt).toLocaleDateString("en-IN")}`}
            </span>
          </div>
        )}

        {user && <PaymentRecovery onRecovered={() => { void apiFetch<CurrentSub>('/api/subscriptions/current').then(setCurrent); }} />}
        {/* Plans grid */}
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {plans.map((plan, tier) => {
            const isCurrent = current?.planId === plan.id && current?.active;
            const isFree = plan.id === "free";
            const popular = plan.id === "creator" || plan.id === "creator_plus";
            return (
              <div
                key={plan.id}
                className={`relative flex flex-col rounded-2xl border p-6 transition-all ${
                  popular
                    ? "border-accent bg-accent/5 shadow-lg ring-1 ring-accent/20"
                    : "border-border bg-card hover:border-accent/30"
                }`}
              >
                {popular && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-accent px-3 py-0.5 text-xs font-medium text-white">
                    Popular
                  </div>
                )}
                <div className="mb-1 flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-xl font-semibold">{plan.name}</h3>
                    <p className="text-xs text-muted-foreground">{fmtDesc[plan.id] || ""}</p>
                  </div>
                  <PlanGlyph tier={tier} />
                </div>
                <div className="mt-3 mb-4">
                  <span className="font-display text-3xl font-bold">{plan.priceDisplay}</span>
                  <span className="text-sm text-muted-foreground">{isFree ? " forever" : " / 30 days"}</span>
                </div>
                <ul className="flex-1 space-y-2 text-sm text-muted-foreground">
                  {[
                    `${fmtCount(plan.artifacts)} artifact${plan.artifacts === 1 ? "" : "s"}`,
                    `${fmtCount(plan.published)} live site${plan.published === 1 ? "" : "s"}`,
                    `${fmtCount(plan.diagrams)} diagram${plan.diagrams === 1 ? "" : "s"}`,
                    `${fmtCount(plan.images)} images · ${fmtMB(plan.imageMB)}`,
                    `${fmtMB(plan.fileMB)} file storage`,
                    `${plan.artifactKB >= 1024 ? `${+(plan.artifactKB / 1024).toFixed(1)} MB` : `${plan.artifactKB} KB`} per artifact`,
                    `${fmtCount(plan.collaborators)} collaborators per artifact`,
                    `${fmtCount(plan.aiPerDay)} AI generations / day`,
                    `${fmtCount(plan.notebooks)} notebooks · ${plan.apiTokens} API tokens`,
                  ].map(text => (
                    <li key={text} className="flex items-center gap-2"><Check size={14} className="shrink-0 text-accent" /> {text}</li>
                  ))}
                  <li className={`flex items-center gap-2 ${plan.passwordSharing ? "" : "opacity-60"}`}>
                    {plan.passwordSharing ? <Check size={14} className="shrink-0 text-accent" /> : <X size={14} className="shrink-0" />}
                    Password-protected sharing
                  </li>
                  <li className={`flex items-center gap-2 ${isFree ? "opacity-60" : ""}`}>
                    {isFree ? <X size={14} className="shrink-0" /> : <Check size={14} className="shrink-0 text-accent" />}
                    No diagram watermark
                  </li>
                </ul>
                <Button
                  className="mt-5 w-full"
                  variant={popular ? "default" : "outline"}
                  disabled={isCurrent || processing !== null || isFree}
                  onClick={() => void handleSubscribe(plan.id)}
                >
                  {processing === plan.id ? <Loader2 size={14} className="animate-spin" /> : null}
                  {isCurrent ? "Current plan" : isFree ? "Free forever" : "Subscribe"}
                </Button>
              </div>
            );
          })}
        </div>

        <PlanComparison plans={plans} currentId={current?.active ? current.planId : 'free'} />

        {/* Feature comparison note */}
        <p className="mt-10 text-center text-xs text-muted-foreground">
          Paid plans are one-time purchases for 30 days and do not renew automatically.
          Buying a new plan replaces your current plan immediately. Your content is kept when a plan ends;
          you just can’t create or publish beyond the free limits.
        </p>
      </div>
    </div>
  );
}

// ── Side-by-side comparison of every plan rule ─────────────────────────────
const kb = (n: number) => (n >= 1024 ? `${+(n / 1024).toFixed(1)} MB` : `${n} KB`);
const ROWS: { group: string; label: string; value: (p: Plan) => string | boolean }[] = [
  { group: 'Artifacts', label: 'Artifacts', value: p => fmtCount(p.artifacts) },
  { group: 'Artifacts', label: 'Live sites', value: p => fmtCount(p.published) },
  { group: 'Artifacts', label: 'Max size per artifact', value: p => kb(p.artifactKB) },
  { group: 'Artifacts', label: 'Collaborators per artifact', value: p => fmtCount(p.collaborators) },
  { group: 'Artifacts', label: 'Password-protected sharing', value: p => p.passwordSharing },
  { group: 'Diagrams', label: 'Diagrams', value: p => fmtCount(p.diagrams) },
  { group: 'Diagrams', label: 'PDF, PNG, SVG export', value: () => true },
  { group: 'Diagrams', label: 'Share links & embeds', value: () => true },
  { group: 'Diagrams', label: 'No watermark', value: p => p.id !== 'free' },
  { group: 'Notes & storage', label: 'Notebooks', value: p => fmtCount(p.notebooks) },
  { group: 'Notes & storage', label: 'Images', value: p => `${fmtCount(p.images)} · ${fmtMB(p.imageMB)}` },
  { group: 'Notes & storage', label: 'File storage', value: p => fmtMB(p.fileMB) },
  { group: 'AI & API', label: 'Connect Claude & ChatGPT', value: () => true },
  { group: 'AI & API', label: 'AI generations per day', value: p => fmtCount(p.aiPerDay) },
  { group: 'AI & API', label: 'Personal API tokens', value: p => fmtCount(p.apiTokens) },
];

function PlanComparison({ plans, currentId }: { plans: Plan[]; currentId: string }) {
  if (!plans.length) return null;
  let lastGroup = '';
  return (
    <section className="mt-16" aria-labelledby="compare-title">
      <h2 id="compare-title" className="text-center font-display text-3xl font-semibold">Compare every plan</h2>
      <p className="mt-2 text-center text-sm text-muted-foreground">Every limit and feature, side by side.</p>
      <div className="mt-8 overflow-x-auto rounded-2xl border border-border">
        <table className="w-full min-w-[860px] border-collapse text-sm">
          <thead>
            <tr className="bg-secondary/50">
              <th scope="col" className="sticky left-0 z-10 bg-secondary/95 p-3 text-left font-medium backdrop-blur">Plan</th>
              {plans.map(p => (
                <th key={p.id} scope="col" className={`p-3 text-center font-semibold ${p.id === currentId ? 'text-accent' : ''}`}>
                  {p.name}<span className="block text-xs font-normal text-muted-foreground">{p.priceDisplay}{p.id === 'free' ? '' : ' / 30d'}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map(row => {
              const header = row.group !== lastGroup;
              lastGroup = row.group;
              return [
                header && (
                  <tr key={`g-${row.group}`} className="border-t border-border">
                    <th colSpan={plans.length + 1} scope="colgroup" className="sticky left-0 bg-background px-3 pb-1 pt-4 text-left font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{row.group}</th>
                  </tr>
                ),
                <tr key={row.label} className="border-t border-border/60">
                  <th scope="row" className="sticky left-0 z-10 bg-background p-3 text-left font-normal text-muted-foreground">{row.label}</th>
                  {plans.map(p => {
                    const v = row.value(p);
                    return (
                      <td key={p.id} className={`p-3 text-center ${p.id === currentId ? 'bg-accent/5' : ''}`}>
                        {v === true ? <Check size={16} className="mx-auto text-accent" aria-label="Included" />
                          : v === false ? <X size={16} className="mx-auto text-muted-foreground/50" aria-label="Not included" /> : v}
                      </td>
                    );
                  })}
                </tr>,
              ];
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

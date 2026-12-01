import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
import { RotateCcw } from "lucide-react";

export const Route = createFileRoute("/refund")({ component: RefundPage });

function RefundPage() {
  useEffect(() => { document.title = "Refund Policy — Biswa Artifacts"; }, []);
  return (
    <div className="min-h-screen pt-28 pb-24">
      <div className="mx-auto max-w-3xl px-6">
        <div className="mb-8 flex items-center gap-2">
          <RotateCcw size={24} className="text-accent" />
          <h1 className="font-display text-3xl font-bold sm:text-4xl">Refund & Cancellation Policy</h1>
        </div>
        <p className="mb-8 text-sm text-muted-foreground">Last updated: October 2026</p>
        <div className="prose prose-sm dark:prose-invert max-w-none space-y-6 text-muted-foreground">
          <section>
            <h2 className="font-display text-xl font-semibold text-foreground">1. Subscription Cancellation</h2>
            <p className="mt-2">You can cancel your subscription at any time from your account settings. Cancellation takes effect at the end of your current billing period. You retain access to all paid features until the period ends.</p>
          </section>
          <section>
            <h2 className="font-display text-xl font-semibold text-foreground">2. Refund Eligibility</h2>
            <ul className="mt-2 list-disc pl-5 space-y-1">
              <li>Full refund within 7 days of the first subscription payment, no questions asked.</li>
              <li>Pro-rated refund for annual plans cancelled within 15 days of payment.</li>
              <li>No refunds for partial billing periods after the 7-day window.</li>
              <li>No refunds for accounts terminated due to violation of terms of service.</li>
            </ul>
          </section>
          <section>
            <h2 className="font-display text-xl font-semibold text-foreground">3. How to Request a Refund</h2>
            <p className="mt-2">Email hello@biswa.io with your account email and transaction ID. Refunds are processed within 5–7 business days back to the original payment method via Razorpay.</p>
          </section>
          <section>
            <h2 className="font-display text-xl font-semibold text-foreground">4. Plan Changes</h2>
            <p className="mt-2">Upgrading: you pay the difference immediately, prorated to your billing cycle. Downgrading: takes effect at the end of your current period. No partial refunds for downgrades mid-cycle.</p>
          </section>
          <section>
            <h2 className="font-display text-xl font-semibold text-foreground">5. Free Tier</h2>
            <p className="mt-2">The Free plan (₹0/month) has no refund implications. Quotas reset when you upgrade. Watermarked diagrams remain accessible after downgrade to free tier.</p>
          </section>
          <section>
            <h2 className="font-display text-xl font-semibold text-foreground">6. Contact</h2>
            <p className="mt-2">For refund requests or billing questions, contact: hello@biswa.io</p>
          </section>
        </div>
      </div>
    </div>
  );
}

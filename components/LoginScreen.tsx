"use client";

import React, { useState } from "react";
import { Eye, EyeOff, Mail, ShieldCheck } from "lucide-react";

interface LoginScreenProps {
  onLoggedIn: () => void;
}

const DEMO_ACCOUNTS = [
  {
    label: "Admin",
    email: "admin@careergyan.in",
    pass: "Admin@2026",
    desc: "Full access, webhooks & team logins",
  },
  {
    label: "Manager",
    email: "manager@careergyan.in",
    pass: "Manager@2026",
    desc: "Leads, delete, exports & campaigns",
  },
  {
    label: "Care Team",
    email: "care1@careergyan.in",
    pass: "Care@2026",
    desc: "Calls, notes & 24h/template reply",
  },
];

export default function LoginScreen({ onLoggedIn }: LoginScreenProps) {
  const [email, setEmail] = useState("admin@careergyan.in");
  const [password, setPassword] = useState("Admin@2026");
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submitLogin(loginEmail: string, loginPass: string) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: loginEmail, password: loginPass }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Login failed");
        return;
      }
      onLoggedIn();
    } catch {
      setError("Network error while signing in.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="neu-canvas flex min-h-screen items-center justify-center px-4 py-12 text-slate-800">
      <div className="relative w-full max-w-[390px]">
        {/* Soft raised card matching the Login reference */}
        <div className="neu-card relative rounded-[32px] px-8 pb-12 pt-9">
          <div className="mb-7 flex flex-col items-center text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/careergyan-logo.png"
              alt="CareerGyan"
              className="mb-3 h-10 w-auto object-contain"
            />
            <h1 className="text-2xl font-light tracking-tight text-slate-800">
              Login
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              CareerGyan Leads &amp; WhatsApp Studio
            </p>
          </div>

          {error && (
            <div className="mb-4 rounded-2xl bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-600 shadow-inner">
              {error}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitLogin(email, password);
            }}
            className="space-y-6"
          >
            <div className="relative border-b border-slate-300/80 pb-2 focus-within:border-blue-600">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="username@mail.com"
                className="w-full bg-transparent pr-8 text-sm text-slate-700 outline-none placeholder:text-slate-400"
              />
              <Mail className="absolute right-1 top-0.5 h-4 w-4 text-slate-400" />
            </div>

            <div className="relative border-b border-slate-300/80 pb-2 focus-within:border-blue-600">
              <input
                type={showPass ? "text" : "password"}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-transparent pr-8 text-sm text-slate-700 outline-none placeholder:text-slate-400"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="absolute right-1 top-0.5 text-slate-400 hover:text-slate-600"
                title={showPass ? "Hide password" : "Show password"}
              >
                {showPass ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>

            {/* Floating blue gradient pill button overlapping the card bottom */}
            <div className="absolute -bottom-6 left-1/2 -translate-x-1/2">
              <button
                type="submit"
                disabled={loading}
                className="neu-btn-blue min-w-[200px] rounded-full px-10 py-3 text-sm font-semibold tracking-wide text-white transition active:scale-[0.98] disabled:opacity-60"
              >
                {loading ? "Signing in..." : "Sign In"}
              </button>
            </div>
          </form>
        </div>

        {/* Quick Role Switcher pills below card */}
        <div className="mt-12 space-y-2">
          <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5 text-blue-600" />
            Quick Role Access
          </div>
          <div className="grid gap-2.5">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.email}
                type="button"
                disabled={loading}
                onClick={() => {
                  setEmail(acc.email);
                  setPassword(acc.pass);
                  submitLogin(acc.email, acc.pass);
                }}
                className="neu-pill flex items-center justify-between rounded-2xl px-4 py-2.5 text-left transition active:scale-[0.99]"
              >
                <div>
                  <div className="text-xs font-semibold text-slate-800">
                    {acc.label}
                  </div>
                  <div className="text-[11px] text-slate-400">{acc.desc}</div>
                </div>
                <span className="rounded-full bg-blue-50 px-2.5 py-0.5 font-mono text-[10px] font-medium text-blue-700">
                  {acc.email}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

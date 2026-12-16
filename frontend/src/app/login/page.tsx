'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Leaf, ShieldCheck, Sparkles, Zap } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ApiError } from '@/lib/api';

const DEMO_ROLES = [
  {
    label: 'Facility Manager',
    email: 'facility@riverside.local',
    desc: 'Riverside Office • Live zones, alerts & HVAC review',
  },
  {
    label: 'Energy Analyst',
    email: 'energy@riverside.local',
    desc: 'Usage comparisons, forecasts & CSV/PDF reports',
  },
  {
    label: 'Building Admin',
    email: 'admin@riverside.local',
    desc: 'Floors, user approvals & simulation lighting rules',
  },
  {
    label: 'System Admin',
    email: 'sysadmin@smartenergy.local',
    desc: 'All 3 buildings, device keys & system health',
  },
];

export default function LoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(`${err.message}${err.requestId ? ` (Ref: ${err.requestId})` : ''}`);
      } else {
        setError('Unable to reach backend server. Make sure the Express API is running on port 4000.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  function fillDemoAccount(demoEmail: string) {
    setEmail(demoEmail);
    setPassword('DemoPass123!');
    setError(null);
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#f8f6f0]">
      {/* Warm Botanical Pine Hero */}
      <div className="lg:w-5/12 bg-gradient-to-br from-[#122b22] via-[#18382c] to-[#0d2019] text-white p-8 sm:p-12 flex flex-col justify-between">
        <div>
          <div className="inline-flex items-center gap-2.5 px-3 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-200 text-xs font-semibold">
            <Leaf className="w-3.5 h-3.5" />
            <span>Software-Only Project • No Hardware Needed</span>
          </div>

          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight mt-6">
            SmartEnergy Studio
          </h1>
          <p className="text-emerald-100/80 mt-3 text-sm sm:text-base leading-relaxed">
            A practical building energy &amp; comfort monitor. Track simulated meter loads, spot after-hours waste, test lighting automation rules safely, and explore 24-hour forecasts.
          </p>
        </div>

        <div className="my-8 space-y-3">
          <div className="p-4 rounded-2xl bg-white/5 border border-white/10 flex items-start gap-3">
            <Zap className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold">100 Simulated Meters &amp; Sensors</p>
              <p className="text-xs text-emerald-100/70 mt-0.5">
                3 demo buildings with realistic workday, weekend, and fault profiles.
              </p>
            </div>
          </div>
          <div className="p-4 rounded-2xl bg-white/5 border border-white/10 flex items-start gap-3">
            <Sparkles className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold">Explainable ML &amp; Safe Rules</p>
              <p className="text-xs text-emerald-100/70 mt-0.5">
                Scikit-learn forecasting + simulation-only rules (physical switching locked).
              </p>
            </div>
          </div>
          <div className="p-4 rounded-2xl bg-white/5 border border-white/10 flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-teal-300 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold">Scoped Role Access</p>
              <p className="text-xs text-emerald-100/70 mt-0.5">
                Separate views for Facility Managers, Energy Analysts, and Admins.
              </p>
            </div>
          </div>
        </div>

        <p className="text-xs text-emerald-200/50">
          Local-first architecture • Optional MQTT &amp; Cloud ready
        </p>
      </div>

      {/* Friendly Sign-in + Quick Demo Picker */}
      <div className="lg:w-7/12 flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-lg space-y-6">
          <div className="bg-[#fffefb] rounded-2xl border border-[#e6e1d6] shadow-sm p-7 sm:p-8">
            <h2 className="text-2xl font-bold text-stone-900">Welcome back</h2>
            <p className="text-sm text-stone-500 mt-1">
              Sign in with your account or pick a demo role below to explore.
            </p>

            {error && (
              <div
                role="alert"
                className="mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800"
              >
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div>
                <label htmlFor="email" className="block text-xs font-semibold text-stone-700 mb-1">
                  Email address
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="facility@riverside.local"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#dcd6c8] rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label htmlFor="password" className="block text-xs font-semibold text-stone-700 mb-1">
                  Password
                </label>
                <input
                  id="password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#dcd6c8] rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 bg-[#122b22] hover:bg-[#1b3d30] disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors"
              >
                {submitting ? 'Signing in...' : 'Sign in to workspace'}
              </button>
            </form>

            <div className="mt-4 flex items-center justify-between text-xs text-emerald-800 font-medium">
              <Link href="/forgot-password" className="hover:underline">
                Forgot password?
              </Link>
              <Link href="/register" className="hover:underline">
                Request new account
              </Link>
            </div>
          </div>

          {/* 1-Click Demo Role Helper */}
          <div className="bg-[#fffefb] rounded-2xl border border-[#e6e1d6] p-5 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold uppercase tracking-wider text-stone-500">
                Quick-Fill Demo Roles
              </span>
              <span className="text-[11px] text-stone-400">Click to populate form</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {DEMO_ROLES.map((r) => (
                <button
                  key={r.email}
                  type="button"
                  onClick={() => fillDemoAccount(r.email)}
                  className="text-left p-3 rounded-xl border border-[#e6e1d6] bg-[#f8f6f0]/70 hover:bg-emerald-50 hover:border-emerald-300 transition-colors"
                >
                  <div className="text-xs font-bold text-stone-900">{r.label}</div>
                  <div className="text-[11px] text-stone-500 mt-0.5">{r.desc}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

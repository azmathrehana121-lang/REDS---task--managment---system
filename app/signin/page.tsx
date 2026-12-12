"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import "./signin.css";
import { AuthBrand } from "../auth-brand";

export default function SignIn() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/signin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Sign in failed");
      const next = new URLSearchParams(window.location.search).get("next");
      router.push(next && next.startsWith("/") && !next.startsWith("//") && !next.includes("\\") ? next : "/work");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in failed");
      setLoading(false);
    }
  };

  return (
    <main className="reds-signin">
      <AuthBrand />
      <section className="reds-signin-side" aria-label="Sign in to your workspace">
        <div className="reds-signin-card">
          <h2>Sign in</h2>
          <p className="reds-signin-card-intro">Welcome to the Task Hub. Sign in with your work account to continue.</p>
          {error && <div className="reds-signin-error" role="alert">{error}</div>}
          <form onSubmit={handleSubmit} className="reds-signin-form" aria-busy={loading}>
            <label htmlFor="signin-email">Work email</label>
            <input id="signin-email" type="email" autoComplete="email" placeholder="you@redsxp.com" value={email} onChange={e => setEmail(e.target.value)} required disabled={loading} />
            <label htmlFor="signin-password">Password</label>
            <div className="reds-signin-password">
              <input id="signin-password" type={showPassword ? "text" : "password"} autoComplete="current-password" placeholder="Enter your password" value={password} onChange={e => setPassword(e.target.value)} required disabled={loading} />
              <button type="button" className="reds-password-toggle" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword(v => !v)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>{showPassword && <path d="m3 3 18 18"/>}</svg></button>
            </div>
            <button type="submit" disabled={loading} className="reds-signin-submit">{loading ? "Signing in…" : "Sign in to Task Hub"}</button>
          </form>
          <p className="reds-signin-account">New to REDS? <Link href="/signup">Create an account</Link></p>
          <p className="reds-signin-help">Need access to your team? Ask your workspace administrator for an invitation.</p>
        </div>
      </section>
    </main>
  );
}

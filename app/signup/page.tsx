"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AuthBrand } from "../auth-brand";
import "../signin/signin.css";

export default function SignUp() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Registration failed");
      router.push("/work");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed");
      setLoading(false);
    }
  };

  return (
    <main className="reds-signin">
      <AuthBrand />
      <section className="reds-signin-side"><div className="reds-signin-card reds-signup-card">
<div className="reds-signup-heading">
          <h1>Create your account</h1>
          <p>Join the REDS project workspace.</p>
        </div>

        {error && (
          <div className="reds-signin-error" role="alert">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="reds-signin-form">
          <div className="auth-field">
            <label htmlFor="signup-name">Full name</label>
            <input id="signup-name" type="text" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>

          <div className="auth-field">
            <label htmlFor="signup-email">Email</label>
            <input id="signup-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>

          <div className="auth-field">
            <label htmlFor="signup-password">Password</label>
            <input id="signup-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>

          <button type="submit" disabled={loading} className="reds-signin-submit">
            {loading ? "Creating account…" : "Create account"}
          </button>
        </form>

        <div className="reds-signin-account">
          Already have an account?
          <Link href="/signin">Sign in</Link>
        </div>
      </div></section>
    </main>
  );
}

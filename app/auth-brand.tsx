import type { CSSProperties } from "react";

export function AuthBrand() { return (
      <section className="reds-signin-brand" aria-label="REDS Task Hub">
        <div className="reds-signin-wordmark"><span>REDS</span><sup>™</sup></div>
        <h1>Every REDS team on one task board.</h1>
        <p className="reds-signin-intro">Assign work, track progress and see what&apos;s late, by person and by team.</p>
        <ul className="reds-signin-teams" aria-label="Our teams">
          {teams.map(team => <li key={team.name} style={{ "--team-color": team.color } as CSSProperties}>
            <span className="reds-team-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{team.icon}</svg></span>
            <b>REDS {team.name}</b>
          </li>)}
        </ul>
        <p className="reds-signin-footnote">REDS™ Task Hub, glass edition. redsxp.com</p>
      </section>

); }

const teams = [
  { name: "Software", color: "#38d1ff", icon: <path d="M8.5 7.5 4 12l4.5 4.5M15.5 7.5 20 12l-4.5 4.5M13.6 4.5l-3.2 15" /> },
  { name: "Hardware", color: "#ffb547", icon: <><rect x="7" y="7" width="10" height="10" rx="2.2"/><rect x="10" y="10" width="4" height="4" rx=".8"/><path d="M10 3.5V7M14 3.5V7M10 17v3.5M14 17v3.5M3.5 10H7M3.5 14H7M17 10h3.5M17 14h3.5"/></> },
  { name: "Design", color: "#ff6fb5", icon: <><path d="m12 2.8 5.4 9.4-5.4 9-5.4-9Z"/><circle cx="12" cy="12.4" r="1.7"/><path d="M12 2.8v7.9"/></> },
  { name: "Product", color: "#a98bff", icon: <><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9Z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/></> },
  { name: "Procurement", color: "#5ad86a", icon: <><path d="M3 4h2.6l2.3 10.6h10.5l2.2-7.4H7"/><circle cx="9.6" cy="19.2" r="1.6"/><circle cx="17" cy="19.2" r="1.6"/></> },
  { name: "Media", color: "#ff8657", icon: <><rect x="3" y="6.2" width="12.5" height="11.6" rx="2.6"/><path d="m15.5 10.4 5.5-3.2v9.6l-5.5-3.2"/></> },
];

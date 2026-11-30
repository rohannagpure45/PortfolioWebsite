"use client";

import Link from "next/link";
import GlassCard from "@/components/chrome/GlassCard";

interface ExperienceSection {
  title: string;
  link?: string;
  linkLabel?: string;
  blurb?: string;
  bullets: string[];
}

interface Experience {
  company: string;
  link?: string;
  role: string;
  period: string;
  summary?: string;
  current?: boolean;
  bullets?: string[];
  sections?: ExperienceSection[];
}

const experiences: Experience[] = [
  {
    company: "Sawa Predictions",
    link: "https://sawapredictions.com",
    role: "Engineering Co-op",
    period: "Cambridge, MA · Jun 2026 – Present",
    current: true,
    summary:
      "Sawa builds social prediction markets for you and your friends. I joined through Northeastern's co-op program, started on the Sawa app, and have spent most of my time since building Vouch, the company's hiring product.",
    sections: [
      {
        title: "Vouch",
        link: "https://use-vouch.com",
        linkLabel: "use-vouch.com",
        blurb:
          "Startup jobs worth taking, and vetted hires for founders. I built it from the first commit and wrote over half of its 2,000+ commits.",
        bullets: [
          "Built the client dashboard that replaced a weekly candidate PDF: ranked shortlists with fit scores, tiers, an \"against the role\" checklist, and resumes, transcripts and recordings one click away.",
          "Shipped Hailey, Vouch's voice and chat recruiter (Retell + Claude), who interviews founders to write role briefs and helps candidates search open roles.",
          "Wrote the matching engine that checks every role against each candidate's own wants (role, level, location, remote or in office, company stage) so they only hear about the ones that fit.",
          "Exposed the platform as a hosted MCP server, so our team's AI agents add clients, roles and candidates through scoped API tokens, with every write audited.",
          "Integrated Calendly screening calls with webhooks, Slack shortlist digests on a cron, and transactional email. Stack: Next.js, TypeScript, Postgres + Drizzle, Supabase, Vercel.",
        ],
      },
      {
        title: "Sawa",
        link: "https://sawapredictions.com",
        linkLabel: "sawapredictions.com",
        bullets: [
          "Built an iMessage bot that answers plain-English questions with matching markets from Sawa, Kalshi and Polymarket side by side.",
          "Added durable stale-while-revalidate caches that cut repeat market lookups from about 1s to under 5ms and made the first answer after a restart instant.",
          "Added the bot's API to the Sawa app, hardened Postgres row-level security and rate-limited session creation.",
        ],
      },
    ],
  },
  {
    company: "Link Ventures",
    link: "https://www.linkventures.com",
    role: "Software Engineer",
    period: "Cambridge, MA · Jul 2025 – Dec 2025",
    bullets: [
      "Architected AI-accelerated full-stack project for venture accelerator, collaborating with and learning from both technical and entrepreneurial industry veterans.",
      "Mastered context engineering, Git workflows, and deployment pipelines for multiple concurrent projects.",
      "Built and maintained 5+ microservices on Kubernetes/GCP handling 1000+ daily requests with 99.9% uptime.",
    ],
  },
  {
    company: "Northeastern Electric Racing",
    role: "Software Developer",
    period: "Boston, MA · Jan 2025 – Present",
    bullets: [
      "Developed and maintained FinishLine, a full-stack project management dashboard utilizing TypeScript, React, Express, and Node.js.",
      "Implemented containerization with Docker for scalable, consistent development and production environments.",
      "Managed version control and CI/CD pipelines using Git, reducing merge conflicts by 20%.",
    ],
  },
  {
    company: "Speekr",
    role: "Software Engineer",
    period: "Cypress, TX · Oct 2024 – Feb 2025",
    bullets: [
      "Engineered real-time subtitle generation by integrating the Agentic RAG framework with an STT service.",
      "Model refinement boosted caption accuracy by 7% and reduced transcription delays by 11%.",
      "Assisted in deploying scalable cloud solutions with Docker and AWS, improving reliability.",
      "Collaborated with cross-functional teams using Flask, Node.js, and REST APIs to optimize subtitle workflows.",
    ],
  },
  {
    company: "Light Co.",
    role: "Founder, e-Commerce Business",
    period: "May 2022 – Feb 2023",
    bullets: [
      "Achieved $9,000 in revenue with strong profit margins.",
      "Successfully managed global supply chain relationships.",
      "Optimized online storefront for enhanced user experience.",
    ],
  },
];

const skills: Record<string, string[]> = {
  "Languages & Frameworks": ["TypeScript", "Python", "SQL", "Java", "C++", "React", "Next.js", "Node.js"],
  "AI & Agents": ["Claude API", "MCP Servers", "Voice Agents", "RAG", "Claude Code", "TensorFlow.js"],
  "Data & Infra": ["PostgreSQL", "Drizzle", "Supabase", "Vercel", "Docker", "AWS", "GCP", "Git"],
  "Soft Skills": ["Leadership", "Public Speaking", "Problem Solving", "Team Collaboration", "Agile"],
};

const coursework = [
  "Object-Oriented Design",
  "Foundations of Data Science",
  "Cybersecurity",
  "Algorithms & Data Structures",
  "Financial Accounting",
  "Financial Management",
  "CS Research",
];

const clubs = [
  "AI Club",
  "Quant Club",
  "CTF Cybersecurity Club",
  "Northeastern Electric Racing",
  "Disrupt",
  "Data Science Club",
];

const prose = {
  color: "rgba(176,174,165,.78)",
  fontFamily: "var(--font-lora), Georgia, serif",
  fontSize: ".92rem",
  lineHeight: 1.75,
} as const;

function Bullet({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        display: "flex",
        gap: 8,
        color: "rgba(176,174,165,.74)",
        fontSize: ".84rem",
        lineHeight: 1.65,
        marginBottom: 5,
        fontFamily: "var(--font-lora), Georgia, serif",
      }}
    >
      <span aria-hidden="true" style={{ color: "#d97757", flexShrink: 0, fontFamily: "inherit" }}>
        →
      </span>
      <span>{children}</span>
    </div>
  );
}

function ExternalLink({
  href,
  children,
  className = "link-inline",
  style,
}: {
  href: string;
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className} style={style}>
      {children}
    </a>
  );
}

export default function About() {
  return (
    <div>
      {/* Hero */}
      <section
        style={{
          position: "relative",
          minHeight: "46vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden",
        }}
      >
        <div style={{ position: "absolute", inset: 0, background: "rgba(7,7,6,.44)", zIndex: 1 }} />
        <div
          style={{
            position: "relative",
            zIndex: 2,
            textAlign: "center",
            padding: "0 24px",
            opacity: 0,
            animation: "fadeUp .6s ease both",
            animationDelay: ".1s",
          }}
        >
          <h1
            style={{
              fontSize: "clamp(2.4rem,5.5vw,4rem)",
              fontWeight: 700,
              color: "#faf9f5",
              letterSpacing: "-.02em",
              marginBottom: 10,
            }}
          >
            Rohan Nagpure
          </h1>
          <p
            style={{
              color: "rgba(176,174,165,.78)",
              fontFamily: "var(--font-lora), Georgia, serif",
              fontSize: "1rem",
              marginBottom: 30,
            }}
          >
            Engineer at Sawa Predictions · Building Vouch · CS &amp; Business at Northeastern
          </p>
          <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
            <a className="btn btn-p" href="mailto:nagpure.r@northeastern.edu">
              Email Me
            </a>
            <a
              className="btn btn-o"
              href="https://linkedin.com/in/rohan-nagpure/"
              target="_blank"
              rel="noopener noreferrer"
            >
              LinkedIn
            </a>
            <a
              className="btn btn-o"
              href="https://github.com/rohannagpure45"
              target="_blank"
              rel="noopener noreferrer"
            >
              GitHub
            </a>
          </div>
        </div>
      </section>

      <div
        style={{
          maxWidth: 880,
          margin: "0 auto",
          padding: "0 28px 80px",
          display: "flex",
          flexDirection: "column",
          gap: 22,
        }}
      >
        {/* Now */}
        <GlassCard style={{ padding: "30px 34px" }}>
          <p className="eyebrow" style={{ marginBottom: 12 }}>
            Right Now
          </p>
          <p style={{ ...prose, color: "rgba(250,249,245,.86)", fontSize: "1rem", marginBottom: 12 }}>
            I&apos;m an engineer at{" "}
            <ExternalLink href="https://sawapredictions.com">Sawa Predictions</ExternalLink>, where
            I&apos;m building{" "}
            <ExternalLink href="https://use-vouch.com">Vouch</ExternalLink>: a hiring platform that
            tells engineers only about the roles that actually fit them, and finds and vets hires
            for startup founders.
          </p>
          <p style={prose}>
            Most of what I ship now is agent-shaped: voice and chat recruiters, MCP servers that let
            AI agents run real workflows, and matching that explains its reasons. Before Sawa I
            built at Link Ventures and Speekr. I study Computer Science and Business at
            Northeastern with a fintech focus, and I write about markets and building on the{" "}
            <Link href="/blog" className="link-inline">
              blog
            </Link>
            .
          </p>
        </GlassCard>

        {/* Experience timeline */}
        <div>
          <p className="eyebrow" style={{ marginBottom: 10, marginTop: 10 }}>
            Experience
          </p>
          <div
            style={{
              position: "relative",
              paddingLeft: 28,
              borderLeft: "1.5px solid rgba(176,174,165,.14)",
              marginTop: 14,
            }}
          >
            {experiences.map((exp) => (
              <div key={exp.company} style={{ position: "relative", marginBottom: 20 }}>
                <div
                  aria-hidden="true"
                  style={{
                    position: "absolute",
                    left: -36,
                    top: 7,
                    width: 14,
                    height: 14,
                    background: "#d97757",
                    borderRadius: "50%",
                    border: "3px solid #080807",
                    boxShadow: exp.current
                      ? "0 0 0 3px rgba(217,119,87,.3), 0 0 14px rgba(217,119,87,.55)"
                      : "0 0 0 3px rgba(217,119,87,.15)",
                  }}
                />
                <GlassCard style={{ marginLeft: 14, padding: "22px 26px" }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      flexWrap: "wrap",
                      gap: 8,
                      marginBottom: 8,
                    }}
                  >
                    <div>
                      <h3 style={{ fontWeight: 600, color: "#faf9f5", marginBottom: 2 }}>
                        {exp.link ? (
                          <ExternalLink href={exp.link} className="link-plain">
                            {exp.company}
                          </ExternalLink>
                        ) : (
                          exp.company
                        )}
                      </h3>
                      <p style={{ fontSize: ".85rem", color: "#d97757", fontWeight: 500 }}>
                        {exp.role}
                      </p>
                    </div>
                    <div style={{ display: "flex", gap: 6, alignSelf: "flex-start", flexWrap: "wrap" }}>
                      {exp.current && <span className="ba">Current</span>}
                      <span className="bd">{exp.period}</span>
                    </div>
                  </div>

                  {exp.summary && (
                    <p style={{ ...prose, fontSize: ".86rem", marginBottom: 14 }}>{exp.summary}</p>
                  )}

                  {exp.bullets?.map((b) => <Bullet key={b}>{b}</Bullet>)}

                  {exp.sections?.map((s, j) => (
                    <div
                      key={s.title}
                      style={{
                        marginTop: j === 0 ? 4 : 18,
                        paddingTop: j === 0 ? 0 : 16,
                        borderTop: j === 0 ? "none" : "1px solid rgba(255,255,255,.06)",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "baseline",
                          gap: 10,
                          flexWrap: "wrap",
                          marginBottom: 6,
                        }}
                      >
                        <h4 style={{ fontSize: ".95rem", fontWeight: 600, color: "#faf9f5" }}>
                          {s.title}
                        </h4>
                        {s.link && (
                          <ExternalLink
                            href={s.link}
                            className="link-animated"
                            style={{ fontSize: ".75rem", fontFamily: "var(--font-mono), monospace" }}
                          >
                            {s.linkLabel ?? s.link} ↗
                          </ExternalLink>
                        )}
                      </div>
                      {s.blurb && (
                        <p style={{ ...prose, fontSize: ".84rem", marginBottom: 8, fontStyle: "italic" }}>
                          {s.blurb}
                        </p>
                      )}
                      {s.bullets.map((b) => (
                        <Bullet key={b}>{b}</Bullet>
                      ))}
                    </div>
                  ))}
                </GlassCard>
              </div>
            ))}
          </div>
        </div>

        {/* Education */}
        <GlassCard style={{ padding: "30px 34px" }}>
          <p className="eyebrow" style={{ marginBottom: 10 }}>
            Education
          </p>
          <h3 style={{ fontSize: "1.1rem", fontWeight: 600, color: "#faf9f5", marginBottom: 4 }}>
            Northeastern University
          </h3>
          <p
            style={{
              color: "rgba(176,174,165,.8)",
              fontFamily: "var(--font-lora), Georgia, serif",
            }}
          >
            B.S. Computer Science &amp; Business Administration
          </p>
          <p style={{ color: "rgba(176,174,165,.5)", fontSize: ".82rem", marginBottom: 14 }}>
            Expected December 2026 · Fintech Concentration
          </p>
          <p style={{ ...prose, fontSize: ".9rem", lineHeight: 1.72, color: "rgba(176,174,165,.75)" }}>
            Passionate about applying computer science skills to solve complex financial problems.
            Building at the intersection of technology and markets.
          </p>
        </GlassCard>

        {/* Skills */}
        <GlassCard style={{ padding: "30px 34px" }}>
          <p className="eyebrow" style={{ marginBottom: 10 }}>
            Technical Skills
          </p>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill,minmax(200px,1fr))",
              gap: 20,
              marginTop: 6,
            }}
          >
            {Object.entries(skills).map(([cat, items]) => (
              <div key={cat}>
                <p
                  style={{
                    fontSize: ".68rem",
                    color: "#d97757",
                    fontWeight: 500,
                    marginBottom: 10,
                    letterSpacing: ".06em",
                  }}
                >
                  {cat}
                </p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {items.map((s) => (
                    <span key={s} className="bn">
                      {s}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </GlassCard>

        {/* Coursework */}
        <GlassCard style={{ padding: "28px 34px" }}>
          <p className="eyebrow" style={{ marginBottom: 10 }}>
            Relevant Coursework
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
            {coursework.map((c) => (
              <span key={c} className="bn">
                {c}
              </span>
            ))}
          </div>
        </GlassCard>

        {/* Activities */}
        <GlassCard style={{ padding: "28px 34px" }}>
          <p className="eyebrow" style={{ marginBottom: 10 }}>
            Activities &amp; Clubs
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
            {clubs.map((c) => (
              <span key={c} className="bn">
                {c}
              </span>
            ))}
          </div>
        </GlassCard>
      </div>
    </div>
  );
}

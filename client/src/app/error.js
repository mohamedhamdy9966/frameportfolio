"use client";

import { useEffect } from "react";

/**
 * Client-side error boundary for the App Router.
 *
 * Without this a runtime crash (bad JSON in a section, a failing animation)
 * would blow away the whole page into Next's default white screen. Here the
 * visitor keeps the brand shell and a way out.
 */
export default function Error({ error, reset }) {
  useEffect(() => {
    // Surface the failure for whoever is watching the console/monitoring.
    console.error("[app] unhandled error:", error);
  }, [error]);

  const links = [
    { label: "Our Work", href: "/#projects" },
    { label: "Software", href: "/#software" },
    { label: "Get a Quote", href: "/#contact" },
  ];

  return (
    <main
      style={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        textAlign: "center",
        padding: "120px 24px 80px",
        gap: "18px",
      }}
    >
      <p
        style={{
          fontSize: "1.3rem",
          fontWeight: 700,
          letterSpacing: "0.14em",
          textTransform: "uppercase",
          color: "#FFC107",
        }}
      >
        Something went wrong
      </p>

      <h1
        style={{
          fontSize: "clamp(3rem, 6vw, 5.6rem)",
          fontWeight: 900,
          lineHeight: 1.05,
          margin: 0,
          background:
            "linear-gradient(135deg, #ffffff 40%, #FFC107 75%, #FF8C00 95%)",
          WebkitBackgroundClip: "text",
          WebkitTextFillColor: "transparent",
          backgroundClip: "text",
        }}
      >
        This section failed to load.
      </h1>

      <p
        style={{
          maxWidth: "560px",
          fontSize: "1.7rem",
          lineHeight: 1.7,
          fontWeight: 300,
          color: "rgba(255,255,255,0.6)",
        }}
      >
        Try again — it is usually transient. If it keeps happening, email{" "}
        <a href="mailto:info@taxi.com" style={{ color: "#FFC107" }}>
          info@taxi.com
        </a>{" "}
        and we will pick it up.
      </p>

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "12px",
          justifyContent: "center",
          marginTop: "14px",
        }}
      >
        <button
          type="button"
          onClick={reset}
          style={{
            padding: "12px 28px",
            borderRadius: "999px",
            fontSize: "1.45rem",
            fontWeight: 700,
            color: "#0A0A0A",
            background: "linear-gradient(90deg, #FFC107, #FF8C00)",
            border: "1px solid transparent",
            cursor: "pointer",
          }}
        >
          Try again
        </button>
        {links.map(({ label, href }) => (
          <a
            key={label}
            href={href}
            style={{
              display: "inline-flex",
              alignItems: "center",
              padding: "12px 22px",
              borderRadius: "999px",
              fontSize: "1.45rem",
              fontWeight: 700,
              color: "#FFC107",
              border: "1px solid rgba(255,193,7,0.35)",
            }}
          >
            {label}
          </a>
        ))}
      </div>
    </main>
  );
}

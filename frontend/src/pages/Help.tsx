import { useEffect } from "react";
import { useLocation } from "react-router-dom";

import { GlassCard } from "../components/glass/GlassCard";
import { SECTIONS } from "../lib/help";

export function Help() {
  const { hash } = useLocation();

  // A link such as /help#statuses should scroll to that section.
  useEffect(() => {
    if (!hash) return;
    document.getElementById(hash.slice(1))?.scrollIntoView?.();
  }, [hash]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Help</h1>
          <p className="page-sub">How UptimeGlass works, in plain words</p>
        </div>
      </div>

      <GlassCard role="region" aria-labelledby="contents-heading">
        <h2 id="contents-heading" className="section-title">
          Contents
        </h2>
        <ul className="help-contents">
          {SECTIONS.map((section) => (
            <li key={section.id}>
              <a href={`#${section.id}`}>{section.title}</a>
            </li>
          ))}
        </ul>
      </GlassCard>

      {SECTIONS.map((section) => (
        <GlassCard
          key={section.id}
          id={section.id}
          role="region"
          className="help-section"
          aria-labelledby={`${section.id}-title`}
        >
          <h2 id={`${section.id}-title`} className="section-title">
            {section.title}
          </h2>
          {section.body.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          {section.steps && (
            <ol className="help-steps">
              {section.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          )}
        </GlassCard>
      ))}
    </>
  );
}

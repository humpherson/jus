import { brand, logoUrl, wordmark } from "../brand";
import { moods, type Mood } from "../domain/journal";
import { Link } from "react-router-dom";
export function Brand({ homeLink = false }: { homeLink?: boolean }) {
  const content = (
    <>
      <span className="brandmark" aria-hidden="true">
        <img src={logoUrl} alt="" width="128" height="128" />
      </span>
      <span className="brand-name" style={{ color: brand.wordmarkColor }}>
        {wordmark.name}
        {wordmark.accent && (
          <span
            className="brand-dot"
            style={{ color: brand.wordmarkAccentColor }}
          >
            {wordmark.accent}
          </span>
        )}
      </span>
    </>
  );
  return homeLink ? (
    <Link className="brand" to="/" aria-label={`${brand.name} — My days`}>
      {content}
    </Link>
  ) : (
    <div className="brand">{content}</div>
  );
}
export function Face({ mood, size = "" }: { mood: Mood; size?: string }) {
  return (
    <span className={`face ${mood} ${size}`} aria-hidden="true">
      <i className="eye first" />
      <i className="eye second" />
      <i className="mouth" />
    </span>
  );
}
export function Legend() {
  return (
    <div className="legend">
      {Object.entries(moods).map(([key, value]) => (
        <span key={key}>
          <i className={`legend-dot ${key}`} />
          {value.label}
        </span>
      ))}
      <span>
        <i className="legend-dot empty" />
        Not logged
      </span>
    </div>
  );
}
export function Distribution({
  counts,
  total,
}: {
  counts: Record<Mood, number>;
  total: number;
}) {
  return (
    <div className="distribution">
      <div className="stack-bar" aria-hidden="true">
        {Object.keys(moods).map((m) => (
          <div
            key={m}
            className={m}
            style={{
              width: `${total ? (counts[m as Mood] / total) * 100 : 0}%`,
            }}
          />
        ))}
      </div>
      <div className="stat-lines">
        {Object.entries(moods).map(([m, value]) => (
          <div className="stat-line" key={m}>
            <span className="stat-name">
              <i className={`legend-dot ${m}`} />
              {value.label}
            </span>
            <strong>{counts[m as Mood]}</strong>
            <span className="percent">
              {total
                ? Math.round((counts[m as Mood] / total) * 100) + "%"
                : "—"}
            </span>
          </div>
        ))}
      </div>
      <p className="secondary">
        Percentages of {total} logged {total === 1 ? "day" : "days"}.
      </p>
    </div>
  );
}

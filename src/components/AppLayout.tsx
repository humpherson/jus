import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import {
  CalendarDays,
  ChartNoAxesColumnIncreasing,
  NotebookPen,
  LogOut,
  Settings,
  MessageCircle,
} from "lucide-react";
import { brand } from "../brand";
import { Brand } from "./visuals";

// Navigation has no data dependencies: Settings never mounts journal queries.
export function AppLayout({
  children,
  demo = false,
  overlays,
  pageClassName = "",
  mainId = "journal-main",
}: {
  children: ReactNode;
  demo?: boolean;
  overlays?: ReactNode;
  pageClassName?: string;
  mainId?: string;
}) {
  const menu = (
    [
      ["/", CalendarDays, "My days"],
      ["/trends", ChartNoAxesColumnIncreasing, "Trends"],
      ["/notes", NotebookPen, "Notes"],
      ...(!demo && import.meta.env.VITE_ASK_ENABLED === "true"
        ? [["/ask", MessageCircle, "Ask jus."] as const]
        : []),
    ] as const
  ).map(([path, Icon, label]) => (
    <NavLink
      key={path}
      to={path}
      end={path === "/"}
      className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`}
    >
      <Icon size={23} aria-hidden="true" />
      <span>{label}</span>
    </NavLink>
  ));
  return (
    <div className="app">
      <a href={`#${mainId}`} className="skip-link">
        Skip to content
      </a>
      <aside className="sidebar">
        <Brand homeLink={!demo} />
        <div className="nav-label">YOUR JOURNAL</div>
        <nav aria-label="Journal">
          {menu}
          <div
            className="nav-divider"
            role="separator"
            aria-orientation="horizontal"
          />
          {!demo && (
            <NavLink
              to="/settings"
              className={({ isActive }) =>
                `nav-item ${isActive ? "active" : ""}`
              }
            >
              <Settings size={23} aria-hidden="true" />
              <span>Settings</span>
            </NavLink>
          )}
          <Link to="/sign-out" className="nav-item">
            <LogOut size={23} aria-hidden="true" />
            <span>{demo ? "Leave demo" : "Sign out"}</span>
          </Link>
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-quote">
            <span className="quote-spark" aria-hidden="true">
              ✳
            </span>
            <p>Every day is worth noticing.</p>
            <small>{brand.tagline}</small>
          </div>
        </div>
      </aside>
      <main className="main" id={mainId} tabIndex={-1}>
        <header className="mobile-header">
          <Brand homeLink={!demo} />
          {demo ? (
            <Link to="/sign-out" className="text-btn mobile-signout">
              <LogOut size={19} aria-hidden="true" />
              <span>Leave demo</span>
            </Link>
          ) : (
            <NavLink
              to="/settings"
              className={({ isActive }) =>
                `settings-gear ${isActive ? "active" : ""}`
              }
              aria-label="Settings"
            >
              <Settings size={23} aria-hidden="true" />
            </NavLink>
          )}
        </header>
        <div className={`page ${pageClassName}`.trim()}>{children}</div>
      </main>
      <nav className="bottom-nav" aria-label="Mobile journal">
        {menu}
      </nav>
      {overlays}
    </div>
  );
}

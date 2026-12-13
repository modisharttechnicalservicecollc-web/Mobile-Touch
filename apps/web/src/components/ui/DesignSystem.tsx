import { type ReactNode } from "react";

export type StatusVariant = "success" | "warning" | "danger" | "info" | "neutral";

export function StatusBadge({
  variant = "neutral",
  children,
}: {
  variant?: StatusVariant;
  children: ReactNode;
}) {
  return <span className={`ds-badge ds-badge-${variant}`}>{children}</span>;
}

export function PageHeader({
  icon,
  title,
  subtitle,
  breadcrumb,
  primaryAction,
  secondaryActions,
}: {
  icon: ReactNode;
  title: string;
  subtitle?: string;
  breadcrumb?: string;
  primaryAction?: ReactNode;
  secondaryActions?: ReactNode;
}) {
  return (
    <header className="ds-page-header">
      <div className="ds-page-header-left">
        <div className="ds-page-icon" aria-hidden="true">
          {icon}
        </div>
        <div style={{ minWidth: 0 }}>
          {breadcrumb && <div className="ds-breadcrumb">{breadcrumb}</div>}
          <h1 className="ds-page-title">{title}</h1>
          {subtitle && <p className="ds-page-subtitle">{subtitle}</p>}
        </div>
      </div>
      {(secondaryActions || primaryAction) && (
        <div className="ds-page-actions">
          {secondaryActions}
          {primaryAction}
        </div>
      )}
    </header>
  );
}

export type TabItem<T extends string = string> = {
  key: T;
  label: string;
  count?: number;
};

export function Tabs<T extends string>({
  items,
  activeKey,
  onChange,
  ariaLabel = "Section tabs",
}: {
  items: TabItem<T>[];
  activeKey: T;
  onChange: (key: T) => void;
  ariaLabel?: string;
}) {
  return (
    <div className="ds-tabs" role="tablist" aria-label={ariaLabel}>
      {items.map((item) => {
        const isActive = item.key === activeKey;
        return (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={isActive}
            className={`ds-tab ${isActive ? "active" : ""}`}
            onClick={() => onChange(item.key)}
          >
            <span>{item.label}</span>
            {item.count !== undefined && (
              <span className="ds-tab-count">{item.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function EmptyState({
  icon = "📭",
  message,
  action,
}: {
  icon?: ReactNode;
  message: string;
  action?: ReactNode;
}) {
  return (
    <div className="ds-empty-state">
      <div className="ds-empty-icon" aria-hidden="true">
        {icon}
      </div>
      <p className="ds-empty-text">{message}</p>
      {action && <div className="ds-empty-action">{action}</div>}
    </div>
  );
}

export function StatCard({
  icon,
  tone = "blue",
  label,
  value,
  note,
}: {
  icon: ReactNode;
  tone?: "green" | "blue" | "orange" | "purple";
  label: string;
  value: ReactNode;
  note?: string;
}) {
  return (
    <div className="stat-card">
      <div className={`stat-icon ${tone}`} aria-hidden="true">
        {icon}
      </div>
      <p>{label}</p>
      <h2>{value}</h2>
      {note && <small>{note}</small>}
    </div>
  );
}

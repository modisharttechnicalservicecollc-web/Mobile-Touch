import type { ButtonHTMLAttributes, ReactNode } from "react";

export function ShinyButton({
  children,
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  children: ReactNode;
}) {
  return (
    <button
      {...props}
      className={`shiny-btn ${className}`.trim()}
    >
      <span className="shiny-btn-label">{children}</span>
    </button>
  );
}

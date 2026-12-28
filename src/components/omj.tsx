import React, { useEffect, useId, useRef, useState } from "react";
import "./omj.css";

export type Tone = "neutral" | "success" | "warning" | "danger" | "info";
export type ButtonTone = "primary" | "secondary" | "quiet" | "danger";
export type Size = "sm" | "md" | "lg";
const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");

export interface ButtonVisualProps {
  tone?: ButtonTone; size?: Size; busy?: boolean; icon?: React.ReactNode;
}
export type ButtonProps = ButtonVisualProps & (
  ({ as?: "button" } & React.ButtonHTMLAttributes<HTMLButtonElement>) |
  ({ as: "link"; href: string; disabled?: boolean } & React.AnchorHTMLAttributes<HTMLAnchorElement>)
);
export function Button(props: ButtonProps) {
  const { tone = "primary", size = "md", busy = false, icon, children, disabled, className } = props;
  const content = <>{busy ? <span className="omj-spinner" aria-hidden="true" /> : icon ? <span className="omj-icon" aria-hidden="true">{icon}</span> : null}<span>{children}</span>{busy && <span className="omj-sr-only"> — Working</span>}</>;
  const classes = cx("omj-button", `omj-button--${tone}`, `omj-button--${size}`, className);
  if (props.as === "link") {
    const { as, tone, size, busy, icon, children, disabled, className, href, onClick, tabIndex, ...anchorProps } = props;
    const unavailable = disabled || busy;
    return <a {...anchorProps} role={unavailable ? "link" : undefined} href={unavailable ? undefined : href} aria-disabled={unavailable || undefined} aria-busy={busy || undefined} tabIndex={unavailable ? -1 : tabIndex} onClick={e => { if (unavailable) { e.preventDefault(); return; } onClick?.(e); }} className={classes}>{content}</a>;
  }
  const { as, tone: buttonTone, size: buttonSize, busy: buttonBusy, icon: buttonIcon, children: buttonChildren, disabled: buttonDisabled, className: buttonClassName, type = "button", ...buttonProps } = props;
  return <button {...buttonProps} type={type} disabled={disabled || busy} aria-busy={busy || undefined} className={classes}>{content}</button>;
}

export interface FieldOption { value: string; label: string; disabled?: boolean }
export interface FieldProps {
  id?: string; name?: string; label: string; kind?: "text" | "select" | "textarea" | "file";
  type?: React.HTMLInputTypeAttribute; value?: string | number; defaultValue?: string | number;
  onChange?: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => void;
  onBlur?: (event: React.FocusEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => void;
  options?: FieldOption[]; placeholder?: string; help?: string; error?: string; required?: boolean;
  disabled?: boolean; readOnly?: boolean; autoComplete?: string; accept?: string; multiple?: boolean;
  min?: string | number; max?: string | number; maxLength?: number; step?: string | number; rows?: number;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"]; className?: string;
}
export function Field({ id, name, label, kind = "text", type = "text", value, defaultValue, onChange, onBlur, options = [], placeholder, help, error, required, disabled, readOnly, autoComplete, accept, multiple, min, max, maxLength, step, rows = 4, inputMode, className }: FieldProps) {
  const generated = useId(); const controlId = id ?? `omj-field-${generated}`;
  const describedBy = [help ? `${controlId}-help` : null, error ? `${controlId}-error` : null].filter(Boolean).join(" ") || undefined;
  const shared = { id: controlId, name, value, defaultValue, onChange, onBlur, disabled, required, "aria-invalid": !!error, "aria-describedby": describedBy, className: "omj-field__control" };
  return <div className={cx("omj-field", error && "omj-field--error", disabled && "omj-field--disabled", className)}>
    <label className="omj-field__label" htmlFor={controlId}>{label}{required && <span aria-hidden="true"> *</span>}</label>
    {kind === "textarea" ? <textarea {...shared} autoComplete={autoComplete} maxLength={maxLength} placeholder={placeholder} readOnly={readOnly} rows={rows} /> : kind === "select" ? readOnly ? <input {...shared} type="text" value={options.find(o => o.value === String(value ?? defaultValue))?.label ?? String(value ?? defaultValue ?? "")} defaultValue={undefined} readOnly /> : <select {...shared}>{placeholder && <option value="">{placeholder}</option>}{options.map(o => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}</select> : kind === "file" ? <input id={controlId} name={name} type="file" onChange={onChange} onBlur={onBlur} disabled={disabled || readOnly} required={required} accept={accept} multiple={multiple} aria-invalid={!!error} aria-describedby={describedBy} className="omj-field__control omj-field__control--file" /> : <input {...shared} type={type} maxLength={maxLength} placeholder={placeholder} readOnly={readOnly} autoComplete={autoComplete} min={min} max={max} step={step} inputMode={inputMode} />}
    {help && <p className="omj-field__help" id={`${controlId}-help`}>{help}</p>}
    {error && <p className="omj-field__error" id={`${controlId}-error`}>{error}</p>}
  </div>;
}

export interface NavigationItemProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  label: string; icon?: React.ReactNode; selected?: boolean; disabled?: boolean; scope?: "sidebar" | "header";
}
export function NavigationItem({ label, icon, selected, disabled, scope = "sidebar", className, onClick, href, ...props }: NavigationItemProps) {
  return <a {...props} href={disabled ? undefined : href} aria-current={selected ? "page" : undefined} aria-disabled={disabled || undefined} tabIndex={disabled ? -1 : props.tabIndex} onClick={e => { if (disabled) { e.preventDefault(); return; } onClick?.(e); }} className={cx("omj-navigation-item", `omj-navigation-item--${scope}`, selected && "is-selected", disabled && "is-disabled", className)}>{icon && <span className="omj-icon" aria-hidden="true">{icon}</span>}<span>{label}</span></a>;
}

const statusTone: Record<string, Tone> = { good: "success", active: "success", completed: "success", posted: "success", fair: "neutral", inactive: "neutral", cancelled: "neutral", retired: "neutral", disposed: "neutral", void: "neutral", open: "neutral", in_progress: "info", due_this_week: "info", poor: "warning", needs_repair: "warning", needs_attention: "warning", overdue: "danger" };
Object.assign(statusTone, { submitted: "info", scheduled: "info", under_review: "warning", pending: "warning", pending_review: "warning", discrepancy: "danger", approved: "success", reconciled: "success", confirmed: "success", published: "success", sent: "success", paid_simulated: "success", rejected: "danger", declined: "neutral", draft: "neutral", waitlisted: "warning" });
const statusText: Record<string, string> = { in_progress: "In progress", needs_repair: "Needs repair", needs_attention: "Needs attention", due_this_week: "Due this week" };
export interface StatusBadgeProps { children?: React.ReactNode; label?: string; value?: string; tone?: Tone; size?: "sm" | "md"; icon?: React.ReactNode; className?: string }
export function StatusBadge({ children, label, value, tone, size = "md", icon, className }: StatusBadgeProps) {
  const text = children ?? label ?? (value ? statusText[value] ?? value.charAt(0).toUpperCase() + value.slice(1).replaceAll("_", " ") : "Unknown");
  return <span className={cx("omj-status-badge", `omj-tone--${tone ?? (value ? statusTone[value] : undefined) ?? "neutral"}`, `omj-status-badge--${size}`, className)}>{icon && <span className="omj-icon" aria-hidden="true">{icon}</span>}{text}</span>;
}

export interface MetricCardProps { label: string; value: React.ReactNode; context: string; description?: string; href?: string; onClick?: React.MouseEventHandler<HTMLAnchorElement>; loading?: boolean; error?: string; onRetry?: () => void; className?: string }
export function MetricCard({ label, value, context, description, href, onClick, loading, error, onRetry, className }: MetricCardProps) {
  const inner = <><span className="omj-metric-card__label">{label}</span><strong className="omj-metric-card__value">{loading ? <span className="omj-skeleton" aria-hidden="true" /> : error ? "—" : value}</strong><span className="omj-metric-card__context">{context}</span>{description && <span className="omj-metric-card__description">{description}</span>}</>;
  if (error) return <div className={cx("omj-metric-card", className)}>{inner}<p className="omj-field__error">{error}</p>{onRetry && <Button tone="quiet" size="sm" onClick={onRetry}>Try again</Button>}</div>;
  return href && !loading ? <a href={href} onClick={onClick} className={cx("omj-metric-card", "omj-metric-card--interactive", className)}>{inner}</a> : <div aria-busy={loading || undefined} className={cx("omj-metric-card", className)}>{inner}{loading && <span className="omj-sr-only">Loading {label}</span>}</div>;
}

export interface FacilityCardProps { name: string; description?: string; status?: "active" | "inactive"; needsAttention?: boolean; assetCount: number; openTaskCount: number; documentCount?: number; href: string; onClick?: React.MouseEventHandler<HTMLAnchorElement>; icon?: React.ReactNode; loading?: boolean; className?: string }
export function FacilityCard({ name, description, status = "active", needsAttention, assetCount, openTaskCount, documentCount, href, onClick, icon, loading, className }: FacilityCardProps) {
  if (loading) return <div className={cx("omj-facility-card", className)} aria-busy="true"><span className="omj-skeleton" /><span className="omj-sr-only">Loading facility</span></div>;
  return <a href={href} onClick={onClick} className={cx("omj-facility-card", className)}>
    <div className="omj-facility-card__heading">{icon && <span className="omj-facility-card__icon" aria-hidden="true">{icon}</span>}<h3>{name}</h3><span aria-hidden="true" className="omj-facility-card__arrow">→</span></div>
    {description && <p className="omj-facility-card__description">{description}</p>}
    <div className="omj-facility-card__badges"><StatusBadge value={status} />{needsAttention && <StatusBadge value="needs_attention" />}</div>
    <dl className="omj-facility-card__counts"><div><dt>Assets</dt><dd>{assetCount}</dd></div><div><dt>Open tasks</dt><dd>{openTaskCount}</dd></div>{documentCount !== undefined && <div><dt>Documents</dt><dd>{documentCount}</dd></div>}</dl>
  </a>;
}

export interface PageHeaderProps { title: string; subtitle?: string; breadcrumb?: React.ReactNode; context?: React.ReactNode; primaryAction?: React.ReactNode; secondaryActions?: React.ReactNode; loading?: boolean; className?: string }
export function PageHeader({ title, subtitle, breadcrumb, context, primaryAction, secondaryActions, loading, className }: PageHeaderProps) {
  return <header className={cx("omj-page-header", className)} aria-busy={loading || undefined}><div className="omj-page-header__copy">{breadcrumb && <div className="omj-page-header__breadcrumb">{breadcrumb}</div>}<h1>{title}</h1>{subtitle && <p>{subtitle}</p>}{context && <div className="omj-page-header__context">{context}</div>}</div>{(primaryAction || secondaryActions) && <div className="omj-page-header__actions">{secondaryActions}{primaryAction}</div>}</header>;
}

export interface TableRowProps extends React.HTMLAttributes<HTMLTableRowElement> { selected?: boolean; disabled?: boolean; density?: "comfortable" | "compact"; loading?: boolean; columns?: number }
export function TableRow({ selected, disabled, density = "comfortable", loading, columns = 1, children, className, ...props }: TableRowProps) {
  return <tr {...props} aria-selected={selected || undefined} aria-disabled={disabled || undefined} aria-busy={loading || undefined} className={cx("omj-table-row", `omj-table-row--${density}`, selected && "is-selected", disabled && "is-disabled", className)}>{loading ? <td colSpan={columns}><span className="omj-skeleton" /><span className="omj-sr-only">Loading records</span></td> : children}</tr>;
}

export interface TabItem { id: string; label: string; content?: React.ReactNode; disabled?: boolean; count?: number }
export interface TabsProps { items: TabItem[]; value: string; onChange: (id: string) => void; label?: string; kind?: "page" | "detail"; className?: string }
export function Tabs({ items, value, onChange, label = "Record sections", kind = "detail", className }: TabsProps) {
  const id = useId(); const refs = useRef<Array<HTMLButtonElement | null>>([]); const [focused, setFocused] = useState(value);
  useEffect(() => { setFocused(value); }, [value]);
  const focusableId = items.find(item => item.id === focused && !item.disabled)?.id ?? items.find(item => item.id === value && !item.disabled)?.id ?? items.find(item => !item.disabled)?.id;
  function onKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault(); const enabled = items.map((t, i) => !t.disabled ? i : -1).filter(i => i >= 0); if (!enabled.length) return;
    const current = enabled.indexOf(index); const next = e.key === "Home" ? enabled[0] : e.key === "End" ? enabled[enabled.length - 1] : enabled[(current + (e.key === "ArrowRight" ? 1 : -1) + enabled.length) % enabled.length];
    setFocused(items[next].id); refs.current[next]?.focus();
  }
  return <div className={cx("omj-tabs", `omj-tabs--${kind}`, className)}><div role="tablist" aria-label={label} className="omj-tabs__list">{items.map((item, i) => <button key={item.id} ref={el => { refs.current[i] = el; }} id={`${id}-tab-${item.id}`} aria-controls={`${id}-panel-${item.id}`} role="tab" aria-selected={value === item.id} tabIndex={focusableId === item.id ? 0 : -1} disabled={item.disabled} type="button" onFocus={() => setFocused(item.id)} onKeyDown={e => onKeyDown(e, i)} onClick={() => onChange(item.id)} className="omj-tabs__tab">{item.label}{item.count !== undefined && <span className="omj-tabs__count">{item.count}</span>}</button>)}</div>{items.map(item => <div key={item.id} id={`${id}-panel-${item.id}`} role="tabpanel" tabIndex={0} aria-labelledby={`${id}-tab-${item.id}`} hidden={value !== item.id} className="omj-tabs__panel">{item.content}</div>)}</div>;
}

export interface EmptyStateProps { title: string; description: string; action?: React.ReactNode; icon?: React.ReactNode; kind?: "empty" | "no_results" | "not_found" | "permission_denied" | "storage_unavailable"; inline?: boolean; className?: string }
export function EmptyState({ title, description, action, icon, kind = "empty", inline, className }: EmptyStateProps) {
  return <section className={cx("omj-empty-state", inline && "omj-empty-state--inline", `omj-empty-state--${kind}`, className)}>{icon && <span className="omj-empty-state__icon" aria-hidden="true">{icon}</span>}<h3>{title}</h3><p>{description}</p>{action && <div className="omj-empty-state__action">{action}</div>}</section>;
}

export interface ConfirmDialogProps { open: boolean; title: string; description: string; children?: React.ReactNode; confirmLabel?: string; cancelLabel?: string; intent?: "primary" | "danger"; busy?: boolean; error?: string; confirmDisabled?: boolean; onConfirm: () => void | Promise<void>; onCancel: () => void; className?: string }
export function ConfirmDialog({ open, title, description, children, confirmLabel = "Confirm", cancelLabel = "Cancel", intent = "danger", busy, error, confirmDisabled, onConfirm, onCancel, className }: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null); const returnFocus = useRef<HTMLElement | null>(null); const titleId = useId(); const descriptionId = useId();
  useEffect(() => {
    const dialog = ref.current; if (!dialog) return;
    if (open && !dialog.open) { returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; dialog.showModal(); }
    if (!open && dialog.open) { dialog.close(); returnFocus.current?.focus(); }
  }, [open]);
  useEffect(() => () => { returnFocus.current?.focus(); }, []);
  return <dialog ref={ref} aria-labelledby={titleId} aria-describedby={descriptionId} aria-busy={busy || undefined} onCancel={e => { e.preventDefault(); if (!busy) onCancel(); }} className={cx("omj-confirm-dialog", className)}>
    <h2 id={titleId}>{title}</h2><p id={descriptionId}>{description}</p>{children && <div className="omj-confirm-dialog__body">{children}</div>}{error && <Notice tone="danger">{error}</Notice>}
    <div className="omj-confirm-dialog__actions"><Button tone="secondary" onClick={onCancel} disabled={busy} autoFocus>{cancelLabel}</Button><Button tone={intent} onClick={() => { void onConfirm(); }} busy={busy} disabled={confirmDisabled}>{confirmLabel}</Button></div>
  </dialog>;
}

export interface NoticeProps { tone?: Exclude<Tone, "neutral">; placement?: "inline" | "banner" | "toast"; title?: string; children: React.ReactNode; action?: React.ReactNode; onDismiss?: () => void; className?: string }
export function Notice({ tone = "info", placement = "inline", title, children, action, onDismiss, className }: NoticeProps) {
  return <div role={tone === "danger" ? "alert" : "status"} aria-atomic="true" className={cx("omj-notice", `omj-tone--${tone}`, `omj-notice--${placement}`, className)}><span className="omj-notice__symbol" aria-hidden="true">{tone === "success" ? "✓" : tone === "danger" || tone === "warning" ? "!" : "i"}</span><div className="omj-notice__content">{title && <strong>{title}</strong>}<div>{children}</div>{action && <div className="omj-notice__action">{action}</div>}</div>{onDismiss && <button type="button" className="omj-notice__dismiss" aria-label="Dismiss notice" onClick={onDismiss}>×</button>}</div>;
}

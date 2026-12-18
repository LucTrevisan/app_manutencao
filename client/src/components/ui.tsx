import { createContext, forwardRef, useCallback, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle } from 'lucide-react';
import type { Tone } from '../lib/format';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

// ---------- Button ----------
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand-700 text-white hover:bg-brand-600 dark:bg-brand-500 dark:hover:bg-brand-400 shadow-sm',
  secondary: 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-graphite-800 dark:text-slate-200 dark:hover:bg-graphite-700',
  ghost: 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-graphite-700',
  danger: 'bg-red-600 text-white hover:bg-red-700 shadow-sm',
  success: 'bg-green-600 text-white hover:bg-green-700 shadow-sm',
};
interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> { variant?: Variant; size?: 'sm' | 'md'; loading?: boolean; icon?: ReactNode }
export const Button = forwardRef<HTMLButtonElement, BtnProps>(({ variant = 'primary', size = 'md', loading, icon, className, children, disabled, ...p }, ref) => (
  <button ref={ref} type="button" {...p} disabled={disabled || loading}
    className={cx('inline-flex items-center justify-center gap-2 rounded-lg font-medium transition disabled:cursor-not-allowed disabled:opacity-60',
      size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-4 py-2 text-sm', VARIANTS[variant], className)}>
    {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
    {children}
  </button>
));

// ---------- Badge ----------
const TONES: Record<Tone, string> = {
  green: 'bg-green-100 text-green-800 ring-green-600/20 dark:bg-green-500/15 dark:text-green-300',
  yellow: 'bg-amber-100 text-amber-800 ring-amber-600/20 dark:bg-amber-500/15 dark:text-amber-300',
  orange: 'bg-orange-100 text-orange-800 ring-orange-600/20 dark:bg-orange-500/15 dark:text-orange-300',
  red: 'bg-red-100 text-red-800 ring-red-600/20 dark:bg-red-500/15 dark:text-red-300',
  blue: 'bg-brand-100 text-brand-800 ring-brand-600/20 dark:bg-brand-500/20 dark:text-brand-200',
  gray: 'bg-slate-100 text-slate-700 ring-slate-500/20 dark:bg-slate-500/15 dark:text-slate-300',
  purple: 'bg-violet-100 text-violet-800 ring-violet-600/20 dark:bg-violet-500/15 dark:text-violet-300',
};
const DOTS: Record<Tone, string> = { green: 'bg-green-500', yellow: 'bg-amber-500', orange: 'bg-orange-500', red: 'bg-red-500', blue: 'bg-brand-500', gray: 'bg-slate-400', purple: 'bg-violet-500' };
export function Badge({ tone = 'gray', children, dot, className }: { tone?: Tone; children: ReactNode; dot?: boolean; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', TONES[tone], className)}>
    {dot && <span className={cx('h-1.5 w-1.5 rounded-full', DOTS[tone])} />}{children}</span>;
}
export const StatusBadge = ({ map, value }: { map: Record<string, { label: string; tone: Tone }>; value: string }) =>
  <Badge tone={map[value]?.tone ?? 'gray'} dot>{map[value]?.label ?? value}</Badge>;

// ---------- Card ----------
export function Card({ title, actions, children, className, bodyClass, subtitle }: { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string }) {
  return <section className={cx('card', className)}>
    {(title || actions) && <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-700/70">
      <div><h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">{title}</h2>{subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}</div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>}
    <div className={cx('p-4', bodyClass)}>{children}</div>
  </section>;
}

export function PageHeader({ title, subtitle, actions, icon }: { title: string; subtitle?: ReactNode; actions?: ReactNode; icon?: ReactNode }) {
  return <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
    <div className="flex items-center gap-3">
      {icon && <div className="hidden rounded-lg bg-brand-700/10 p-2 text-brand-700 sm:block dark:bg-brand-400/15 dark:text-brand-300">{icon}</div>}
      <div><h1 className="text-xl font-bold text-slate-900 dark:text-white">{title}</h1>{subtitle && <p className="text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>}</div>
    </div>
    {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
  </div>;
}

// ---------- Form fields ----------
export function Field({ label, error, children, hint, className, required }: { label: string; error?: string; children: ReactNode | ((id: string) => ReactNode); hint?: string; className?: string; required?: boolean }) {
  const id = useId();
  return <div className={className}>
    <label htmlFor={id} className="label">{label}{required && <span className="text-red-500"> *</span>}</label>
    {typeof children === 'function' ? children(id) : children}
    {error ? <p className="mt-1 text-xs text-red-600" role="alert">{error}</p> : hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
  </div>;
}
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(({ className, invalid, ...p }, ref) =>
  <input ref={ref} {...p} aria-invalid={invalid || undefined} className={cx('input', invalid && 'border-red-500 focus:border-red-500 focus:ring-red-500/25', className)} />);
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }>(({ className, invalid, children, ...p }, ref) =>
  <select ref={ref} {...p} aria-invalid={invalid || undefined} className={cx('input pr-8', invalid && 'border-red-500', className)}>{children}</select>);
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }>(({ className, invalid, ...p }, ref) =>
  <textarea ref={ref} rows={3} {...p} aria-invalid={invalid || undefined} className={cx('input', invalid && 'border-red-500', className)} />);

/** Converte erros de campo da API em mapa { campo: mensagem } */
export const fieldErrors = (e: any): Record<string, string> => Object.fromEntries((e?.fields ?? []).map((f: any) => [f.field, f.message]));

// ---------- Feedback ----------
export const Spinner = ({ label = 'Carregando...' }: { label?: string }) =>
  <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500" role="status"><Loader2 className="h-5 w-5 animate-spin" />{label}</div>;
export const Empty = ({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) =>
  <div className="flex flex-col items-center justify-center gap-2 py-10 text-center text-slate-500">{icon}<p className="font-medium text-slate-600 dark:text-slate-300">{title}</p>{children && <div className="text-sm">{children}</div>}</div>;
export const ErrorBox = ({ message, onRetry }: { message: string; onRetry?: () => void }) =>
  <div className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300" role="alert">
    <span className="flex items-center gap-2"><XCircle className="h-4 w-4 shrink-0" />{message}</span>{onRetry && <Button size="sm" variant="secondary" onClick={onRetry}>Tentar novamente</Button>}</div>;
export const Notice = ({ tone = 'blue', children, icon }: { tone?: 'blue' | 'yellow' | 'gray'; children: ReactNode; icon?: ReactNode }) =>
  <div className={cx('flex gap-2 rounded-lg border px-3 py-2 text-sm', tone === 'yellow' ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200' : tone === 'gray' ? 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-600 dark:bg-graphite-900 dark:text-slate-300' : 'border-brand-200 bg-brand-50 text-brand-800 dark:border-brand-500/30 dark:bg-brand-500/10 dark:text-brand-200')}>
    <span className="mt-0.5 shrink-0">{icon ?? <Info className="h-4 w-4" />}</span><div>{children}</div></div>;

// ---------- Modal ----------
export function Modal({ open, onClose, title, children, footer, size = 'md' }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    setTimeout(() => ref.current?.querySelector<HTMLElement>('input,select,textarea,button:not([data-close])')?.focus(), 30);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; prev?.focus?.(); };
  }, [open, onClose]);
  if (!open) return null;
  const w = { sm: 'max-w-md', md: 'max-w-2xl', lg: 'max-w-4xl', xl: 'max-w-6xl' }[size];
  return <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-0 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
    <div ref={ref} role="dialog" aria-modal="true" className={cx('card flex max-h-[95vh] w-full flex-col rounded-b-none sm:rounded-xl', w)}>
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-700">
        <h2 className="font-semibold">{title}</h2>
        <button data-close onClick={onClose} className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-graphite-700" aria-label="Fechar"><X className="h-5 w-5" /></button>
      </div>
      <div className="flex-1 overflow-y-auto p-4">{children}</div>
      {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-700">{footer}</div>}
    </div>
  </div>;
}

// ---------- Confirm ----------
type ConfirmOpts = { title: string; message: ReactNode; confirmLabel?: string; danger?: boolean };
const ConfirmCtx = createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false);
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<(ConfirmOpts & { resolve: (b: boolean) => void }) | null>(null);
  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setState({ ...o, resolve })), []);
  const close = (v: boolean) => { state?.resolve(v); setState(null); };
  return <ConfirmCtx.Provider value={confirm}>{children}
    <Modal open={!!state} onClose={() => close(false)} title={state?.title} size="sm"
      footer={<><Button variant="secondary" onClick={() => close(false)}>Cancelar</Button><Button variant={state?.danger ? 'danger' : 'primary'} onClick={() => close(true)}>{state?.confirmLabel ?? 'Confirmar'}</Button></>}>
      <div className="text-sm text-slate-600 dark:text-slate-300">{state?.message}</div>
    </Modal>
  </ConfirmCtx.Provider>;
}
export const useConfirm = () => useContext(ConfirmCtx);

// ---------- Toast ----------
type ToastT = { id: number; tone: 'success' | 'error' | 'info' | 'warning'; text: string };
const ToastCtx = createContext<(tone: ToastT['tone'], text: string) => void>(() => undefined);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastT[]>([]);
  const push = useCallback((tone: ToastT['tone'], text: string) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, tone, text }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), tone === 'error' ? 7000 : 4000);
  }, []);
  const icon = { success: <CheckCircle2 className="h-5 w-5 text-green-500" />, error: <XCircle className="h-5 w-5 text-red-500" />, info: <Info className="h-5 w-5 text-brand-500" />, warning: <AlertTriangle className="h-5 w-5 text-amber-500" /> };
  return <ToastCtx.Provider value={push}>{children}
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
      {items.map((t) => <div key={t.id} className="card pointer-events-auto flex items-start gap-3 px-4 py-3 text-sm shadow-lg">{icon[t.tone]}<span className="flex-1">{t.text}</span>
        <button onClick={() => setItems((x) => x.filter((i) => i.id !== t.id))} aria-label="Fechar"><X className="h-4 w-4 text-slate-400" /></button></div>)}
    </div>
  </ToastCtx.Provider>;
}
export const useToast = () => useContext(ToastCtx);

// ---------- Tabs ----------
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: ReactNode; count?: number }[]; value: T; onChange: (v: T) => void }) {
  return <div className="-mx-1 mb-4 flex gap-1 overflow-x-auto border-b border-slate-200 px-1 dark:border-slate-700" role="tablist">
    {tabs.map((t) => <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
      className={cx('-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition',
        value === t.id ? 'border-brand-600 text-brand-700 dark:border-brand-400 dark:text-brand-300' : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200')}>
      {t.label}{t.count != null && <span className="rounded-full bg-slate-200 px-1.5 text-[10px] text-slate-600 dark:bg-graphite-700 dark:text-slate-300">{t.count}</span>}</button>)}
  </div>;
}

// ---------- Stat card ----------
export function StatCard({ label, value, icon, tone = 'blue', hint, onClick }: { label: string; value: ReactNode; icon?: ReactNode; tone?: Tone; hint?: ReactNode; onClick?: () => void }) {
  const bar: Record<Tone, string> = { green: 'bg-green-500', yellow: 'bg-amber-500', orange: 'bg-orange-500', red: 'bg-red-500', blue: 'bg-brand-600', gray: 'bg-slate-400', purple: 'bg-violet-500' };
  const ic: Record<Tone, string> = { green: 'text-green-600 bg-green-50 dark:bg-green-500/10', yellow: 'text-amber-600 bg-amber-50 dark:bg-amber-500/10', orange: 'text-orange-600 bg-orange-50 dark:bg-orange-500/10', red: 'text-red-600 bg-red-50 dark:bg-red-500/10', blue: 'text-brand-600 bg-brand-50 dark:text-brand-300 dark:bg-brand-500/10', gray: 'text-slate-600 bg-slate-100 dark:bg-slate-500/10', purple: 'text-violet-600 bg-violet-50 dark:bg-violet-500/10' };
  const Comp = onClick ? 'button' : 'div';
  return <Comp onClick={onClick} className={cx('card relative overflow-hidden p-4 text-left', onClick && 'transition hover:shadow-md hover:ring-1 hover:ring-brand-300')}>
    <span className={cx('absolute inset-y-0 left-0 w-1', bar[tone])} />
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0"><p className="truncate text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</p>
        <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">{value}</p>
        {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}</div>
      {icon && <div className={cx('rounded-lg p-2', ic[tone])}>{icon}</div>}
    </div>
  </Comp>;
}

export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('-mx-4 overflow-x-auto', className)}><table className="min-w-full divide-y divide-slate-200 dark:divide-slate-700">{children}</table></div>;
}

export function DefList({ items, cols = 2 }: { items: [string, ReactNode][]; cols?: 1 | 2 | 3 }) {
  return <dl className={cx('grid gap-x-6 gap-y-3', cols === 3 ? 'sm:grid-cols-3' : cols === 2 ? 'sm:grid-cols-2' : '')}>
    {items.map(([k, v]) => <div key={k}><dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{k}</dt><dd className="mt-0.5 text-sm text-slate-800 dark:text-slate-200">{v ?? '—'}</dd></div>)}
  </dl>;
}

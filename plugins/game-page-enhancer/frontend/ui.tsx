import { useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { getNativeHeaderClass, getSectionClasses } from './dom';
import { previewTemplate, TOKEN_PATTERN } from './presetStore';

/**
 * Small building blocks for what this plugin injects into the library page and
 * its settings. Titled sections copy the native markup (`h2.SectionHeader >
 * div.Label > div.LabelText` above `AppDetailsSectionContainer.
 * AppDetailsSectionHasLabel > Body`, from real DOM dumps) -- the header's
 * classes are copied from a live native header so weight/size/colour match
 * exactly and follow the theme. Buttons are Steam's own `DialogButton`, so
 * hover/press/focus feedback comes from the skin like every other button.
 */

export function Section({
	title,
	headerRight,
	rightColumn,
	children,
}: {
	title: ReactNode;
	headerRight?: ReactNode;
	/** add the right-column variant class native right-column sections carry */
	rightColumn?: boolean;
	children: ReactNode;
}) {
	const c = getSectionClasses();
	const headerClass = getNativeHeaderClass() ?? `${c.Reset} ${c.SectionHeader} ${c.PadLeft}`;
	return (
		<div className={`${c.AppDetailsSection} Panel`}>
			<h2 className={headerClass} style={headerRight ? { display: 'flex', alignItems: 'center', justifyContent: 'space-between' } : undefined}>
				<div className={c.Label}>
					<div className={c.LabelText}>{title}</div>
				</div>
				{headerRight}
			</h2>
			<div className={`${c.AppDetailsSectionContainer} ${c.AppDetailsSectionHasLabel} ${rightColumn ? c.RightColumnSection : ''} Panel`}>
				<div className={c.Body} style={{ display: 'block' }}>
					{children}
				</div>
			</div>
		</div>
	);
}

/** Compact button; hover/press feedback and accent colour come from the injected `.gpe-btn` CSS (accent follows the theme when it defines one). */
export function Btn({ variant, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' }) {
	return <button type="button" {...rest} className={`gpe-btn ${variant ?? ''} ${className ?? ''}`} />;
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
	return <input type="text" spellCheck={false} {...props} className="gpe-input" />;
}

export function Muted({ children, style }: { children: ReactNode; style?: React.CSSProperties }) {
	return (
		<div className="gpe-muted" style={{ fontSize: 12, lineHeight: 1.4, ...style }}>
			{children}
		</div>
	);
}

/**
 * On/off switch. Replaces Millennium's `Toggle`/`ToggleField`, whose "Off | On"
 * rendering was hard to read under the user's skin. Inline-styled only (it is
 * used both on the game page and in the settings window), accent colour from
 * Steam's `--SystemAccentColor` when present.
 */
export function Switch({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
	return (
		<button
			type="button"
			role="switch"
			aria-checked={checked}
			aria-label={label}
			disabled={disabled}
			onClick={() => onChange(!checked)}
			style={{
				flex: 'none',
				position: 'relative',
				width: 40,
				height: 22,
				padding: 0,
				borderRadius: 11,
				border: '1px solid rgba(255,255,255,0.25)',
				background: checked ? 'var(--SystemAccentColor, #df600c)' : 'rgba(255,255,255,0.08)',
				cursor: disabled ? 'default' : 'pointer',
				opacity: disabled ? 0.45 : 1,
				transition: 'background 0.15s',
			}}
		>
			<span
				style={{
					position: 'absolute',
					top: 2,
					left: checked ? 20 : 2,
					width: 16,
					height: 16,
					borderRadius: '50%',
					background: '#fff',
					transition: 'left 0.15s',
				}}
			/>
		</button>
	);
}

/** Settings-cog icon (replaces a text glyph that read as a "sandspur"). Rotates when `open` (CSS). */
export function GearIcon() {
	return (
		<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
			<circle cx="12" cy="12" r="3" />
			<path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1.03z" />
		</svg>
	);
}

/** Animated expand/collapse (grid-template-rows 0fr <-> 1fr; see `.gpe-collapse` CSS). Children stay mounted, so state survives closing. */
export function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
	return (
		<div className={`gpe-collapse ${open ? 'open' : ''}`} aria-hidden={!open}>
			<div>{children}</div>
		</div>
	);
}

export const URL_TOKENS: Array<[string, string]> = [
	['{query}', 'game name for search URLs (spaces as %20)'],
	['{plus}', 'game name with + for spaces (?s=Drop+Command)'],
	['{slug}', 'hyphenated name (wiki pages)'],
	['{underscore}', 'name with _ for spaces, case kept (Wikipedia: Half-Life_2)'],
	['{nexus}', 'its Nexus Mods address, looked up automatically'],
	['{compact}', 'name with no spaces or symbols'],
	['{appid}', 'its Steam AppID'],
];

/**
 * A URL input with clickable token chips under it: clicking a chip inserts that
 * token at the cursor (hover a chip for what it means).
 */
export function UrlTemplateField({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
	const ref = useRef<HTMLInputElement | null>(null);
	const insert = (token: string) => {
		const el = ref.current;
		const start = el?.selectionStart ?? value.length;
		const end = el?.selectionEnd ?? value.length;
		onChange(value.slice(0, start) + token + value.slice(end));
		// restore focus/caret after React re-renders the controlled input
		setTimeout(() => {
			el?.focus();
			el?.setSelectionRange(start + token.length, start + token.length);
		}, 0);
	};
	return (
		<div>
			<input ref={ref} type="text" spellCheck={false} className="gpe-input" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
			<div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
				{URL_TOKENS.map(([token, text]) => (
					<span key={token} className="gpe-chip" title={text} onClick={() => insert(token)}>
						{token}
					</span>
				))}
			</div>
		</div>
	);
}

/** Live preview of a URL template filled in for a sample/current game, so it can be compared against a real link. Hidden until the template has a token. */
export function LinkPreview({ template, gameName, appid }: { template: string; gameName: string; appid: number }) {
	const [url, setUrl] = useState<string | null>(null);
	useEffect(() => {
		if (!TOKEN_PATTERN.test(template)) {
			setUrl(null);
			return undefined;
		}
		let cancelled = false;
		const timer = setTimeout(() => previewTemplate(template, appid, gameName).then((u) => !cancelled && setUrl(u)), 200);
		return () => {
			cancelled = true;
			clearTimeout(timer);
		};
	}, [template, gameName, appid]);
	if (!url) return null;
	return (
		<div style={{ marginTop: 6, fontSize: 12, lineHeight: 1.4 }}>
			<span style={{ opacity: 0.6 }}>Preview for “{gameName}”: </span>
			<code style={{ wordBreak: 'break-all', opacity: 0.9 }}>{url}</code>
		</div>
	);
}

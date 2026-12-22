/**
 * Run diagnostics: shapes shared by the runner, the checks and the report.
 * Status: P pass, I info (expected, nothing to do), W warning (somebody should look), F fail, S skipped (the reason is data).
 */
export type Status = 'P' | 'I' | 'W' | 'F' | 'S';

export interface Result {
	status: Status;
	/** what was seen, in one line */
	detail?: string;
	/** where to look (file / module): always set on F and W */
	hint?: string;
	/** shallow facts; every number has its unit in the key (`ms`, `kb`) */
	data?: Record<string, unknown>;
	/** extra files for the zip (name -> text), e.g. `data/selectors.json` */
	files?: Record<string, string>;
}

export interface Out extends Result {
	id: string;
	group: string;
	title: string;
	/** when it began (ms since 1970) */
	at?: number;
	ms: number;
}

export interface Check {
	/** never renamed once shipped */
	id: string;
	group: string;
	title: string;
	limitMs?: number;
	/** the answer is the same on every PC (a rule in our own code, our own style sheet): only in the full run a developer starts */
	dev?: boolean;
	/** makes things fail on purpose: what is logged meanwhile is not a problem of this PC */
	provokes?: boolean;
	/** opens a real window, so it takes the keyboard for a moment: a developer's run leaves it for last (Docs/tools/dev.py run / screen) */
	screen?: boolean;
	/** cheap and telling: runs even when the time is up */
	always?: boolean;
	run: (c: Ctx) => Result | Promise<Result>;
}

export interface LogLine {
	t: number;
	from: 'backend' | 'window';
	level: 'info' | 'warn' | 'error';
	text: string;
}

export interface Ctx {
	runid: string;
	/** facts from the backend, fetched once */
	env: () => Promise<any>;
	/** the throwaway shortcut's appid, made on first use (null when it could not be made) */
	throwaway: () => Promise<number | null>;
	/** other pages worth opening: a non-Steam game, a store game, a real Steam game */
	samples: () => Promise<Record<string, number | undefined>>;
	/** what both halves of the plugin logged since `t` (ms; 0 = this whole session), oldest first; what checks provoked on purpose is left out */
	log: (t: number) => Promise<LogLine[]>;
	/** the full run: every check, and the slow variants of them */
	full: boolean;
	results: Map<string, Out>;
	shared: Record<string, any>;
	cancelled: () => boolean;
}

export const P = (detail?: string, data?: Result['data'], files?: Result['files']): Result => ({ status: 'P', detail, data, files });
export const I = (detail: string, data?: Result['data'], files?: Result['files']): Result => ({ status: 'I', detail, data, files });
export const W = (detail: string, hint: string, data?: Result['data'], files?: Result['files']): Result => ({ status: 'W', detail, hint, data, files });
export const F = (detail: string, hint: string, data?: Result['data'], files?: Result['files']): Result => ({ status: 'F', detail, hint, data, files });
export const S = (reason: string): Result => ({ status: 'S', detail: reason });

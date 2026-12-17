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
	ms: number;
}

export interface Check {
	/** never renamed once shipped */
	id: string;
	group: string;
	title: string;
	limitMs?: number;
	run: (c: Ctx) => Result | Promise<Result>;
}

export interface Ctx {
	runid: string;
	/** facts from the backend, fetched once */
	env: () => Promise<any>;
	/** the throwaway shortcut's appid, made on first use (null when it could not be made) */
	throwaway: () => Promise<number | null>;
	/** other pages worth opening: a non-Steam game, a store game, a real Steam game */
	samples: () => Promise<Record<string, number | undefined>>;
	/** the plugin's own log file (its console lines too): `mark` = where it ends now, `from(offset)` = what was written since (negative offset: the tail) */
	log: { mark: () => Promise<number>; from: (offset: number, max?: number) => Promise<string[]> };
	results: Map<string, Out>;
	shared: Record<string, any>;
	cancelled: () => boolean;
}

export const P = (detail?: string, data?: Result['data'], files?: Result['files']): Result => ({ status: 'P', detail, data, files });
export const I = (detail: string, data?: Result['data'], files?: Result['files']): Result => ({ status: 'I', detail, data, files });
export const W = (detail: string, hint: string, data?: Result['data'], files?: Result['files']): Result => ({ status: 'W', detail, hint, data, files });
export const F = (detail: string, hint: string, data?: Result['data'], files?: Result['files']): Result => ({ status: 'F', detail, hint, data, files });
export const S = (reason: string): Result => ({ status: 'S', detail: reason });

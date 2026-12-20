/** A shortcut the file gives no name for: the library itself still knows what Steam calls it. */
export function withNames<T extends { appid?: number; AppName?: string }>(entries: T[]): T[] {
	const store = (window as any).appStore;
	return entries.map((e) => (e.AppName || e.appid === undefined ? e : { ...e, AppName: store?.GetAppOverviewByAppID?.(e.appid)?.display_name || undefined }));
}

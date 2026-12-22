import { register } from '../runner';
import { F, P, S } from '../types';

register({
	id: 'steam.downloads',
	group: 'downloads',
	title: "Our downloads reach Steam's Downloads page (native item shape, removed again)",
	run: () => {
		const hook = (globalThis as any).__gpeDownloads;
		if (!hook) return F('the downloads hook is not running', 'frontend/steamDownloads.ts, itchInstall.tsx startItchDownloads');
		const r = hook.probe();
		if (!r.installed) return F("Steam's downloadsStore / AllTransfers getter not wrapped", 'frontend/steamDownloads.ts install()');
		const it = r.item;
		const prog = it?.update_type_info?.[0]?.progress?.[2];
		const ok = !!it && it.active === true && prog?.bytes_in_progress === 25 && prog?.bytes_total === 100 && it.update_type_info.length === 3 && it.update_type_info[0].progress.length === 7;
		if (!ok) return F('the synthetic download came back malformed: ' + JSON.stringify(it ?? null).slice(0, 160), 'frontend/steamDownloads.ts item()');
		if (!r.gone || !r.keeps) return F('the synthetic download stayed in the list', 'frontend/steamDownloads.ts probe()');
		const o = r.overview;
		if (!r.nativeBusy && !(o?.appid === 4000000099 && o.state === 'Downloading' && o.pct === 25 && o.got === 25)) return F('the top card (Steam overview) did not show our download: ' + JSON.stringify(o), 'frontend/steamDownloads.ts overviewOver()');
		return P('row and top card appear with 25/100 and is gone again');
	},
});

register({
	id: 'steam.downloads.buttons',
	group: 'downloads',
	title: "Pause, resume, order and cancel on Steam's Downloads page reach our downloads",
	run: () => {
		const where = 'frontend/steamDownloads.ts';
		const r = (globalThis as any).__gpeDownloads?.probeControls?.();
		if (!r) return F('the downloads hook is not running', where);
		if (r.skipped) return S(r.skipped);
		const rows = JSON.stringify([...r.rows].sort((x: any, y: any) => x.id - y.id).map((x: any) => [x.id, x.active, x.paused, x.place]));
		if (rows !== '[[0,true,false,0],[1,false,false,1],[2,false,true,-1]]') return F(`running, waiting and paused are not shown as Steam shows its own: ${rows}`, `${where} ours()`);
		const want = ['pause 4000000096', 'resume 4000000098', 'move 4000000097 0', 'cancel 4000000097', 'hold true', 'hold false'];
		const lost = want.filter((w) => !r.pressed.includes(w));
		if (lost.length) return F(`these buttons did nothing: ${lost.join(', ')}`, `${where} wrapClient()`);
		const h = r.held;
		if (!(h.paused === true && h.appid === 0 && h.rows.find((x: any) => x.id === 0)?.place === 0 && h.rows.find((x: any) => x.id === 0)?.active === false)) return F('a paused queue is not shown as paused: ' + JSON.stringify(h).slice(0, 200), `${where} overviewOver()`);
		if (h.rows.find((x: any) => x.id === 0)?.pct !== 10) return F('a paused row does not carry its percentage', `${where} item()`);
		const b = r.beside;
		const at = (n: number) => b.places.find((x: any) => x.id === n)?.place;
		if (at(0) !== 1 || at(1) !== 2) return F(`beside a download of Steam's own ours take its places: ${at(0)}, ${at(1)} instead of 1, 2`, `${where} firstPlace()`);
		if (b.top) return F("all paused: the top card shows our numbers on Steam's own download", `${where} overviewOver()`);
		const miss = ['move 4000000097 1', 'hold true', 'steam false'].filter((w) => !b.pressed.includes(w));
		if (miss.length) return F(`beside a download of Steam's own these did not work: ${miss.join(', ')}`, `${where} wrapClient()`);
		return P(`${want.length} buttons reach it; running, waiting, paused and a paused queue look like Steam's, also beside a download of Steam's own`);
	},
});

register({
	id: 'steam.downloads.orphan',
	group: 'downloads',
	title: "A download whose game was removed from the library stays off Steam's Downloads page (it would crash the page)",
	run: () => {
		const ok = (globalThis as any).__gpeDownloads?.probeOrphan?.();
		return ok ? P('left out') : F('it is put on the page, which crashes when opened', 'frontend/steamDownloads.ts inLibrary');
	},
});

register({
	id: 'steam.downloads.state',
	group: 'downloads',
	title: 'Steam still has the "paused" and "queued" states a game is shown with',
	run: () => {
		// the texts of the states; that 7, 22 and 23 still are their numbers shows on a game's page while it downloads
		const t = (n: string) => (globalThis as any).LocalizationManager?.LocalizeString?.(`#DisplayStatus_${n}`);
		const gone = ['Downloading', 'DownloadPaused', 'DownloadQueued'].filter((n) => !t(n));
		return gone.length ? F(`Steam has no text for: ${gone.join(', ')}`, 'frontend/libraryList.ts setStoreDownloads (7, 22, 23)') : P(['Downloading', 'DownloadPaused', 'DownloadQueued'].map(t).join(', '));
	},
});

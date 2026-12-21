import { register } from '../runner';
import { F, P } from '../types';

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

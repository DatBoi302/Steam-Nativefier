import { gameKind, kindFrom } from '../../gameType';
import { importRecords } from '../../importer';
import { strictOrigin } from '../../storeOrigin';
import { register } from '../runner';
import { F, P } from '../types';

register({
	id: 'kind.rule',
	group: 'game types',
	title: 'A store counts only with an import record (a repack with GOG files is Standalone)',
	run: () => {
		const lookalike = { store: 'gog', id: '1207658930', via: 'files', sure: true };
		const rec = { '4000000001': { store: 'gog', made: true }, '4000000003': { store: 'folder', made: true } };
		const got = {
			noRecord: kindFrom({}, 4000000002),
			withRecord: kindFrom(rec, 4000000001),
			folderRecord: kindFrom(rec, 4000000003),
			hintWithout: strictOrigin(4000000002, lookalike, (id) => kindFrom(rec, id) !== 'standalone').sure,
			keptWith: strictOrigin(4000000001, lookalike, (id) => kindFrom(rec, id) !== 'standalone').sure,
			unknownLive: gameKind(4000000002),
		};
		const ok = got.noRecord === 'standalone' && got.withRecord === 'gog' && got.folderRecord === 'standalone' && got.hintWithout === false && got.keptWith === true && got.unknownLive === 'standalone';
		const live = Object.keys(importRecords()).length;
		return ok ? P(`rule holds (${live} import records on this PC)`, got) : F('the store-type rule gives a wrong answer', 'frontend/gameType.ts, storeOrigin.ts strictOrigin', got);
	},
});

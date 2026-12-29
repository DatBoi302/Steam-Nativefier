import { Children, cloneElement, createElement, isValidElement, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type ReactElement, type ReactNode } from 'react';
import { breaks } from './diag/breaks';
import { makeLinkHandlers } from './openLink';
import { steamPart } from './steamParts';
import { smallLogo } from './storeGlyphs';
import { profileUrl, tell, useStoreFriends, type FriendStore, type StoreFriend } from './storeFriends';

/**
 * Friends of other stores inside Steam's own box "Friends who play" (steamSections.tsx). Steam's component is asked for its answer, and our
 * people are added to the group "have played previously" of it: the title, the count, "Show all" and every theme stay Steam's. Nobody is put
 * into Steam's friends list, so its hover card, chat and status never meet a person they do not know.
 *
 * Steam draws nothing when no Steam friend played. Then its answer for one person (the user) is taken once as the empty form, without the person.
 */

const g = globalThis as any;
const avatar = steamPart<ComponentType<any>>('friend picture', 'friends of other stores in “Friends who play”', (e) => !!e?.prototype?.isReactComponent && /strBackupAvatarURL/.test(Function.prototype.toString.call(e)));

const PLAYED = '#AppDetails_FriendsPlayed';
const run = (C: any): ((p: any) => any) | null => (typeof C?.type === 'function' ? C.type : typeof C === 'function' && !C.prototype?.isReactComponent ? C : null);
const parts = (tree: any): ReactElement<any>[] => Children.toArray(tree?.props?.children?.props?.children).filter(isValidElement) as ReactElement<any>[];
const isBox = (tree: any): boolean => parts(tree).some((p) => p.props.strHeaderTag === PLAYED && isValidElement(p.props.children));

// ---- a person -----------------------------------------------------------------------------------------------------------------------------

export function Badges({ of }: { of: FriendStore[] }) {
	return (
		<>
			{of.map((s, i) => (
				<span key={s} className="gpe-sf-b" data-s={s} style={{ ['--at' as string]: of.length - 1 - i }}>
					<img src={smallLogo(s)} alt="" />
				</span>
			))}
		</>
	);
}

/** The badge takes the corners of the picture it sits on: round on a round one, square on a square one, whatever the theme makes of it. */
function useShape() {
	const ref = useRef<HTMLDivElement | null>(null);
	useLayoutEffect(() => {
		const el = ref.current;
		const win = el?.ownerDocument.defaultView;
		if (!el || !win || breaks.badgeshape) return undefined;
		const look = (): void => {
			let r = 0;
			for (const x of el.querySelectorAll<HTMLElement>('.avatarHolder, .avatar')) {
				const v = win.getComputedStyle(x).borderTopLeftRadius;
				const side = x.offsetWidth || 32;
				r = Math.max(r, v.endsWith('%') ? parseFloat(v) / 100 : (parseFloat(v) || 0) / side);
			}
			el.style.setProperty('--sf-r', `${Math.round(Math.min(r, 0.5) * 100)}%`);
			el.dataset.round = String(r > 0.35);
		};
		look();
		const later = win.setTimeout(look, 600); // a theme's sheet can come after the box
		return () => win.clearTimeout(later);
	});
	return ref;
}

function Person({ p }: { p: StoreFriend }) {
	const Avatar = avatar();
	const ref = useShape();
	if (!Avatar) return null;
	const { onClick, onContextMenu } = makeLinkHandlers({ label: p.name, httpUrl: profileUrl(p) });
	const stores = p.in.map((x) => x.store);
	return (
		<div ref={ref} className="gpe-sf" data-n={stores.length} data-pic={p.pic ? stores[0] : undefined} aria-label={tell(p)} title={tell(p)} role="link" onClick={onClick} onContextMenu={onContextMenu}>
			{createElement(Avatar, { strBackupAvatarURL: p.pic ?? '', size: 'Small', statusPosition: 'bottom', className: p.now ? 'ingame' : 'offline' })}
			<Badges of={stores} />
		</div>
	);
}

/** A Steam friend who also played on another store: Steam's own picture, with the badge. */
function Also({ p, children }: { p: StoreFriend; children: ReactNode }) {
	const ref = useShape();
	const stores = p.in.map((x) => x.store);
	return (
		<div ref={ref} className="gpe-sf" data-n={stores.length}>
			{children}
			<Badges of={stores} />
		</div>
	);
}

// ---- the box ------------------------------------------------------------------------------------------------------------------------------

const steamId = (e: any): string => String(e?.props?.friendAndPlaytime?.friend?.steamid64 ?? '');

/** Steam's answer with our people in it. Pure. */
export function addPeople(tree: ReactElement<any>, people: StoreFriend[]): ReactElement<any> {
	const all = parts(tree);
	const listed = new Set<string>();
	for (const p of all) for (const e of Children.toArray((isValidElement(p.props.children) ? (p.props.children as ReactElement<any>).props.children : p.props.children) as ReactNode)) if (p.props.strHeaderTag !== '#AppDetails_FriendsWishlisted') listed.add(steamId(e));
	listed.delete('');
	const linked = new Map(people.filter((p) => p.steam && listed.has(p.steam)).map((p) => [p.steam!, p]));
	const fresh = people.filter((p) => !p.steam || !linked.has(p.steam));
	const next = all.map((part) => {
		if (part.props.strHeaderTag !== PLAYED) return part;
		const list = part.props.children as ReactElement<any>;
		const steam = (Children.toArray(list.props.children) as ReactElement<any>[]).map((e) => {
			const p = linked.get(steamId(e));
			return p ? <Also key={e.key} p={p}>{e}</Also> : e;
		});
		return cloneElement(part, { cFriends: part.props.cFriends + fresh.length }, cloneElement(list, {}, [...steam, ...fresh.map((p) => <Person key={p.key} p={p} />)]));
	});
	return cloneElement(tree, {}, cloneElement(tree.props.children, {}, next));
}

const forms = new Map<number, ReactElement<any>>();

/** Asks Steam's component for its form with one person in it. Draws nothing. */
function TakeForm({ render, props, real, done }: { render: (p: any) => any; props: any; real: number; done: () => void }): null {
	const store = g.friendStore;
	const me = store?.GetFriendState?.(Number(BigInt(g.App?.m_CurrentUser?.strSteamID ?? 0) & 0xffffffffn));
	let tree: any = null;
	const had = store && Object.prototype.hasOwnProperty.call(store, 'GetFriendsInGame');
	const was = store?.GetFriendsInGame;
	try {
		if (store && me) store.GetFriendsInGame = (id: number) => (Number(id) === real ? [me] : was.call(store, id));
		tree = render(props);
	} finally {
		if (store && me) {
			if (had) store.GetFriendsInGame = was;
			else delete store.GetFriendsInGame;
		}
	}
	useEffect(() => {
		if (!isBox(tree) || forms.has(real)) return;
		const bare = parts(tree).map((p) => cloneElement(p, { cFriends: 0 }, isValidElement(p.props.children) ? cloneElement(p.props.children as ReactElement<any>, {}, []) : []));
		forms.set(real, cloneElement(tree, {}, cloneElement(tree.props.children, {}, bare)));
		done();
	});
	return null;
}

function Box({ render, props, real, appid }: { render: (p: any) => any; props: any; real: number; appid: number }) {
	const [, tick] = useState(0);
	const people = useStoreFriends(real, appid);
	const tree = render(props); // Steam's hooks run here: always, and in the same place
	if (!people.length || !avatar() || breaks.friendsadd) return tree;
	if (isBox(tree)) return addPeople(tree, people);
	if (tree) return tree; // signed out of friends, or a form we do not know
	const form = forms.get(real);
	return form ? addPeople(form, people) : <TakeForm render={render} props={props} real={real} done={() => tick((n) => n + 1)} />;
}

/** In place of Steam's component: the same box, with the friends of other stores. Anything unknown is left to Steam. */
export function FriendsBox({ native, props, real, appid }: { native: ComponentType<any>; props: any; real: number; appid: number }) {
	const outer = run(native);
	return outer ? <Outer render={outer} native={native} props={props} real={real} appid={appid} /> : createElement(native, props);
}

function Outer({ render, props, real, appid }: { render: (p: any) => any; native: ComponentType<any>; props: any; real: number; appid: number }) {
	const answer = render(props);
	const inner = isValidElement(answer) && (answer.props as any)?.details ? run((answer as ReactElement<any>).type) : null;
	return inner ? <Box render={inner} props={(answer as ReactElement<any>).props} real={real} appid={appid} /> : answer;
}

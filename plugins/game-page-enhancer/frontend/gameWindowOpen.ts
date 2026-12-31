import type { PretendMenu } from './cloudWindows';
import type { Pretend } from './gameFiles';
import type { StartAt } from './saveCopies';

/** The way to the game window (gameShell.tsx) for the modules that are its pages: they would import each other otherwise. */
export type GamePage = 'updates' | 'files' | 'dlc' | 'saves' | 'cloud';
export type GameWindowAt = { page?: GamePage; at?: StartAt; /** Run diagnostics: made-up data */ files?: Pretend; cloud?: PretendMenu };
let show: (appid: number, o: GameWindowAt) => void = () => undefined;
export const setGameWindow = (f: typeof show): void => void (show = f);
export const openGameWindow = (appid: number, o: GameWindowAt = {}): void => show(appid, o);

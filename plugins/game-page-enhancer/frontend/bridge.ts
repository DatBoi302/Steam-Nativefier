/**
 * Every `---@ffi ---@return string json` Lua function is declared by
 * starlight's generated types as returning `Promise<string>`, but the RPC
 * bridge actually auto-parses that JSON before resolving -- the `.then()`
 * callback receives the real parsed value, not a string. This cast documents
 * that known mismatch in one place.
 */
export function asJson<T>(alreadyParsedByBridge: string): T {
	return alreadyParsedByBridge as unknown as T;
}

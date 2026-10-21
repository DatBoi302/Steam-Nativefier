--[[
	Looking at (and moving) the window of a game, through Millennium's `ffi` (user32 / kernel32): which window has the focus, whose program it is,
	where it is and whether it covers a whole monitor; the list of monitors; and moving the window of a given program to another monitor.

	Used by two features of the plugin: "Open on monitor" (a game's window is moved to the monitor the user chose, a moment after it appears) and
	the hold-back of notifications while a game fills the screen. Nothing here changes anything except `move`, and `move` only touches a window
	whose program lives under the folder it is told about (never another program's window).
]]

local logger = require("logger")

local M = {}

local state

local function load()
	if state ~= nil then
		return state
	end
	state = false
	local ok, ffi = pcall(require, "ffi")
	if not ok or not ffi then
		return state
	end
	local function def(src)
		pcall(ffi.cdef, src)
	end
	def("typedef struct { long left, top, right, bottom; } GPE2_RECT;")
	def("typedef struct { unsigned long cbSize; GPE2_RECT rcMonitor; GPE2_RECT rcWork; unsigned long dwFlags; } GPE2_MONITORINFO;")
	def("void* GetForegroundWindow(void);")
	def("int GetWindowRect(void* h, GPE2_RECT* r);")
	def("unsigned long GetWindowThreadProcessId(void* h, unsigned long* pid);")
	def("void* OpenProcess(unsigned long access, int inherit, unsigned long pid);")
	def("int QueryFullProcessImageNameW(void* h, unsigned long flags, wchar_t* buf, unsigned long* size);")
	def("int CloseHandle(void* h);")
	def("void* MonitorFromRect(const GPE2_RECT* r, unsigned long flags);")
	def("void* MonitorFromWindow(void* h, unsigned long flags);")
	def("int GetMonitorInfoW(void* m, GPE2_MONITORINFO* i);")
	def("int SetWindowPos(void* h, void* after, int x, int y, int cx, int cy, unsigned int flags);")
	def("int IsIconic(void* h);")
	def("int ShowWindow(void* h, int cmd);")
	def("int IsWindowVisible(void* h);")
	def("int GetSystemMetrics(int i);")
	def("int WideCharToMultiByte(unsigned int cp, unsigned long flags, const wchar_t* w, int n, char* out, int outn, const char* d, int* used);")
	local okU, user32 = pcall(ffi.load, "user32")
	local okK, k32 = pcall(ffi.load, "kernel32")
	if okU and okK then
		state = { ffi = ffi, u = user32, k = k32 }
	end
	return state
end

local function norm(p)
	return (tostring(p or ""):gsub("\\", "/"):gsub("/+", "/"):lower())
end

local function rect_of(r)
	return { l = tonumber(r.left), t = tonumber(r.top), r = tonumber(r.right), b = tonumber(r.bottom) }
end

local function monitor_info(s, hmon)
	local mi = s.ffi.new("GPE2_MONITORINFO")
	mi.cbSize = s.ffi.sizeof("GPE2_MONITORINFO")
	if s.u.GetMonitorInfoW(hmon, mi) == 0 then
		return nil
	end
	local r = rect_of(mi.rcMonitor)
	r.primary = tonumber(mi.dwFlags) % 2 == 1
	r.id = tonumber(s.ffi.cast("intptr_t", hmon))
	return r
end

--- The path of the program that owns a window (lower case, forward slashes), or "".
local function image_path(s, hwnd)
	local pid = s.ffi.new("unsigned long[1]")
	s.u.GetWindowThreadProcessId(hwnd, pid)
	if pid[0] == 0 then
		return "", 0
	end
	local h = s.k.OpenProcess(0x1000, 0, pid[0]) -- PROCESS_QUERY_LIMITED_INFORMATION
	if h == nil then
		return "", tonumber(pid[0])
	end
	local buf = s.ffi.new("wchar_t[1024]")
	local size = s.ffi.new("unsigned long[1]", 1024)
	local path = ""
	if s.k.QueryFullProcessImageNameW(h, 0, buf, size) ~= 0 then
		local n = s.k.WideCharToMultiByte(65001, 0, buf, tonumber(size[0]), nil, 0, nil, nil)
		if n > 0 then
			local out = s.ffi.new("char[?]", n + 1)
			s.k.WideCharToMultiByte(65001, 0, buf, tonumber(size[0]), out, n, nil, nil)
			path = s.ffi.string(out, n)
		end
	end
	s.k.CloseHandle(h)
	return norm(path), tonumber(pid[0])
end

--- Every monitor: { { l, t, r, b, primary } }, found by probing points over the virtual screen (no callbacks needed).
function M.monitors()
	local s = load()
	if not s then
		return { ok = false, error = "no ffi", monitors = {} }
	end
	local x0, y0 = s.u.GetSystemMetrics(76), s.u.GetSystemMetrics(77)
	local w, h = s.u.GetSystemMetrics(78), s.u.GetSystemMetrics(79)
	local seen, out = {}, {}
	local rc = s.ffi.new("GPE2_RECT")
	local step = 160
	for y = y0, y0 + h, step do
		for x = x0, x0 + w, step do
			rc.left, rc.top, rc.right, rc.bottom = x, y, x + 1, y + 1
			local hm = s.u.MonitorFromRect(rc, 0) -- MONITOR_DEFAULTTONULL
			if hm ~= nil then
				local id = tonumber(s.ffi.cast("intptr_t", hm))
				if not seen[id] then
					seen[id] = true
					local info = monitor_info(s, hm)
					if info then
						out[#out + 1] = info
					end
				end
			end
		end
	end
	table.sort(out, function(a, b)
		if a.primary ~= b.primary then
			return a.primary
		end
		return a.l < b.l
	end)
	return { ok = true, monitors = out }
end

--- The window that has the focus now.
---@return table { ok, hwnd, pid, path, rect, monitor, fullscreen, iconic }
function M.probe()
	local s = load()
	if not s then
		return { ok = false, error = "no ffi" }
	end
	local hwnd = s.u.GetForegroundWindow()
	if hwnd == nil then
		return { ok = true, hwnd = 0 }
	end
	local r = s.ffi.new("GPE2_RECT")
	if s.u.GetWindowRect(hwnd, r) == 0 then
		return { ok = true, hwnd = 0 }
	end
	local win = rect_of(r)
	local mon = monitor_info(s, s.u.MonitorFromWindow(hwnd, 2)) -- nearest
	local path, pid = image_path(s, hwnd)
	local full = false
	if mon then
		full = math.abs(win.l - mon.l) <= 2 and math.abs(win.t - mon.t) <= 2 and math.abs(win.r - mon.r) <= 2 and math.abs(win.b - mon.b) <= 2
	end
	return {
		ok = true,
		hwnd = tonumber(s.ffi.cast("intptr_t", hwnd)),
		pid = pid,
		path = path,
		rect = win,
		monitor = mon,
		fullscreen = full,
		iconic = s.u.IsIconic(hwnd) ~= 0,
	}
end

--- Moves a window onto the monitor `target` ({ l, t, r, b }). A window that fills its monitor (a borderless game) takes the whole target monitor;
--- any other window keeps its size and is centred on it. Only a window of a program under `under` (a folder) is touched.
function M.move(hwnd, under, target)
	local s = load()
	if not s then
		return { ok = false, error = "no ffi" }
	end
	hwnd = tonumber(hwnd)
	under = norm(under):gsub("/+$", "")
	if not hwnd or hwnd == 0 or under == "" or type(target) ~= "table" then
		return { ok = false, error = "bad arguments" }
	end
	local h = s.ffi.cast("void*", hwnd)
	local path = image_path(s, h)
	if path == "" or path:sub(1, #under) ~= under then
		return { ok = false, error = "not a window of that game", path = path, under = under }
	end
	local r = s.ffi.new("GPE2_RECT")
	if s.u.GetWindowRect(h, r) == 0 then
		return { ok = false, error = "no window" }
	end
	local win = rect_of(r)
	local cur = monitor_info(s, s.u.MonitorFromWindow(h, 2))
	local tl, tt, tr, tb = tonumber(target.l), tonumber(target.t), tonumber(target.r), tonumber(target.b)
	if not (tl and tt and tr and tb) then
		return { ok = false, error = "bad target" }
	end
	if cur and win.l >= tl - 2 and win.r <= tr + 2 and win.t >= tt - 2 and win.b <= tb + 2 then
		return { ok = true, moved = false } -- already there
	end
	local fills = cur and math.abs(win.l - cur.l) <= 2 and math.abs(win.t - cur.t) <= 2 and math.abs(win.r - cur.r) <= 2 and math.abs(win.b - cur.b) <= 2
	local x, y, cx, cy
	if fills then
		x, y, cx, cy = tl, tt, tr - tl, tb - tt
	else
		cx, cy = win.r - win.l, win.b - win.t
		x = tl + math.floor(((tr - tl) - cx) / 2)
		y = tt + math.floor(((tb - tt) - cy) / 2)
	end
	-- SWP_NOZORDER | SWP_NOACTIVATE
	local ok = s.u.SetWindowPos(h, nil, x, y, cx, cy, 0x0004 + 0x0010)
	logger:info("window moved to monitor at " .. tostring(tl) .. "," .. tostring(tt) .. " (" .. (fills and "fills" or "centred") .. ")")
	return { ok = ok ~= 0, moved = ok ~= 0, fills = fills and true or false }
end

return M

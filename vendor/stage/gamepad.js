import { i as formatGamepadTokenPrompt, r as detectGamepadGlyphProfile } from "./kernel-core-C0SbmLlA.js";
// src/gamepad.ts
/** Standard 17-button index layout shared by W3C Standard Gamepad and `SDL_GamepadButton`. */
const GAMEPAD_BUTTON = {
	A: 0,
	B: 1,
	X: 2,
	Y: 3,
	LB: 4,
	RB: 5,
	LT: 6,
	RT: 7,
	BACK: 8,
	START: 9,
	LS: 10,
	RS: 11,
	UP: 12,
	DOWN: 13,
	LEFT: 14,
	RIGHT: 15,
	GUIDE: 16,
	SOUTH: 0,
	EAST: 1,
	WEST: 2,
	NORTH: 3,
	L1: 4,
	R1: 5,
	L2: 6,
	R2: 7,
	SELECT: 8,
	L3: 10,
	R3: 11,
	HOME: 16
};
const BUTTON_INDEX_TO_TOKEN = [
	"PAD_A",
	"PAD_B",
	"PAD_X",
	"PAD_Y",
	"PAD_LB",
	"PAD_RB",
	"PAD_LT",
	"PAD_RT",
	"PAD_BACK",
	"PAD_START",
	"PAD_LS",
	"PAD_RS",
	"PAD_UP",
	"PAD_DOWN",
	"PAD_LEFT",
	"PAD_RIGHT",
	"PAD_GUIDE"
];
/**
* Apply a circular radial deadzone to raw `(x, y)` stick axes and smoothly rescale `[deadzone .. maxZone]` to `[0 .. 1]`.
* Preserves exact push direction without axial cross-axis snapping.
*/
function applyRadialDeadzone(rawX, rawY, deadzone = .22, maxZone = 1) {
	const x = Number.isFinite(rawX) ? rawX : 0;
	const y = Number.isFinite(rawY) ? rawY : 0;
	const dz = Math.max(0, Math.min(.95, deadzone));
	const mz = Math.max(dz + 1e-4, maxZone);
	const m = Math.hypot(x, y);
	if (m < dz || m <= 1e-6) return {
		x: 0,
		y: 0,
		magnitude: 0
	};
	const norm = Math.min(1, Math.max(0, (m - dz) / (mz - dz)));
	const scale = norm / m;
	return {
		x: x * scale,
		y: y * scale,
		magnitude: norm
	};
}
/** Normalize an analog or digital trigger/button sample into clamped `[0..1]` travel and boolean press state. */
function normalizeTriggerValue(input, deadzone = .08, pressThreshold = .5) {
	if (input == null) return {
		value: 0,
		pressed: false
	};
	const rawVal = typeof input === "number" ? input : typeof input.value === "number" ? input.value : input.pressed ? 1 : 0;
	const explicitPressed = typeof input === "object" ? Boolean(input.pressed) : false;
	const dz = Math.max(0, Math.min(.9, deadzone));
	const clamped = Math.max(0, Math.min(1, Number.isFinite(rawVal) ? rawVal : 0));
	const value = clamped <= dz ? 0 : Math.min(1, (clamped - dz) / (1 - dz));
	const pressed = explicitPressed || clamped >= pressThreshold;
	return {
		value: pressed && value === 0 ? 1 : value,
		pressed
	};
}
/** Format a numeric `GAMEPAD_BUTTON` index (`0..16`) for a specific controller family (`xbox`, `playstation`, `nintendo`, `steam-deck`). */
function formatGamepadButtonPrompt(button, profile = "xbox", style = "label") {
	const token = BUTTON_INDEX_TO_TOKEN[button];
	return token ? formatGamepadTokenPrompt(token, profile, style) : `Button ${button}`;
}
function candidateBounds(c) {
	const width = Math.max(0, c.width ?? c.w ?? 0);
	const height = Math.max(0, c.height ?? c.h ?? 0);
	return {
		x: c.x,
		y: c.y,
		width,
		height
	};
}
/**
* Pure directional spatial focus solver for D-pad / keyboard UI navigation across arbitrary 2D button rectangles.
* Projects candidate centers onto `(dirX, dirY)` and penalizes cross-axis offset so straight-ahead targets win cleanly.
*/
function findNextSpatialFocus(origin, dirX, dirY, candidates, options = {}) {
	const dirLen = Math.hypot(dirX, dirY);
	if (dirLen <= 1e-6 || candidates.length === 0) return null;
	const ux = dirX / dirLen;
	const uy = dirY / dirLen;
	const minAlong = options.minAlongPx ?? 6;
	const crossWeight = options.crossAxisWeight ?? 3;
	let best = null;
	for (let i = 0; i < candidates.length; i++) {
		const c = candidates[i];
		if (c.enabled !== void 0) {
			if (!(typeof c.enabled === "function" ? c.enabled() : c.enabled)) continue;
		}
		const b = candidateBounds(c);
		const centerX = b.x + b.width * .5;
		const centerY = b.y + b.height * .5;
		const cx = centerX - origin.x;
		const cy = centerY - origin.y;
		const along = cx * ux + cy * uy;
		if (along < minAlong) continue;
		const score = along + Math.abs(cx * uy - cy * ux) * crossWeight;
		if (!best || score < best.score) best = {
			candidate: c,
			centerX,
			centerY,
			bounds: b,
			score
		};
	}
	return best;
}
/** Browser W3C `navigator.getGamepads()` backend with iframe Permission-Policy guard and dual-rumble support. */
function createBrowserGamepadBackend(nav) {
	const resolveNav = () => {
		if (nav !== void 0) return nav;
		return typeof navigator !== "undefined" ? navigator : null;
	};
	let lastList = [];
	return {
		id: "browser-w3c-gamepad",
		poll() {
			const n = resolveNav();
			if (!n || typeof n.getGamepads !== "function") {
				lastList = [];
				return lastList;
			}
			try {
				const raw = n.getGamepads();
				if (!raw) {
					lastList = [];
					return lastList;
				}
				lastList = Array.isArray(raw) ? raw : Array.from(raw);
				return lastList;
			} catch {
				lastList = [];
				return lastList;
			}
		},
		rumble(gamepadIndex, opts) {
			let pad = null;
			for (let i = 0; i < lastList.length; i++) {
				const g = lastList[i];
				if (g && g.connected !== false && (g.index ?? i) === gamepadIndex) {
					pad = g;
					break;
				}
			}
			if (!pad) return false;
			const act = pad.vibrationActuator;
			if (act && typeof act.playEffect === "function") try {
				Promise.resolve(act.playEffect("dual-rumble", {
					startDelay: opts.startDelayMs,
					duration: opts.durationMs,
					weakMagnitude: opts.weakMagnitude,
					strongMagnitude: opts.strongMagnitude
				})).catch(() => {});
				return true;
			} catch {
				return false;
			}
			if (act && typeof act.pulse === "function") try {
				Promise.resolve(act.pulse(Math.max(opts.strongMagnitude, opts.weakMagnitude), opts.durationMs)).catch(() => {});
				return true;
			} catch {
				return false;
			}
			const legacy = pad.hapticActuators?.[0];
			if (legacy && typeof legacy.pulse === "function") try {
				Promise.resolve(legacy.pulse(Math.max(opts.strongMagnitude, opts.weakMagnitude), opts.durationMs)).catch(() => {});
				return true;
			} catch {
				return false;
			}
			return false;
		}
	};
}
/** Deterministic zero-DOM mock gamepad backend for headless Node/Bun unit tests, CI probes, and replay harnesses. */
function createMockGamepadBackend() {
	const slots = /* @__PURE__ */ new Map();
	const rumbleCalls = [];
	const ensureSlot = (index = 0) => {
		let slot = slots.get(index);
		if (!slot) {
			slot = {
				index,
				id: "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b12)",
				connected: true,
				mapping: "standard",
				axes: [
					0,
					0,
					0,
					0
				],
				buttons: Array.from({ length: 17 }, () => ({
					pressed: false,
					touched: false,
					value: 0
				}))
			};
			slots.set(index, slot);
		}
		return slot;
	};
	const backend = {
		id: "mock-gamepad",
		rumbleCalls,
		poll() {
			if (slots.size === 0) return [];
			const out = [];
			for (const [idx, pad] of slots) if (pad.connected) out[idx] = pad;
			return out;
		},
		rumble(gamepadIndex, options) {
			const slot = slots.get(gamepadIndex);
			if (!slot || !slot.connected) return false;
			rumbleCalls.push({
				gamepadIndex,
				durationMs: options.durationMs,
				strongMagnitude: options.strongMagnitude,
				weakMagnitude: options.weakMagnitude,
				startDelayMs: options.startDelayMs
			});
			return true;
		},
		connect(opts = {}) {
			const idx = opts.index ?? 0;
			const slot = ensureSlot(idx);
			slot.connected = true;
			if (opts.id !== void 0) slot.id = opts.id;
			if (opts.mapping !== void 0) slot.mapping = opts.mapping;
			return backend;
		},
		disconnect(index) {
			if (index === void 0) slots.clear();
			else slots.delete(index);
			return backend;
		},
		setStick(stick, x, y, index = 0) {
			const slot = ensureSlot(index);
			if (stick === "left") {
				slot.axes[0] = x;
				slot.axes[1] = y;
			} else {
				slot.axes[2] = x;
				slot.axes[3] = y;
			}
			return backend;
		},
		setAxes(axes, index = 0) {
			const slot = ensureSlot(index);
			slot.axes[0] = axes[0];
			slot.axes[1] = axes[1];
			slot.axes[2] = axes[2];
			slot.axes[3] = axes[3];
			return backend;
		},
		setButton(button, pressedOrValue, index = 0) {
			const slot = ensureSlot(index);
			while (slot.buttons.length <= button) slot.buttons.push({
				pressed: false,
				touched: false,
				value: 0
			});
			if (typeof pressedOrValue === "boolean") slot.buttons[button] = {
				pressed: pressedOrValue,
				touched: pressedOrValue,
				value: pressedOrValue ? 1 : 0
			};
			else {
				const v = Math.max(0, Math.min(1, pressedOrValue));
				slot.buttons[button] = {
					pressed: v >= .5,
					touched: v > 0,
					value: v
				};
			}
			return backend;
		},
		releaseAll(index = 0) {
			const slot = slots.get(index);
			if (!slot) return backend;
			slot.axes = [
				0,
				0,
				0,
				0
			];
			for (let i = 0; i < slot.buttons.length; i++) slot.buttons[i] = {
				pressed: false,
				touched: false,
				value: 0
			};
			return backend;
		}
	};
	return backend;
}
function resolveSceneViewportMetrics(scene) {
	const sc = scene;
	const cam = sc?.cameras?.main;
	const scale = sc?.scale;
	let dpr = 1;
	if (typeof cam?.dpr === "number" && Number.isFinite(cam.dpr) && cam.dpr > 0) dpr = cam.dpr;
	else if (typeof scale?.logicalWidth === "number" && scale.logicalWidth > 0 && typeof scale?.width === "number" && scale.width > 0) dpr = scale.width / scale.logicalWidth;
	else if (typeof sc?.dpr === "number" && Number.isFinite(sc.dpr) && sc.dpr > 0) dpr = sc.dpr;
	const width = typeof scale?.logicalWidth === "number" && scale.logicalWidth > 0 ? scale.logicalWidth : typeof scale?.width === "number" && scale.width > 0 ? Math.round(scale.width / dpr) : typeof cam?.width === "number" && cam.width > 0 ? Math.round(cam.width / dpr) : 1280;
	const height = typeof scale?.logicalHeight === "number" && scale.logicalHeight > 0 ? scale.logicalHeight : typeof scale?.height === "number" && scale.height > 0 ? Math.round(scale.height / dpr) : typeof cam?.height === "number" && cam.height > 0 ? Math.round(cam.height / dpr) : 720;
	return {
		dpr,
		width: Math.max(1, width),
		height: Math.max(1, height)
	};
}
/**
* Create the engine-level `GamepadPlugin` (`game.kernel.use(createGamepadPlugin(...))`).
* Bridges W3C / `SDL_Gamepad` controllers into `StageKernel.actions`, `StageKernel.activeInputDevice`,
* virtual pointer mouse/drag synthesis, `TooltipLayer`, `CursorLayer`, and D-pad spatial UI focus.
*/
function createGamepadPlugin(options = {}) {
	const id = options.id ?? "stage.gamepad";
	const backend = options.backend ?? createBrowserGamepadBackend();
	const deadzone = options.deadzone ?? .22;
	const triggerDeadzone = options.triggerDeadzone ?? .08;
	const buttonThreshold = options.buttonThreshold ?? .5;
	const stickDigitalThreshold = options.stickDigitalThreshold ?? .45;
	const virtualPointer = options.virtualPointer !== false;
	const pointerStick = options.pointerStick ?? "right";
	const baseSpeed = options.pointerBaseSpeed ?? 240;
	const boostSpeed = options.pointerBoostSpeed ?? 620;
	const accelRampSec = Math.max(.05, options.pointerAccelRampSec ?? .7);
	const primaryBtn = options.primaryPointerButton === void 0 ? GAMEPAD_BUTTON.RT : options.primaryPointerButton;
	const secondaryBtn = options.secondaryPointerButton === void 0 ? GAMEPAD_BUTTON.LT : options.secondaryPointerButton;
	const shiftBtn = options.shiftModifierButton === void 0 ? GAMEPAD_BUTTON.X : options.shiftModifierButton;
	const ctrlBtn = options.ctrlModifierButton ?? null;
	const altBtn = options.altModifierButton ?? null;
	const cancelOnB = options.cancelOnB ?? Boolean(options.surfaces);
	let mountedKernel = null;
	let unsubDeviceChange = null;
	let device = null;
	let leftStick = {
		x: 0,
		y: 0,
		magnitude: 0
	};
	let rightStick = {
		x: 0,
		y: 0,
		magnitude: 0
	};
	let triggers = {
		left: 0,
		right: 0
	};
	let vibrationEnabled = options.vibrationEnabled ?? true;
	let rumbleCount = 0;
	const cursor = {
		x: 640,
		y: 360,
		visible: false,
		isDown: false,
		button: 0,
		focusedId: null,
		focusedBounds: null
	};
	let cursorInitialized = false;
	let speedRampSec = 0;
	let primaryHeld = false;
	let secondaryHeld = false;
	const BUTTON_SLOT_COUNT = 17;
	const btnDown = new Array(BUTTON_SLOT_COUNT).fill(false);
	const btnValues = new Array(BUTTON_SLOT_COUNT).fill(0);
	const btnPressedSeq = new Array(BUTTON_SLOT_COUNT).fill(-1);
	const btnReleasedSeq = new Array(BUTTON_SLOT_COUNT).fill(-1);
	const tokenDown = /* @__PURE__ */ new Map();
	const tokenValues = /* @__PURE__ */ new Map();
	const tokenPressedSeq = /* @__PURE__ */ new Map();
	const tokenReleasedSeq = /* @__PURE__ */ new Map();
	const currentFrameSeq = () => mountedKernel?.game?.clock?.frameSeq ?? 0;
	const updateTokenEdge = (token, isNowDown, val, seq) => {
		const wasDown = tokenDown.get(token) ?? false;
		tokenDown.set(token, isNowDown);
		tokenValues.set(token, val);
		if (isNowDown && !wasDown) tokenPressedSeq.set(token, seq);
		else if (!isNowDown && wasDown) tokenReleasedSeq.set(token, seq);
	};
	const activeScene = () => mountedKernel?.game?.scene?.scenes?.[0] ?? null;
	const emitVirtualPointer = (kind, button) => {
		if (!mountedKernel) return;
		const sc = activeScene();
		const { dpr } = resolveSceneViewportMetrics(sc);
		mountedKernel.dispatchInput({
			kind,
			x: cursor.x * dpr,
			y: cursor.y * dpr,
			button,
			source: "gamepad",
			pointerType: "gamepad",
			shiftKey: shiftBtn !== null ? Boolean(btnDown[shiftBtn]) : false,
			ctrlKey: ctrlBtn !== null ? Boolean(btnDown[ctrlBtn]) : false,
			altKey: altBtn !== null ? Boolean(btnDown[altBtn]) : false
		});
		if (sc && kind === "pointermove" && cursor.visible && !cursor.isDown) sc._tooltipLayer?.setPointer(cursor.x, cursor.y, "gamepad");
	};
	const releaseVirtualPointers = () => {
		if (primaryHeld) {
			primaryHeld = false;
			cursor.isDown = false;
			emitVirtualPointer("pointerup", 0);
		}
		if (secondaryHeld) {
			secondaryHeld = false;
			cursor.isDown = false;
			emitVirtualPointer("pointerup", 2);
		}
		cursor.isDown = false;
	};
	const refreshHoveredFocusCandidate = () => {
		const getCandidates = options.focusCandidates;
		if (!getCandidates || !cursor.visible) return;
		const list = getCandidates();
		for (let i = 0; i < list.length; i++) {
			const c = list[i];
			const b = candidateBounds(c);
			if (b.width > 0 && b.height > 0 && cursor.x >= b.x && cursor.x <= b.x + b.width && cursor.y >= b.y && cursor.y <= b.y + b.height) {
				cursor.focusedId = c.id ?? null;
				cursor.focusedBounds = b;
				return;
			}
		}
		cursor.focusedId = null;
		cursor.focusedBounds = null;
	};
	const handleUnplugRelease = (seq) => {
		const prevDevice = device;
		releaseVirtualPointers();
		leftStick = {
			x: 0,
			y: 0,
			magnitude: 0
		};
		rightStick = {
			x: 0,
			y: 0,
			magnitude: 0
		};
		triggers = {
			left: 0,
			right: 0
		};
		speedRampSec = 0;
		for (let i = 0; i < BUTTON_SLOT_COUNT; i++) {
			if (btnDown[i]) {
				btnDown[i] = false;
				btnReleasedSeq[i] = seq;
			}
			btnValues[i] = 0;
		}
		for (const [tok, was] of tokenDown.entries()) {
			if (was) {
				tokenDown.set(tok, false);
				tokenReleasedSeq.set(tok, seq);
			}
			tokenValues.set(tok, 0);
		}
		cursor.visible = false;
		cursor.focusedId = null;
		cursor.focusedBounds = null;
		device = null;
		if (prevDevice) {
			options.onDisconnect?.(prevDevice);
			mountedKernel?.game?.events?.emit("gamepaddisconnected", prevDevice);
		}
	};
	const selectConnectedPad = (list) => {
		for (let i = 0; i < list.length; i++) {
			const g = list[i];
			if (g && g.connected !== false && g.buttons && g.buttons.length >= 10) return g;
		}
		return null;
	};
	const plugin = {
		id,
		get connected() {
			return device !== null;
		},
		get device() {
			return device;
		},
		get leftStick() {
			return leftStick;
		},
		get rightStick() {
			return rightStick;
		},
		get triggers() {
			return triggers;
		},
		get cursor() {
			return cursor;
		},
		get vibrationEnabled() {
			return vibrationEnabled;
		},
		setVibrationEnabled(enabled) {
			vibrationEnabled = Boolean(enabled);
			return plugin;
		},
		rumble(durationOrOptions) {
			if (!vibrationEnabled || !device || typeof backend.rumble !== "function") return false;
			const opts = typeof durationOrOptions === "number" ? { durationMs: durationOrOptions } : durationOrOptions ?? {};
			const ok = backend.rumble(device.index, {
				durationMs: Math.max(1, Math.round(opts.durationMs ?? 80)),
				strongMagnitude: Math.max(0, Math.min(1, opts.strongMagnitude ?? .65)),
				weakMagnitude: Math.max(0, Math.min(1, opts.weakMagnitude ?? .45)),
				startDelayMs: Math.max(0, Math.round(opts.startDelayMs ?? 0))
			});
			if (ok) rumbleCount++;
			return ok;
		},
		isButtonDown(button) {
			return Boolean(btnDown[button]);
		},
		justPressedButton(button) {
			const seq = btnPressedSeq[button];
			return seq !== void 0 && seq >= 0 && currentFrameSeq() <= seq;
		},
		justReleasedButton(button) {
			const seq = btnReleasedSeq[button];
			return seq !== void 0 && seq >= 0 && currentFrameSeq() <= seq;
		},
		buttonValue(button) {
			return btnValues[button] ?? 0;
		},
		isDown(token) {
			return tokenDown.get(token) ?? false;
		},
		justPressed(token) {
			const seq = tokenPressedSeq.get(token);
			return seq !== void 0 && currentFrameSeq() <= seq;
		},
		justReleased(token) {
			const seq = tokenReleasedSeq.get(token);
			return seq !== void 0 && currentFrameSeq() <= seq;
		},
		value(token) {
			return tokenValues.get(token) ?? 0;
		},
		snapCursorTo(target) {
			if (!target) {
				cursor.focusedId = null;
				cursor.focusedBounds = null;
				return false;
			}
			const { width, height } = resolveSceneViewportMetrics(activeScene());
			if ("width" in target || "height" in target || "w" in target || "h" in target) {
				const cand = target;
				const b = candidateBounds(cand);
				cursor.x = Math.max(0, Math.min(width, b.x + b.width * .5));
				cursor.y = Math.max(0, Math.min(height, b.y + b.height * .5));
				cursor.focusedId = cand.id ?? null;
				cursor.focusedBounds = b.width > 0 && b.height > 0 ? b : null;
			} else {
				cursor.x = Math.max(0, Math.min(width, target.x));
				cursor.y = Math.max(0, Math.min(height, target.y));
				cursor.focusedId = null;
				cursor.focusedBounds = null;
			}
			if (device) {
				cursor.visible = true;
				mountedKernel?.notifyInputDevice("gamepad", {
					gamepadId: device.id,
					gamepadProfile: device.profile
				});
			}
			emitVirtualPointer("pointermove", 0);
			return true;
		},
		moveFocus(dirX, dirY, explicitCandidates) {
			const candidates = explicitCandidates ?? (options.focusCandidates ? options.focusCandidates() : []);
			if (candidates.length === 0) return null;
			const match = findNextSpatialFocus(cursor, dirX, dirY, candidates);
			if (!match) return null;
			cursor.x = match.centerX;
			cursor.y = match.centerY;
			cursor.focusedId = match.candidate.id ?? null;
			cursor.focusedBounds = match.bounds;
			if (device) {
				cursor.visible = true;
				mountedKernel?.notifyInputDevice("gamepad", {
					gamepadId: device.id,
					gamepadProfile: device.profile
				});
			}
			emitVirtualPointer("pointermove", 0);
			return match;
		},
		setup(kernel) {
			mountedKernel = kernel;
			kernel.setGamepadSource(plugin);
			kernel.addInputProvider(plugin);
			unsubDeviceChange = kernel.onInputDeviceChange((next) => {
				if (next.device !== "gamepad" && cursor.visible) {
					releaseVirtualPointers();
					cursor.visible = false;
					cursor.focusedId = null;
					cursor.focusedBounds = null;
				}
			});
			return () => {
				unsubDeviceChange?.();
				unsubDeviceChange = null;
				if (kernel.gamepadSource === plugin) kernel.setGamepadSource(null);
				kernel.removeInputProvider(id);
				mountedKernel = null;
			};
		},
		poll(kernel, _simTimeMs, deltaMs) {
			const seq = kernel.game.clock.frameSeq;
			const rawPad = selectConnectedPad(backend.poll());
			if (!rawPad) {
				if (device !== null) handleUnplugRelease(seq);
				return;
			}
			const rawId = String(rawPad.id || "Standard Gamepad");
			const rawIndex = typeof rawPad.index === "number" ? rawPad.index : 0;
			if (!device || device.index !== rawIndex || device.id !== rawId) {
				const { width, height } = resolveSceneViewportMetrics(activeScene());
				if (!cursorInitialized) {
					cursor.x = width * .5;
					cursor.y = height * .5;
					cursorInitialized = true;
				}
				cursor.visible = false;
				device = {
					index: rawIndex,
					id: rawId,
					profile: detectGamepadGlyphProfile(rawId),
					mapping: rawPad.mapping || "standard"
				};
				options.onConnect?.(device);
				kernel.game.events.emit("gamepadconnected", device);
			}
			leftStick = applyRadialDeadzone(rawPad.axes[0] ?? 0, rawPad.axes[1] ?? 0, deadzone);
			rightStick = applyRadialDeadzone(rawPad.axes[2] ?? 0, rawPad.axes[3] ?? 0, deadzone);
			const ltNorm = normalizeTriggerValue(rawPad.buttons[GAMEPAD_BUTTON.LT], triggerDeadzone, buttonThreshold);
			const rtNorm = normalizeTriggerValue(rawPad.buttons[GAMEPAD_BUTTON.RT], triggerDeadzone, buttonThreshold);
			triggers = {
				left: ltNorm.value,
				right: rtNorm.value
			};
			let anyButtonActive = false;
			for (let i = 0; i < BUTTON_SLOT_COUNT; i++) {
				const norm = i === GAMEPAD_BUTTON.LT ? ltNorm : i === GAMEPAD_BUTTON.RT ? rtNorm : normalizeTriggerValue(rawPad.buttons[i], .05, buttonThreshold);
				const was = btnDown[i];
				btnDown[i] = norm.pressed;
				btnValues[i] = norm.value;
				if (norm.pressed) anyButtonActive = true;
				if (norm.pressed && !was) btnPressedSeq[i] = seq;
				else if (!norm.pressed && was) btnReleasedSeq[i] = seq;
				const tok = BUTTON_INDEX_TO_TOKEN[i];
				if (tok) updateTokenEdge(tok, norm.pressed, norm.value, seq);
			}
			const lsUp = Math.max(0, -leftStick.y);
			const lsDown = Math.max(0, leftStick.y);
			const lsLeft = Math.max(0, -leftStick.x);
			const lsRight = Math.max(0, leftStick.x);
			updateTokenEdge("PAD_LS_UP", lsUp >= stickDigitalThreshold, lsUp, seq);
			updateTokenEdge("PAD_LS_DOWN", lsDown >= stickDigitalThreshold, lsDown, seq);
			updateTokenEdge("PAD_LS_LEFT", lsLeft >= stickDigitalThreshold, lsLeft, seq);
			updateTokenEdge("PAD_LS_RIGHT", lsRight >= stickDigitalThreshold, lsRight, seq);
			const rsUp = Math.max(0, -rightStick.y);
			const rsDown = Math.max(0, rightStick.y);
			const rsLeft = Math.max(0, -rightStick.x);
			const rsRight = Math.max(0, rightStick.x);
			updateTokenEdge("PAD_RS_UP", rsUp >= stickDigitalThreshold, rsUp, seq);
			updateTokenEdge("PAD_RS_DOWN", rsDown >= stickDigitalThreshold, rsDown, seq);
			updateTokenEdge("PAD_RS_LEFT", rsLeft >= stickDigitalThreshold, rsLeft, seq);
			updateTokenEdge("PAD_RS_RIGHT", rsRight >= stickDigitalThreshold, rsRight, seq);
			const hasInput = anyButtonActive || leftStick.magnitude > 0 || rightStick.magnitude > 0;
			if (hasInput) kernel.notifyInputDevice("gamepad", {
				gamepadId: device.id,
				gamepadProfile: device.profile
			});
			if (cancelOnB && options.surfaces && plugin.justPressedButton(GAMEPAD_BUTTON.B)) {
				if (options.surfaces.hasEligibleCancel({
					inEditable: false,
					hasModifier: false
				})) options.surfaces.dispatchCancel({
					inEditable: false,
					hasModifier: false,
					repeat: false,
					event: null
				});
			}
			if (!virtualPointer) return;
			const { width, height } = resolveSceneViewportMetrics(activeScene());
			if (!cursorInitialized) {
				cursor.x = width * .5;
				cursor.y = height * .5;
				cursorInitialized = true;
			}
			const wasVisible = cursor.visible;
			if (hasInput && kernel.activeInputDevice === "gamepad") cursor.visible = true;
			if (!cursor.visible) return;
			const dtSec = Math.max(0, Math.min(.1, deltaMs / 1e3));
			const steerVec = pointerStick === "right" ? rightStick : pointerStick === "left" ? leftStick : {
				x: 0,
				y: 0,
				magnitude: 0
			};
			let moved = !wasVisible && cursor.visible;
			if (steerVec.magnitude > 0 && dtSec > 0) {
				speedRampSec += dtSec;
				const speed = baseSpeed + Math.min(1, speedRampSec / accelRampSec) * boostSpeed;
				const nextX = Math.max(0, Math.min(width, cursor.x + steerVec.x * speed * dtSec));
				const nextY = Math.max(0, Math.min(height, cursor.y + steerVec.y * speed * dtSec));
				if (nextX !== cursor.x || nextY !== cursor.y) {
					cursor.x = nextX;
					cursor.y = nextY;
					moved = true;
				}
			} else speedRampSec = 0;
			if (options.focusCandidates) {
				const dir = plugin.justPressedButton(GAMEPAD_BUTTON.UP) ? [0, -1] : plugin.justPressedButton(GAMEPAD_BUTTON.DOWN) ? [0, 1] : plugin.justPressedButton(GAMEPAD_BUTTON.LEFT) ? [-1, 0] : plugin.justPressedButton(GAMEPAD_BUTTON.RIGHT) ? [1, 0] : null;
				if (dir) {
					const cands = options.focusCandidates();
					if (cands.length > 0 && plugin.moveFocus(dir[0], dir[1], cands)) moved = false;
				}
			}
			if (moved) {
				refreshHoveredFocusCandidate();
				emitVirtualPointer("pointermove", primaryHeld ? 0 : 0);
			}
			if (primaryBtn !== null) {
				const nowPrimary = Boolean(btnDown[primaryBtn]);
				if (nowPrimary && !primaryHeld) {
					primaryHeld = true;
					cursor.isDown = true;
					cursor.button = 0;
					emitVirtualPointer("pointerdown", 0);
				} else if (!nowPrimary && primaryHeld) {
					primaryHeld = false;
					cursor.isDown = secondaryHeld;
					emitVirtualPointer("pointerup", 0);
				}
			}
			if (secondaryBtn !== null) {
				const nowSecondary = Boolean(btnDown[secondaryBtn]);
				if (nowSecondary && !secondaryHeld) {
					secondaryHeld = true;
					cursor.isDown = true;
					cursor.button = 2;
					emitVirtualPointer("pointerdown", 2);
				} else if (!nowSecondary && secondaryHeld) {
					secondaryHeld = false;
					cursor.isDown = primaryHeld;
					emitVirtualPointer("pointerup", 2);
				}
			}
		},
		digest() {
			return {
				connected: device !== null,
				profile: device?.profile ?? null,
				activeDevice: mountedKernel?.activeInputDevice ?? "keyboard-mouse",
				cursorVisible: cursor.visible,
				cursorX: Math.round(cursor.x),
				cursorY: Math.round(cursor.y),
				cursorDown: cursor.isDown,
				vibrationEnabled,
				rumbleCount
			};
		},
		dispose() {
			releaseVirtualPointers();
			unsubDeviceChange?.();
			unsubDeviceChange = null;
			backend.dispose?.();
		}
	};
	return plugin;
}
export { GAMEPAD_BUTTON, applyRadialDeadzone, createBrowserGamepadBackend, createGamepadPlugin, createMockGamepadBackend, findNextSpatialFocus, formatGamepadButtonPrompt, normalizeTriggerValue };

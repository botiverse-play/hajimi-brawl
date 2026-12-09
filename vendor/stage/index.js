import { _ as rgbToCss, a as EventEmitter, c as Scale, d as WEBGL, f as WEBGPU, g as parseColor, h as packColorAbgr, i as CANVAS, l as Scenes, m as createMatrix2D, n as BLACK_RGB, o as FilterMode, p as WHITE_RGB, r as BlendModes, s as HEX_MASK, t as AUTO, u as TintModes } from "./types-CXsCvp1p.js";
import { S as TextureSource, _ as SdfPanelBatcher, a as JsonCache, b as Texture, c as Scene, d as InputPlugin, f as KeyboardPlugin, g as MsdfIconBatcher, h as PixelAaBatcher, i as GameObjectFactory, l as SceneManager, m as RendererGl, n as Game, o as LoaderPlugin, p as Pointer, r as GameLoop, s as ScaleManager, t as EngineClock, u as createGame, v as CanvasTexture, x as TextureManager, y as Frame } from "./game-F5ojPpeI.js";
import { AnimationManager } from "./anims.js";
import { i as Camera, r as Renderer2D } from "./webgpu-registry-OBhbAGY3.js";
import { _ as TileSpriteObject, a as DisplayObject, c as ImageObject, d as NineSliceObject, f as PanelObject, g as TextObject, h as SpriteObject, i as DisplayList, l as InstancedBatchObject, m as ShapeBatchObject, n as Container, o as DrawStreamObject, p as RectangleObject, r as CustomPassObject, s as Graphics, t as BlitterObject, u as MsdfIconObject } from "./display-CGMOB_Cl.js";
import { a as normalizeGamepadBindingToken, i as formatGamepadTokenPrompt, n as StageKernel, r as detectGamepadGlyphProfile, t as ActionMap } from "./kernel-core-C0SbmLlA.js";
import { buildSceneDigest, sanitizeTrackToken } from "./trace.js";
import { computeFlexLayout, computeWrapLayout, resolvePadding } from "./flex.js";
import { Easings, TweenManager } from "./tween.js";
import { ScriptScheduler } from "./coroutine.js";
import { VirtualJoystick, clampJoystickOrigin, computeJoystickVector, isInJoystickZone, pullJoystickOrigin, quantizeJoystickDpad } from "./joystick.js";
import { SURFACE_BAND, computeSurfaceDomZ, createSurfaceTree, resolveSurfacePriority, surfacePriorityToDomZ } from "./surfaces.js";
import { TooltipLayer, computeTooltipPlacement, createFallbackTextMeasurer, mountTooltipLayer, wrapTooltipText } from "./tooltip.js";
import { CursorLayer, createBrowserCursorHostBackend, createHeadlessCursorHostBackend, mountCursorLayer } from "./cursor.js";
import { InteractionLayer, mixRgbColor, mountInteractionLayer, resolveButtonVisualTarget, resolveNodeLocalBox } from "./interaction.js";
// src/index.ts
const Stage2D = {
	AUTO: 0,
	CANVAS: 1,
	WEBGL: 2,
	WEBGPU: 3,
	BlendModes,
	TintModes,
	Scale,
	Scenes,
	Game,
	createGame,
	Scene,
	Textures: {
		FilterMode,
		Texture,
		CanvasTexture,
		Frame,
		TextureManager
	},
	Cameras: { Scene2D: { Camera } },
	GameObjects: {
		GameObject: DisplayObject,
		Image: ImageObject,
		Sprite: SpriteObject,
		MsdfIcon: MsdfIconObject,
		NineSlice: NineSliceObject,
		Panel: PanelObject,
		TileSprite: TileSpriteObject,
		Rectangle: RectangleObject,
		Text: TextObject,
		Graphics,
		Blitter: BlitterObject,
		InstancedBatch: InstancedBatchObject,
		ShapeBatch: ShapeBatchObject,
		Container,
		CustomPass: CustomPassObject
	},
	Loader: { LoaderPlugin },
	Display: { Canvas: { CanvasPool: { enableSmoothing() {} } } }
};
const Stage = Stage2D;
export { AUTO, ActionMap, AnimationManager, BLACK_RGB, BlendModes, BlitterObject, CANVAS, Camera, CanvasTexture, Container, CursorLayer, CustomPassObject, DisplayList, DisplayObject, DrawStreamObject, Easings, EngineClock, EventEmitter, FilterMode, Frame, Game, GameLoop, GameObjectFactory, Graphics, HEX_MASK, ImageObject, InputPlugin, InstancedBatchObject, InteractionLayer, JsonCache, KeyboardPlugin, LoaderPlugin, MsdfIconBatcher, MsdfIconObject, NineSliceObject, PanelObject, PixelAaBatcher, Pointer, RectangleObject, Renderer2D, RendererGl, SURFACE_BAND, Scale, ScaleManager, Scene, SceneManager, Scenes, ScriptScheduler, SdfPanelBatcher, ShapeBatchObject, SpriteObject, Stage, Stage as default, Stage2D, StageKernel, TextObject, Texture, TextureManager, TextureSource, TileSpriteObject, TintModes, TooltipLayer, TweenManager, VirtualJoystick, WEBGL, WEBGPU, WHITE_RGB, buildSceneDigest, clampJoystickOrigin, computeFlexLayout, computeJoystickVector, computeSurfaceDomZ, computeTooltipPlacement, computeWrapLayout, createBrowserCursorHostBackend, createFallbackTextMeasurer, createGame, createHeadlessCursorHostBackend, createMatrix2D, createSurfaceTree, detectGamepadGlyphProfile, formatGamepadTokenPrompt, isInJoystickZone, mixRgbColor, mountCursorLayer, mountInteractionLayer, mountTooltipLayer, normalizeGamepadBindingToken, packColorAbgr, parseColor, pullJoystickOrigin, quantizeJoystickDpad, resolveButtonVisualTarget, resolveNodeLocalBox, resolvePadding, resolveSurfacePriority, rgbToCss, sanitizeTrackToken, surfacePriorityToDomZ, wrapTooltipText };

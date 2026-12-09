import { Animator, CameraDirector3D, Entity, MeshRenderer, Script, SkinnedMeshRenderer } from "./entity.js";
import { computeSubtitleCues } from "./subtitles.js";
// src/agent.ts
/**
* @holtjs/stage/agent — Provider-Independent AI Agent Runtime, Live NPC Dialogue & MCP World-Tool Bridge
*
* Built strictly on `@holtjs/stage` public contracts (`./entity`, `./subtitles`) and structurally compatible
* 1:1 with `@botiverse/oar` (`https://github.com/botiverse/oar` `Session`, `Event`, `DeliverResult`, `HostTool`,
* `InputImage`, `serveMcpTools`) with **zero mandatory runtime dependencies**, **zero static `node:*` imports**,
* and **`0.0 kB` impact** on the 2D root barrel:
*
*   1. `AgentNpcController` & `AgentNpcScript`: Binds any `@botiverse/oar` `Session` (Claude Code, Codex, Grok,
*      Antigravity, Pi, Cursor, Kimi, DSH, OpenCode, Qwen, Qoder, or browser `createRemoteOarSession`) directly
*      to a 3D / 2.5D character `Entity` — streaming `text_delta` into live speech bubbles & `./subtitles` cues,
*      driving `Animator` state clips (`idle` / `think` / `work` / `talk` / `wave`) + procedural jaw/BlendShape
*      lip-sync (`mouthOpenWeight`), framing shots via `CameraDirector3D.overTheShoulder`, and supporting mid-turn
*      player steering/interruption (`session.deliver` / `steer` / `abort`).
*   2. `createStageWorldMcpTools`: Produces standard `@botiverse/oar` `HostTool[]` definitions for `serveMcpTools`
*      (`inspect_nearby_entities`, `perform_emote`, `look_at_target`, `move_character`, plus custom host actions)
*      so any local or cloud Agent runtime can perceive and act inside the live 3D world.
*   3. `createOarBridgeHost` / `createRemoteOarSession` / `createScriptedOarSession`: Browser-safe JSON wire bridge
*      between WebGPU browser clients and Node/Bun `@botiverse/oar` hosts, plus a zero-binary deterministic scripted
*      `Session` for unit tests and 60 FPS headless showcase videos.
*/
var AgentNpcController = class {
	session;
	entity;
	scene;
	displayName;
	_clips;
	_mouthMorphIdx;
	_talkBone;
	_charsPerSec;
	_onStateChange;
	_phase = "idle";
	_liveText = "";
	_liveMessageId = null;
	_reasoningPreview = "";
	_lastError = null;
	_mouthOpenWeight = 0;
	_speechClockSec = 0;
	_recentDeltaBoost = 0;
	_nextLocalMsgSeq = 1;
	_activeClipName = "";
	_targetWalkPos = null;
	_walkSpeed = 2.2;
	_messages = [];
	_activeTools = /* @__PURE__ */ new Map();
	_subtitles = [];
	_unsub = null;
	constructor(options) {
		this.session = options.session;
		this.entity = options.entity ?? null;
		this.scene = options.scene ?? options.entity?.scene ?? null;
		this.displayName = options.displayName ?? options.entity?.name ?? "Agent";
		this._clips = {
			idle: options.clips?.idle ?? "idle",
			thinking: options.clips?.thinking ?? "think",
			acting: options.clips?.acting ?? "work",
			speaking: options.clips?.speaking ?? "talk",
			greeting: options.clips?.greeting ?? "wave",
			crossFadeSec: options.clips?.crossFadeSec ?? .2
		};
		this._mouthMorphIdx = options.mouthMorphTargetIndex === void 0 ? 0 : options.mouthMorphTargetIndex;
		this._talkBone = options.talkBone ?? null;
		this._charsPerSec = Math.max(4, options.subtitleCharsPerSec ?? 13);
		this._onStateChange = options.onStateChange;
		this._unsub = this.session.events((ev) => this._handleOarEvent(ev));
	}
	get phase() {
		return this._phase;
	}
	get bubbleText() {
		if (this._liveText.length > 0) return this._liveText;
		if (this._phase === "acting" && this._activeTools.size > 0) {
			const first = this._activeTools.values().next().value;
			return `[${first.toolName ?? first.tool}]`;
		}
		if (this._phase === "thinking") return "...";
		for (let i = this._messages.length - 1; i >= 0; i--) if (this._messages[i].role === "assistant" && this._messages[i].text.length > 0) return this._messages[i].text;
		return "";
	}
	get mouthOpenWeight() {
		return this._mouthOpenWeight;
	}
	get messages() {
		return this._messages;
	}
	get activeTools() {
		return Array.from(this._activeTools.values());
	}
	get subtitles() {
		return this._subtitles;
	}
	getSnapshot() {
		return {
			displayName: this.displayName,
			phase: this._phase,
			bubbleText: this.bubbleText,
			reasoningPreview: this._reasoningPreview,
			activeTools: this.activeTools,
			messages: this._messages.slice(),
			subtitles: this._subtitles.slice(),
			mouthOpenWeight: this._mouthOpenWeight,
			lastError: this._lastError
		};
	}
	/** Set a world-space `[x, y, z]` walk destination smoothly advanced during `update(dt)`. */
	walkTo(target, speed = 2.2) {
		this._targetWalkPos = [
			target[0],
			target[1],
			target[2]
		];
		this._walkSpeed = Math.max(.2, speed);
	}
	/** Trigger an immediate emote clip on the entity's `Animator` (if present). */
	playEmote(clipName) {
		const anim = this.entity?.getComponent(Animator) ?? null;
		if (!anim) return false;
		anim.crossFadeTo(clipName, this._clips.crossFadeSec);
		this._activeClipName = clipName;
		return true;
	}
	/** Rotate `entity` on the horizontal `XZ` plane to face `targetPos` or `targetEntity`. */
	lookAt(target) {
		if (!this.entity) return;
		const myPos = this.entity.transform.getWorldPosition();
		const tp = target instanceof Entity ? target.transform.getWorldPosition() : target;
		const dx = tp[0] - myPos[0];
		const dz = tp[2] - myPos[2];
		if (Math.hypot(dx, dz) < 1e-4) return;
		const yaw = Math.atan2(dx, dz);
		this.entity.transform.setRotationEuler(0, yaw, 0);
	}
	/** Frame an over-the-shoulder dialogue camera shot between `playerEntity` and this Agent's `entity`. */
	beginDialogueCamera(playerEntity, director, options = {}) {
		if (!this.entity) return;
		this.lookAt(playerEntity);
		const shotId = `agent_chat_${this.entity.id}`;
		const otsShot = CameraDirector3D.overTheShoulder(shotId, this.entity, playerEntity, { ...options.letterboxAspect !== void 0 ? { letterboxAspect: options.letterboxAspect ?? void 0 } : {} });
		director.blendTo(otsShot, options.durationSec ?? .45, "easeInOutCubic");
	}
	/** Smoothly return `CameraDirector3D` back to gameplay follow camera. */
	endDialogueCamera(director, durationSec = .45) {
		director.releaseToGameplay(durationSec, "easeInOutCubic");
	}
	/**
	* Send a player chat line (and optional local reference images, e.g. a photo for stylized character creation!)
	* into the `@botiverse/oar` `Session`. Automatically uses `session.deliver` when available so mid-turn lines
	* steer or queue cleanly without throwing `busy` rejections.
	*/
	async say(text, options = {}) {
		const inputId = `msg_${this._nextLocalMsgSeq++}`;
		this._messages.push({
			id: inputId,
			role: "user",
			text,
			timestampMs: Date.now(),
			...options.images && options.images.length > 0 ? { images: options.images } : {},
			outcome: "completed"
		});
		this._lastError = null;
		this._emitChange();
		const origin = { kind: "user" };
		if (typeof this.session.deliver === "function") {
			const when = options.when ?? "now";
			const deliverOpts = when === "interrupt" ? {
				inputId,
				images: options.images,
				origin,
				when: "interrupt",
				maxWaitMs: options.maxWaitMs ?? 1500
			} : {
				inputId,
				images: options.images,
				origin,
				when
			};
			return this.session.deliver(text, deliverOpts);
		}
		if (this._phase === "idle" || this._phase === "error") {
			const res = await this.session.prompt(text, {
				inputId,
				images: options.images,
				origin
			});
			return res.kind === "accepted" ? {
				landed: "prompted",
				inputId,
				result: res
			} : {
				landed: "rejected",
				inputId,
				code: res.code,
				reason: res.reason
			};
		}
		if (typeof this.session.steer === "function") {
			const res = await this.session.steer(text, {
				inputId,
				images: options.images,
				origin
			});
			return res.kind === "accepted" ? {
				landed: "steered",
				inputId,
				result: res
			} : {
				landed: "rejected",
				inputId,
				code: res.code,
				reason: res.reason
			};
		}
		if (typeof this.session.queue === "function") {
			const res = await this.session.queue(text, {
				inputId,
				images: options.images,
				origin
			});
			return res.kind === "accepted" ? {
				landed: "queued",
				inputId,
				result: res
			} : {
				landed: "rejected",
				inputId,
				code: res.code,
				reason: res.reason
			};
		}
		const res = await this.session.prompt(text, {
			inputId,
			images: options.images,
			origin
		});
		return res.kind === "accepted" ? {
			landed: "prompted",
			inputId,
			result: res
		} : {
			landed: "rejected",
			inputId,
			code: res.code,
			reason: res.reason
		};
	}
	/** Interrupt / abort the currently running Agent turn (`session.abort()`). */
	async interrupt() {
		return this.session.abort();
	}
	/** Advance 60 FPS procedural lip-sync, `Animator` state clips, and smooth walk steering. */
	update(dt) {
		if (!(dt > 0)) return;
		if (this.entity && this._targetWalkPos) {
			const pos = this.entity.transform.position;
			const dx = this._targetWalkPos[0] - pos[0];
			const dy = this._targetWalkPos[1] - pos[1];
			const dz = this._targetWalkPos[2] - pos[2];
			const dist = Math.hypot(dx, dy, dz);
			const step = this._walkSpeed * dt;
			if (dist <= Math.max(.02, step)) {
				this.entity.transform.setPosition(this._targetWalkPos[0], this._targetWalkPos[1], this._targetWalkPos[2]);
				this._targetWalkPos = null;
			} else {
				const inv = step / dist;
				this.entity.transform.setPosition(pos[0] + dx * inv, pos[1] + dy * inv, pos[2] + dz * inv);
				if (Math.hypot(dx, dz) > 1e-4) this.entity.transform.setRotationEuler(0, Math.atan2(dx, dz), 0);
			}
		}
		this._recentDeltaBoost = Math.max(0, this._recentDeltaBoost - dt * 2.8);
		if (this._phase === "speaking" || this._recentDeltaBoost > .02) {
			this._speechClockSec += dt;
			const syllableWave = .5 + .32 * Math.sin(this._speechClockSec * 15.5) + .18 * Math.sin(this._speechClockSec * 24.3 + .9);
			const targetWeight = Math.min(1, Math.max(.08, syllableWave * Math.max(.45, this._recentDeltaBoost)));
			this._mouthOpenWeight += (targetWeight - this._mouthOpenWeight) * Math.min(1, dt * 18);
		} else {
			this._mouthOpenWeight += (0 - this._mouthOpenWeight) * Math.min(1, dt * 14);
			if (this._mouthOpenWeight < .002) this._mouthOpenWeight = 0;
		}
		if (this.entity) {
			if (this._mouthMorphIdx !== null && this._mouthMorphIdx >= 0) {
				const smr = this.entity.getComponent(SkinnedMeshRenderer);
				if (smr && smr.morphWeights.length > this._mouthMorphIdx) smr.morphWeights[this._mouthMorphIdx] = this._mouthOpenWeight;
				const mr = this.entity.getComponent(MeshRenderer);
				if (mr && mr.morphWeights.length > this._mouthMorphIdx) mr.morphWeights[this._mouthMorphIdx] = this._mouthOpenWeight;
			}
			if (this._talkBone) {
				const pitch = -this._mouthOpenWeight * .14;
				this._talkBone.transform.setRotationEuler(pitch, 0, 0);
			}
		}
	}
	_syncPhaseAnimation(nextPhase) {
		this._phase = nextPhase;
		const anim = this.entity?.getComponent(Animator) ?? null;
		if (!anim) return;
		const desired = this._targetWalkPos !== null ? "walk" : nextPhase === "speaking" ? this._clips.speaking : nextPhase === "acting" ? this._clips.acting : nextPhase === "thinking" ? this._clips.thinking : this._clips.idle;
		const hasClip = (name) => anim.clips.some((c) => c.name === name);
		const resolved = hasClip(desired) ? desired : hasClip(this._clips.idle) ? this._clips.idle : "";
		if (resolved && resolved !== this._activeClipName) {
			anim.crossFadeTo(resolved, this._clips.crossFadeSec);
			this._activeClipName = resolved;
		}
	}
	_rebuildLiveSubtitles() {
		const clean = this._liveText.trim();
		if (!clean) {
			this._subtitles = [];
			return;
		}
		const estDurationSec = Math.max(1.2, clean.length / this._charsPerSec);
		this._subtitles = computeSubtitleCues([{
			text: clean,
			startSec: 0,
			durationSec: estDurationSec
		}]);
	}
	_handleOarEvent(ev) {
		const isRoot = !Array.isArray(ev.agentPath) || ev.agentPath.length === 0;
		switch (ev.kind) {
			case "turn_started":
			case "turn_active":
				if (!isRoot) break;
				if (this._phase === "idle" || this._phase === "error") {
					this._liveText = "";
					this._liveMessageId = null;
					this._reasoningPreview = "";
					this._subtitles = [];
					this._syncPhaseAnimation("thinking");
					this._emitChange();
				}
				break;
			case "reasoning": {
				if (!isRoot) break;
				const c = ev.content;
				if (c && c.kind === "text" && typeof c.text === "string") this._reasoningPreview = (this._reasoningPreview + c.text).slice(-240);
				if (this._phase === "idle") this._syncPhaseAnimation("thinking");
				this._emitChange();
				break;
			}
			case "tool_call_started": {
				const tc = ev;
				this._activeTools.set(`${ev.agentPath.join("/")}:${tc.callId}`, {
					callId: tc.callId,
					tool: tc.tool,
					server: tc.server,
					toolName: tc.toolName,
					input: tc.input,
					startedAtMs: ev.receivedAt || Date.now()
				});
				if (this._phase !== "speaking") this._syncPhaseAnimation("acting");
				this._emitChange();
				break;
			}
			case "tool_call_ended": {
				const te = ev;
				this._activeTools.delete(`${ev.agentPath.join("/")}:${te.callId}`);
				if (this._activeTools.size === 0 && this._phase === "acting") this._syncPhaseAnimation(this._liveText.length > 0 ? "speaking" : "thinking");
				this._emitChange();
				break;
			}
			case "text_delta": {
				if (!isRoot) break;
				const td = ev;
				if (td.messageId && this._liveMessageId && td.messageId !== this._liveMessageId) this._finalizeStreamingMessage("completed");
				if (td.messageId) this._liveMessageId = td.messageId;
				this._liveText += td.text;
				this._recentDeltaBoost = 1;
				this._rebuildLiveSubtitles();
				this._syncPhaseAnimation("speaking");
				this.scene?.emitEvent("agent:text_delta", {
					entity: this.entity,
					displayName: this.displayName,
					delta: td.text,
					fullText: this._liveText
				});
				this._emitChange();
				break;
			}
			case "turn_ended": {
				if (!isRoot) break;
				const tend = ev;
				const outcomeKind = tend.outcome.kind;
				const structured = tend.outcome.kind === "completed" && "structuredOutput" in tend.outcome ? tend.outcome.structuredOutput : void 0;
				this._finalizeStreamingMessage(outcomeKind, structured);
				this._activeTools.clear();
				if (outcomeKind === "failed") {
					this._lastError = "message" in tend.outcome && typeof tend.outcome.message === "string" && tend.outcome.message || "Agent turn failed";
					this._syncPhaseAnimation("error");
				} else this._syncPhaseAnimation("idle");
				this.scene?.emitEvent("agent:turn_ended", {
					entity: this.entity,
					displayName: this.displayName,
					outcome: tend.outcome
				});
				this._emitChange();
				break;
			}
			case "control_rejected": {
				const rej = ev;
				this._lastError = `${rej.action} rejected (${rej.code}): ${rej.reason}`;
				this._emitChange();
				break;
			}
			case "exited": {
				const ex = ev;
				this._activeTools.clear();
				if (this._liveText.length > 0) this._finalizeStreamingMessage("aborted");
				if (ex.code !== 0 && ex.code !== null) {
					this._lastError = ex.reason ?? `Runtime exited with code ${ex.code}`;
					this._syncPhaseAnimation("error");
				} else this._syncPhaseAnimation("idle");
				this._emitChange();
				break;
			}
		}
	}
	_finalizeStreamingMessage(outcome, structuredOutput) {
		if (this._liveText.length === 0 && structuredOutput === void 0) return;
		this._messages.push({
			id: this._liveMessageId ?? `assistant_${this._nextLocalMsgSeq++}`,
			role: "assistant",
			text: this._liveText,
			timestampMs: Date.now(),
			...structuredOutput !== void 0 ? { structuredOutput } : {},
			outcome
		});
		this._liveText = "";
		this._liveMessageId = null;
	}
	_emitChange() {
		this._onStateChange?.(this.getSnapshot());
	}
	async dispose(disposeSession = false) {
		if (this._unsub) {
			this._unsub();
			this._unsub = null;
		}
		if (disposeSession && typeof this.session.dispose === "function") await this.session.dispose();
	}
};
function createAgentNpcController(options) {
	return new AgentNpcController(options);
}
/** ECS `Script` component wrapping `AgentNpcController` so `entity.addComponent(AgentNpcScript)` updates automatically every frame! */
var AgentNpcScript = class extends Script {
	controller = null;
	bindSession(session, options = {}) {
		if (this.controller) this.controller.dispose(false);
		this.controller = new AgentNpcController({
			...options,
			session,
			entity: this.entity,
			scene: options.scene ?? this.entity.scene
		});
		return this.controller;
	}
	onUpdate(dt) {
		this.controller?.update(dt);
	}
	onDestroy() {
		if (this.controller) {
			this.controller.dispose(false);
			this.controller = null;
		}
	}
};
/**
* Build an `@botiverse/oar` `HostTool[]` catalog for `serveMcpTools({ name: 'stage_world', tools })`,
* giving any OAR runtime (`claude`, `codex`, `grok`, `pi`, `antigravity`, `cursor`, `kimi`, ...) structured
* spatial perception and physical agency over its character & 3D scene!
*/
function createStageWorldMcpTools(options) {
	const { scene } = options;
	const ctrl = options.controller ?? null;
	const maxRadius = Math.max(1, options.maxInspectRadius ?? 25);
	const tools = [
		{
			name: "inspect_nearby_entities",
			description: "List active 3D entities in the scene sorted by distance from the agent character.",
			annotations: {
				readOnlyHint: true,
				idempotentHint: true
			},
			inputSchema: {
				type: "object",
				properties: {
					radius: {
						type: "number",
						description: `Search radius in meters (default ${maxRadius}).`
					},
					limit: {
						type: "integer",
						description: "Maximum entities to return (default 16)."
					}
				},
				additionalProperties: false
			},
			handler: (input) => {
				scene.updateWorldMatrices();
				const r = typeof input.radius === "number" && input.radius > 0 ? Math.min(200, input.radius) : maxRadius;
				const limit = typeof input.limit === "number" && input.limit > 0 ? Math.min(64, input.limit | 0) : 16;
				const origin = ctrl?.entity ? ctrl.entity.transform.getWorldPosition() : [
					0,
					0,
					0
				];
				const found = [];
				const visit = (ent) => {
					if (!ent.isActive || ent === ctrl?.entity) return;
					if (ent.name) {
						const wp = ent.transform.getWorldPosition();
						const d = Math.hypot(wp[0] - origin[0], wp[1] - origin[1], wp[2] - origin[2]);
						if (d <= r) found.push({
							name: ent.name,
							position: [
								+wp[0].toFixed(2),
								+wp[1].toFixed(2),
								+wp[2].toFixed(2)
							],
							distance: +d.toFixed(2)
						});
					}
					for (let i = 0; i < ent.children.length; i++) visit(ent.children[i]);
				};
				for (let i = 0; i < scene.rootEntities.length; i++) visit(scene.rootEntities[i]);
				found.sort((a, b) => a.distance - b.distance);
				return JSON.stringify({
					selfPosition: [
						+origin[0].toFixed(2),
						+origin[1].toFixed(2),
						+origin[2].toFixed(2)
					],
					nearbyCount: Math.min(limit, found.length),
					entities: found.slice(0, limit)
				});
			}
		},
		{
			name: "perform_emote",
			description: "Play a skeletal animation gesture on the agent character (e.g. wave, nod, happy, think, work).",
			annotations: { readOnlyHint: false },
			inputSchema: {
				type: "object",
				properties: { emote: {
					type: "string",
					description: "Animation clip name to play."
				} },
				required: ["emote"],
				additionalProperties: false
			},
			handler: (input) => {
				const emote = String(input.emote ?? "").trim();
				if (!emote) return {
					content: [{
						type: "text",
						text: "Missing emote name."
					}],
					isError: true
				};
				const played = ctrl ? ctrl.playEmote(emote) : false;
				scene.emitEvent("agent:emote", {
					entity: ctrl?.entity ?? null,
					emote,
					played
				});
				return JSON.stringify({
					ok: true,
					emote,
					animatorPlayed: played
				});
			}
		},
		{
			name: "look_at_target",
			description: "Turn the agent character to face a named entity or [x, y, z] coordinate.",
			annotations: { readOnlyHint: false },
			inputSchema: {
				type: "object",
				properties: {
					entityName: {
						type: "string",
						description: "Name of the target entity to look at."
					},
					position: {
						type: "array",
						items: { type: "number" },
						minItems: 3,
						maxItems: 3,
						description: "Explicit [x, y, z] target coordinate."
					}
				},
				additionalProperties: false
			},
			handler: (input) => {
				if (!ctrl?.entity) return {
					content: [{
						type: "text",
						text: "No 3D entity bound to controller."
					}],
					isError: true
				};
				if (typeof input.entityName === "string" && input.entityName.trim()) {
					let target = null;
					for (const r of scene.rootEntities) {
						if (r.name === input.entityName) {
							target = r;
							break;
						}
						const found = r.findByName(input.entityName);
						if (found) {
							target = found;
							break;
						}
					}
					if (!target) return {
						content: [{
							type: "text",
							text: `Entity "${input.entityName}" not found.`
						}],
						isError: true
					};
					ctrl.lookAt(target);
					return JSON.stringify({
						ok: true,
						facingEntity: target.name
					});
				}
				if (Array.isArray(input.position) && input.position.length === 3) {
					const pt = [
						Number(input.position[0]) || 0,
						Number(input.position[1]) || 0,
						Number(input.position[2]) || 0
					];
					ctrl.lookAt(pt);
					return JSON.stringify({
						ok: true,
						facingPosition: pt
					});
				}
				return {
					content: [{
						type: "text",
						text: "Provide entityName or position."
					}],
					isError: true
				};
			}
		},
		{
			name: "move_character",
			description: "Walk the agent character smoothly to a world [x, y, z] destination.",
			annotations: { readOnlyHint: false },
			inputSchema: {
				type: "object",
				properties: {
					x: { type: "number" },
					y: { type: "number" },
					z: { type: "number" },
					speed: {
						type: "number",
						description: "Walking speed in m/s (default 2.2)."
					}
				},
				required: ["x", "z"],
				additionalProperties: false
			},
			handler: (input) => {
				if (!ctrl?.entity) return {
					content: [{
						type: "text",
						text: "No 3D entity bound to controller."
					}],
					isError: true
				};
				const curY = ctrl.entity.transform.position[1];
				const dest = [
					Number(input.x) || 0,
					typeof input.y === "number" ? input.y : curY,
					Number(input.z) || 0
				];
				const speed = typeof input.speed === "number" && input.speed > 0 ? input.speed : 2.2;
				ctrl.walkTo(dest, speed);
				return JSON.stringify({
					ok: true,
					destination: dest,
					speed
				});
			}
		}
	];
	if (options.extraTools) for (const ext of options.extraTools) tools.push({
		name: ext.name,
		description: ext.description,
		inputSchema: ext.inputSchema,
		annotations: { readOnlyHint: Boolean(ext.readOnly) },
		handler: (args, { signal }) => ext.handler(args, {
			scene,
			controller: ctrl,
			signal
		})
	});
	return tools;
}
/**
* Attach a Node/Bun `@botiverse/oar` `Session` to any bidirectional string channel (WebSocket, IPC, `StageAppHost`),
* streaming every `OarEventLike` to browser WebGPU clients and executing `deliver` / `prompt` / `abort` commands.
*/
function createOarBridgeHost(session, sendFrame) {
	const unsub = session.events((event) => {
		sendFrame(JSON.stringify({
			type: "oar:event",
			event
		}));
	});
	return {
		async handleClientFrame(jsonLine) {
			const msg = JSON.parse(jsonLine);
			try {
				if (msg.type === "oar:deliver") {
					const val = typeof session.deliver === "function" ? await session.deliver(msg.input, msg.options) : {
						landed: "prompted",
						inputId: msg.options?.inputId ?? msg.callId,
						result: await session.prompt(msg.input, msg.options)
					};
					sendFrame(JSON.stringify({
						type: "oar:reply",
						callId: msg.callId,
						ok: true,
						value: val
					}));
				} else if (msg.type === "oar:prompt") {
					const val = await session.prompt(msg.input, msg.options);
					sendFrame(JSON.stringify({
						type: "oar:reply",
						callId: msg.callId,
						ok: true,
						value: val
					}));
				} else if (msg.type === "oar:abort") {
					const val = await session.abort();
					sendFrame(JSON.stringify({
						type: "oar:reply",
						callId: msg.callId,
						ok: true,
						value: val
					}));
				}
			} catch (err) {
				const message = err instanceof Error ? err.message : String(err);
				sendFrame(JSON.stringify({
					type: "oar:reply",
					callId: msg.callId,
					ok: false,
					error: message
				}));
			}
		},
		dispose() {
			unsub();
		}
	};
}
/** Browser-safe remote `OarSessionLike` client paired with `createOarBridgeHost` over WebSocket / MessagePort. */
function createRemoteOarSession(sendFrame) {
	const observers = /* @__PURE__ */ new Set();
	const pending = /* @__PURE__ */ new Map();
	let nextCall = 1;
	const rpc = (payload) => {
		const callId = `rpc_${nextCall++}`;
		return new Promise((resolve, reject) => {
			pending.set(callId, {
				resolve,
				reject
			});
			sendFrame(JSON.stringify({
				...payload,
				callId
			}));
		});
	};
	return {
		session: {
			prompt: (input, options) => rpc({
				type: "oar:prompt",
				input,
				options
			}),
			deliver: (input, options) => rpc({
				type: "oar:deliver",
				input,
				options
			}),
			abort: () => rpc({ type: "oar:abort" }),
			events(observer) {
				observers.add(observer);
				return () => {
					observers.delete(observer);
				};
			}
		},
		receiveServerFrame(jsonLine) {
			const msg = JSON.parse(jsonLine);
			if (msg.type === "oar:event") observers.forEach((fn) => fn(msg.event));
			else if (msg.type === "oar:reply") {
				const slot = pending.get(msg.callId);
				if (!slot) return;
				pending.delete(msg.callId);
				if (msg.ok) slot.resolve(msg.value);
				else slot.reject(new Error(msg.error));
			}
		}
	};
}
/**
* Deterministic zero-binary `OarSessionLike` implementation for offline unit tests, interactive sandboxes,
* and 60 FPS headless showcase videos — drives the exact same `Event` stream and `HostTool` handlers as `@botiverse/oar`.
*/
function createScriptedOarSession(options) {
	const sessionId = options.sessionId ?? "oar_scripted_session";
	const resolveToolMap = () => {
		const map = /* @__PURE__ */ new Map();
		const list = typeof options.tools === "function" ? options.tools() : options.tools ?? [];
		for (const t of list) map.set(t.name, t);
		return map;
	};
	const observers = /* @__PURE__ */ new Set();
	let seq = 0;
	let reqCounter = 1;
	let callCounter = 1;
	let activeAbort = null;
	const queuedInputs = [];
	const emit = (body) => {
		const ev = {
			...body,
			sessionId,
			agentPath: [],
			seq: seq++,
			receivedAt: Date.now()
		};
		observers.forEach((fn) => fn(ev));
	};
	const runTurn = async (input, opts) => {
		const requestId = `req_${reqCounter++}`;
		const ac = new AbortController();
		activeAbort = ac;
		emit({
			kind: "turn_started",
			requestId,
			input
		});
		emit({
			kind: "turn_active",
			inputId: opts?.inputId
		});
		try {
			const toolMap = resolveToolMap();
			const structuredOutput = await options.onTurn({
				input,
				options: opts,
				tools: toolMap,
				signal: ac.signal,
				emitReasoning(text) {
					if (!ac.signal.aborted) emit({
						kind: "reasoning",
						content: {
							kind: "text",
							text
						}
					});
				},
				emitText(delta, messageId) {
					if (!ac.signal.aborted) emit({
						kind: "text_delta",
						text: delta,
						...messageId ? { messageId } : {}
					});
				},
				async callTool(name, args) {
					const callId = `tool_${callCounter++}`;
					emit({
						kind: "tool_call_started",
						callId,
						tool: name,
						toolName: name,
						input: JSON.stringify(args)
					});
					const tool = toolMap.get(name);
					if (!tool) {
						emit({
							kind: "tool_call_ended",
							callId,
							result: "failed"
						});
						return {
							content: [{
								type: "text",
								text: `Unknown tool: ${name}`
							}],
							isError: true
						};
					}
					try {
						const res = await tool.handler(args, { signal: ac.signal });
						const failed = typeof res === "object" && res !== null && "isError" in res && Boolean(res.isError);
						emit({
							kind: "tool_call_ended",
							callId,
							result: failed ? "failed" : "ok"
						});
						return res;
					} catch (err) {
						emit({
							kind: "tool_call_ended",
							callId,
							result: "failed"
						});
						throw err;
					}
				}
			});
			if (ac.signal.aborted) emit({
				kind: "turn_ended",
				outcome: { kind: "aborted" },
				inputId: opts?.inputId
			});
			else emit({
				kind: "turn_ended",
				outcome: structuredOutput !== void 0 ? {
					kind: "completed",
					structuredOutput
				} : { kind: "completed" },
				inputId: opts?.inputId
			});
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			emit({
				kind: "turn_ended",
				outcome: ac.signal.aborted ? { kind: "aborted" } : {
					kind: "failed",
					message: msg
				},
				inputId: opts?.inputId
			});
		} finally {
			if (activeAbort === ac) activeAbort = null;
			if (queuedInputs.length > 0) {
				const next = queuedInputs.shift();
				runTurn(next.input, {
					...next.opts,
					inputId: next.inputId
				});
			}
		}
	};
	const session = {
		id: sessionId,
		async prompt(input, opts) {
			const requestId = `req_${reqCounter++}`;
			if (activeAbort) {
				emit({
					kind: "control_rejected",
					requestId,
					action: "prompt",
					code: "busy",
					reason: "Turn already active"
				});
				return {
					kind: "rejected",
					seq: seq - 1,
					requestId,
					code: "busy",
					reason: "Turn already active"
				};
			}
			const openSeq = seq;
			runTurn(input, opts);
			return {
				kind: "accepted",
				seq: openSeq,
				requestId
			};
		},
		async deliver(input, opts) {
			const inputId = opts?.inputId ?? `in_${reqCounter++}`;
			if (!activeAbort) {
				const res = await session.prompt(input, {
					...opts,
					inputId
				});
				return res.kind === "accepted" ? {
					landed: "prompted",
					inputId,
					result: res
				} : {
					landed: "rejected",
					inputId,
					code: res.code,
					reason: res.reason
				};
			}
			if (opts?.when === "interrupt") activeAbort.abort();
			const requestId = `req_${reqCounter++}`;
			queuedInputs.push({
				input,
				opts,
				inputId
			});
			return {
				landed: "queued",
				inputId,
				result: {
					kind: "accepted",
					seq,
					requestId
				}
			};
		},
		async abort() {
			const requestId = `req_${reqCounter++}`;
			if (!activeAbort) return {
				kind: "rejected",
				seq,
				requestId,
				code: "no_active_turn",
				reason: "No active turn"
			};
			activeAbort.abort();
			return {
				kind: "accepted",
				seq,
				requestId
			};
		},
		events(observer) {
			observers.add(observer);
			return () => {
				observers.delete(observer);
			};
		},
		async dispose() {
			if (activeAbort) activeAbort.abort();
			queuedInputs.length = 0;
			emit({
				kind: "exited",
				code: 0
			});
		}
	};
	return session;
}
export { AgentNpcController, AgentNpcScript, createAgentNpcController, createOarBridgeHost, createRemoteOarSession, createScriptedOarSession, createStageWorldMcpTools };

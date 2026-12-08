import { html, LitElement, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import {
  getFrontierXPlayerPattern,
  isFrontierXPaletteId,
  isFrontierXPatternId,
} from "../../core/assets/FrontierXAssets";
import {
  PATTERN_KEY,
  USER_SETTINGS_CHANGED_EVENT,
} from "../../core/game/UserSettings";
import { PlayerPattern, PlayerSkin } from "../../core/Schemas";
import { getPlayerCosmetics } from "../Cosmetics";
import { loadAvatarConfig } from "../graphics/engine/AvatarSystem";
import { FRONTIERX_LOADOUT_CHANGED_EVENT } from "./AvatarCustomizer";
import { generatePreviewDataUrl } from "./PatternPreview";

// Fills its positioned parent with the local player selected cosmetic so the
// identity bar reads like their territory in game. Store skins win over store
// patterns, and when neither is equipped the selected built in FrontierX
// territory pattern provides a cohesive Aegis Command backdrop.
@customElement("cosmetic-background")
export class CosmeticBackground extends LitElement {
  @state() private pattern: PlayerPattern | null = null;
  @state() private skin: PlayerSkin | null = null;
  @state() private frontierXPattern: PlayerPattern | null = null;
  private abort: AbortController | null = null;
  private loadGen = 0;

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    this.abort = new AbortController();
    window.addEventListener(
      `${USER_SETTINGS_CHANGED_EVENT}:${PATTERN_KEY}`,
      () => void this.load(),
      { signal: this.abort.signal },
    );
    window.addEventListener(
      FRONTIERX_LOADOUT_CHANGED_EVENT,
      () => this.syncFrontierXPattern(),
      { signal: this.abort.signal },
    );
    this.syncFrontierXPattern();
    void this.load();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.abort?.abort();
    this.abort = null;
  }

  private syncFrontierXPattern() {
    const config = loadAvatarConfig();
    if (isFrontierXPatternId(config.patternId)) {
      const paletteId = isFrontierXPaletteId(config.paletteId)
        ? config.paletteId
        : undefined;
      this.frontierXPattern = getFrontierXPlayerPattern(
        config.patternId,
        paletteId,
      );
    } else {
      this.frontierXPattern = null;
    }
  }

  private async load() {
    const gen = ++this.loadGen;
    const c = await getPlayerCosmetics();
    if (gen !== this.loadGen || !this.isConnected) return;
    this.pattern = c.pattern ?? null;
    this.skin = c.skin ?? null;
  }

  render() {
    if (this.skin) {
      return html`<div
        class="w-full h-full pointer-events-none"
        style="background-image:url('${this.skin
          .url}');background-size:cover;background-position:center"
      ></div>`;
    }
    const activePattern = this.pattern ?? this.frontierXPattern;
    if (activePattern) {
      const url = generatePreviewDataUrl(activePattern);
      if (!url) return nothing;
      const opacityClass = this.pattern ? "opacity-100" : "opacity-35";
      return html`<div
        class="w-full h-full pointer-events-none [image-rendering:pixelated] ${opacityClass}"
        style="background-image:url('${url}');background-repeat:repeat;background-size:auto 100%"
      ></div>`;
    }
    return nothing;
  }
}

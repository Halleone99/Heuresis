import { activeWallpaper, PageWallpaper } from "./PageWallpaper";
import { useDialogEscape } from "../hooks/useDialogEscape";
import { useUnsavedGuard } from "../hooks/useUnsavedGuard";
import { useTopicBrowserOptions } from "../lib/topicBrowserPrefs";
import { ImagePlus, RotateCcw, Trash2, X, ChevronDown, Check, Volume2 } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type MouseEvent, type DragEvent, type ReactNode } from "react";
import { DEFAULT_BACKGROUND_SETTINGS, PAGE_BACKGROUND_CHOICES, type BackgroundPageKey, type BackgroundSettings } from "../hooks/useHeuresisBackground";
import { dimPercent, dimToLegacySettings } from "../lib/backgroundDim";
import { BACKGROUND_PRESETS, createBackgroundPresetImage, presetSwatch, type BackgroundPreset } from "../lib/backgroundPresets";
import type { Collection, PackWithType } from "../lib/heuresis";
import { DESIGNS, OFFERED_DESIGNS, PALETTES, SIDEBAR_STYLES, designTheme, useAppearance, type DesignPreference, type Look, type PalettePreference } from "../lib/theme";
import SectionIcon, { iconFamily, type SectionIconId } from "./SectionIcon";
import { useOverviewStyle } from "../lib/overviewStyle";
import { DAILY_STAGES, dailyStudyTargets, readDailyStudy, saveDailyStudy, updateStudyShare } from "../lib/dailyStudy";
import {
  availableSpeechVoices, readAutoPronunciation, readPreferredVoice, russianNeuralSpeechAvailable, speakReviewText,
  stopReviewAudio, writeAutoPronunciation, writePreferredVoice,
} from "../lib/reviewAudio";
import SortingSettings from "./SortingSettings";
import { SegmentedChoice } from "./SegmentedChoice";
import { useStudyMode, writeStudyMode } from "../lib/studyMode";
import { useNotesVersion, writeNotesVersion, type NotesVersion } from "../lib/notesVersion";
import { useQuotesVersion, writeQuotesVersion, type QuotesVersion } from "../lib/quotesVersion";
import CardColoursEditor from "./CardColoursEditor";
import StructureSettings from "./StructureSettings";
import { BUILD_COMMIT, buildPlatform } from "../lib/buildInfo";
import { CAPTURE_OPTIONS, useCaptureOptions, writeCaptureOptions } from "../lib/quickCapturePrefs";
import PolysemySettings from "./polysemy/PolysemySettings";
import { POLYSEMY_DESIGNS, isFillingDesign, usePolysemyDesign, usePolysemyFillAids, writePolysemyFillAids } from "../lib/polysemy/design";

type BackgroundApi = {
  imageUrl: string | null;
  hasImage: boolean;
  settings: BackgroundSettings;
  loading: boolean;
  syncing: boolean;
  syncError: string;
  updateSettings: (patch: Partial<BackgroundSettings>) => void;
  chooseImage: (file: File) => Promise<void>;
  removeImage: () => Promise<void>;
};

/** Five sections. Versions is a sixth, temporary one: it holds the choices that are still open
    (an old and a new version of a page, Refined, Neutral) and goes once each is decided. */
const SETTINGS_SECTIONS = [
  { id: "appearance", label: "Appearance" },
  { id: "study", label: "Study" },
  { id: "capture", label: "Capture" },
  { id: "audio", label: "Audio" },
  { id: "cards", label: "Cards" },
  { id: "versions", label: "Versions" },
] as const;

type Tab = (typeof SETTINGS_SECTIONS)[number]["id"];
/** Where the ten former tabs went, so Settings reopens on the same subject. */
const FORMER_TABS: Record<string, Tab> = { backgrounds: "appearance", sorting: "cards", notes: "versions", quotes: "versions", polysemy: "versions" };
type Props = {
  userId: string;
  backgrounds: Record<BackgroundPageKey, BackgroundApi>;
  packs: PackWithType[];
  collections: Collection[];
  onDataChanged: () => Promise<void> | void;
  onClose: () => void;
};

/** How the New look describes its three designs. */
const NEW_DESIGN_DETAIL: Record<string, string> = { classic: "Light, slate and white", nocturne: "Dark throughout", ledger: "Brown paper, ruled" };

/** One setting: its name, an optional line of help, and its control on the right. */
function Row({ label, help, children }: { label: string; help?: ReactNode; children?: ReactNode }) {
  return <div className="settings-row">
    <div className="settings-row-label"><strong>{label}</strong>{help ? <span>{help}</span> : null}</div>
    {children}
  </div>;
}

/** On or off. The whole row is the switch. */
function SwitchRow({ label, help, checked, disabled = false, onChange }: {
  label: string; help?: ReactNode; checked: boolean; disabled?: boolean; onChange: (next: boolean) => void;
}) {
  return <button type="button" className="settings-row settings-switch-row" role="switch" aria-checked={checked} disabled={disabled}
    onClick={() => onChange(!checked)}>
    <span className="settings-row-label"><strong>{label}</strong>{help ? <span>{help}</span> : null}</span>
    <span className="settings-switch" aria-hidden="true"><i /></span>
  </button>;
}

/** A choice shown as one row with its current value; the options open underneath. */
function OpenRow({ label, value, open, onToggle, children }: {
  label: string; value?: string; open: boolean; onToggle: () => void; children: ReactNode;
}) {
  const id = useId();
  return <div className="settings-open" data-open={open || undefined}>
    <button type="button" className="settings-row settings-open-row" aria-expanded={open} aria-controls={id} onClick={onToggle}>
      <span className="settings-row-label"><strong>{label}</strong></span>
      {value ? <span className="settings-row-value">{value}</span> : null}
      <ChevronDown size={16} aria-hidden="true" />
    </button>
    {open ? <div className="settings-open-body" id={id}>{children}</div> : null}
  </div>;
}

const PREVIEW_GROUPS: SectionIconId[][] = [["overview"], ["study", "polysemy", "mistakes"], ["reading"]];

/** Appearance as it was before 2026-12-31: every design, sidebar, colour theme, mode and Overview layout. */
function BeforeAppearance() {
  const { mode, palette, design, sidebarStyle, chooseMode, choosePalette, chooseDesign, chooseSidebarStyle } = useAppearance();
  const { style: overviewStyle, chooseStyle: chooseOverviewStyle } = useOverviewStyle();
  const ownColours = designTheme(design);
  const designLabel = DESIGNS.find((option) => option.id === design)?.label ?? "This design";

  return <section className="appearance-settings" aria-label="Appearance preferences">
    <div className="appearance-designs">
      <h3>Interface design</h3>
      <div className="appearance-design-options is-four" role="group" aria-label="Design style">
        {DESIGNS.map((option) => <button key={option.id} className="appearance-palette appearance-design" type="button"
          aria-label={option.label} aria-describedby={"design-detail-" + option.id} aria-pressed={design === option.id} onClick={() => chooseDesign(option.id)}>
          <span className="appearance-design-preview" data-design-preview={option.id}
            data-palette-preview={designTheme(option.id) ? undefined : palette} aria-hidden="true">
            <span className="design-preview-header"><i /><b /><b /></span>
            <span className="design-preview-rail"><i /><i /><i /></span>
            <span className="design-preview-content"><strong>Study</strong><span className="design-preview-activity"><i /><i /><i /></span><span className="design-preview-collections"><i /><i /></span></span>
          </span>
          <strong>{option.label}{design === option.id ? <Check size={14} aria-hidden="true" /> : null}</strong>
          <span className="appearance-palette-detail" id={"design-detail-" + option.id}>{option.detail}</span>
        </button>)}
      </div>
    </div>
    <div className="appearance-designs appearance-sidebar-styles">
      <h3>Sidebar</h3>
      {ownColours ? <p className="appearance-sidebar-note">{designLabel} draws its own sidebar. Choose Classic or Refined to use one of these sidebar styles.</p> : null}
      <div className="appearance-design-options appearance-sidebar-options" role="group" aria-label="Sidebar style" hidden={Boolean(ownColours)}>
        {SIDEBAR_STYLES.map((option) => <button key={option.id} className="appearance-palette appearance-design" type="button"
          aria-label={option.label} aria-describedby={"sidebar-detail-" + option.id} aria-pressed={sidebarStyle === option.id} onClick={() => chooseSidebarStyle(option.id)}>
          <span className="sidebar-style-preview" data-sidebar-preview={option.id} aria-hidden="true">
            {PREVIEW_GROUPS.map((group, index) => <span key={index} className="sidebar-preview-group">
              <span className="sidebar-preview-head" />
              {group.map((id) => <span key={id} className={id === "study" ? "sidebar-preview-item is-active" : "sidebar-preview-item"}>
                <SectionIcon id={id} family={iconFamily(option.id)} size={11} /><b />
              </span>)}
            </span>)}
          </span>
          <strong>{option.label}{sidebarStyle === option.id ? <Check size={14} aria-hidden="true" /> : null}</strong>
          <span className="appearance-palette-detail" id={"sidebar-detail-" + option.id}>{option.detail}</span>
        </button>)}
      </div>
    </div>
    {ownColours ? <div className="settings-theme-head appearance-own-colours">
      <h3>Colour theme</h3>
      <p>{designLabel} has its own colours and is always {ownColours.mode}. Choose Classic or Refined to pick a colour theme.</p>
    </div> : <>
      <div className="settings-theme-head">
        <h3>Colour theme</h3>
        <SegmentedChoice label="Colour mode" className="appearance-mode" value={mode} onChange={chooseMode}
          options={[{ value: "system", label: "Auto" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} />
      </div>
      <div className="appearance-palettes" role="group" aria-label="Theme">
        {PALETTES.map((option) => <button key={option.id} className="appearance-palette" type="button"
          aria-label={option.label} aria-pressed={palette === option.id} onClick={() => choosePalette(option.id)}>
          <span className="appearance-palette-swatch" data-palette-preview={option.id} aria-hidden="true">
            <span className="appearance-palette-chrome" />
            <span className="appearance-palette-card"><i>Aa</i><b /><em /><span /></span>
          </span>
          <strong>{option.label}{palette === option.id ? <Check size={14} aria-hidden="true" /> : null}</strong>
          <span className="appearance-palette-detail">{option.detail}</span>
        </button>)}
      </div>
    </>}
    <div className="settings-row">
      <div className="settings-row-label"><strong>Overview layout</strong></div>
      <SegmentedChoice label="Overview layout" className="appearance-mode" value={overviewStyle} onChange={chooseOverviewStyle}
        options={[{ value: "serif", label: "Serif" }, { value: "panel", label: "Panel" }]} />
    </div>
    <details className="settings-disclosure">
      <summary>Card colours <ChevronDown size={16} aria-hidden="true" /></summary>
      <CardColoursEditor embedded />
    </details>
  </section>;
}

function AppearanceSettings({ backgrounds }: { backgrounds: Props["backgrounds"] }) {
  const { palette, design, follow, look, chooseDesign, chooseFollow, chooseLook } = useAppearance();
  const [open, setOpen] = useState<"design" | "background" | "cards" | "">("design");
  const toggle = (id: typeof open) => setOpen((current) => current === id ? "" : id);
  // Refined is Classic with larger headings (Settings → Versions): here it reads as Classic.
  const shown: DesignPreference = design === "refined" ? "classic" : design;
  const day = shown === "ledger" ? "Ledger" : "Classic";

  return <section className="settings-rows" aria-label="Appearance preferences">
    <Row label="Look" help={look === "before" ? "Heuresis as it was, with every style choice" : "Three designs, one title and one main button on every page"}>
      <SegmentedChoice<Look> label="Look" className="appearance-mode" value={look} onChange={chooseLook}
        options={[{ value: "before", label: "Before" }, { value: "finished", label: "New" }]} />
    </Row>
    {look === "before" ? <div className="settings-before"><BeforeAppearance /></div> : <>
      <OpenRow label="Design" value={DESIGNS.find((option) => option.id === shown)?.label} open={open === "design"} onToggle={() => toggle("design")}>
        <div className="appearance-design-options" role="group" aria-label="Design">
          {OFFERED_DESIGNS.map((option) => <button key={option.id} className="appearance-palette appearance-design" type="button"
            aria-label={option.label} aria-describedby={"design-detail-" + option.id} aria-pressed={shown === option.id}
            onClick={() => chooseDesign(option.id === "classic" && design === "refined" ? "refined" : option.id)}>
            <span className="appearance-design-preview" data-design-preview={option.id}
              data-palette-preview={designTheme(option.id) ? undefined : palette} aria-hidden="true">
              <span className="design-preview-header"><i /><b /><b /></span>
              <span className="design-preview-rail"><i /><i /><i /></span>
              <span className="design-preview-content"><strong>Study</strong><span className="design-preview-activity"><i /><i /><i /></span><span className="design-preview-collections"><i /><i /></span></span>
            </span>
            <strong>{option.label}{shown === option.id ? <Check size={14} aria-hidden="true" /> : null}</strong>
            <span className="appearance-palette-detail" id={"design-detail-" + option.id}>{NEW_DESIGN_DETAIL[option.id]}</span>
          </button>)}
        </div>
      </OpenRow>
      <SwitchRow label="Follow the system" help={day + " by day, Nocturne at night"} checked={follow} onChange={chooseFollow} />
    </>}
    <OpenRow label="Background" value={backgrounds.heuresis.hasImage ? "Image" : "None"} open={open === "background"} onToggle={() => toggle("background")}>
      <BackgroundSettingsPanel backgrounds={backgrounds} />
    </OpenRow>
    {look === "before" ? null : <OpenRow label="Card colours" open={open === "cards"} onToggle={() => toggle("cards")}>
      <CardColoursEditor embedded />
    </OpenRow>}
  </section>;
}

function backgroundError(error: unknown, fallback: string) {
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
    return error.message;
  }
  return fallback;
}

function BackgroundSettingsPanel({ backgrounds }: { backgrounds: Props["backgrounds"] }) {
  const [selectedPage, setSelectedPage] = useState<BackgroundPageKey>("heuresis");
  const background = backgrounds[selectedPage];
  const fileRef = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [applyingPreset, setApplyingPreset] = useState<string | null>(null);
  const busy = background.loading || background.syncing || Boolean(applyingPreset);

  async function remove() {
    setNotice(""); setError("");
    try { await background.removeImage(); setNotice("Background removed."); }
    catch (error) { setError(backgroundError(error, "Could not remove the image.")); }
  }

  async function choose(file: File | undefined) {
    if (!file || busy) return;
    setNotice(""); setError("");
    try { await background.chooseImage(file); setNotice("Background saved to your Heuresis account."); }
    catch (error) { setError(backgroundError(error, "Could not save the background.")); }
    finally { if (fileRef.current) fileRef.current.value = ""; }
  }

  const selectedLabel = PAGE_BACKGROUND_CHOICES.find((choice) => choice.key === selectedPage)?.label ?? "This page";
  const studyWallpaper = selectedPage === "heuresis-new-cards" && activeWallpaper(backgrounds["heuresis-study"]);
  const fallback = studyWallpaper || (selectedPage !== "heuresis" ? activeWallpaper(backgrounds.heuresis) : undefined);
  const fallbackLabel = studyWallpaper ? "Study" : "All pages";
  const customWallpaper = activeWallpaper(background);
  const shownWallpaper = customWallpaper ?? fallback;
  const dim = dimPercent(background.settings.opacity, background.settings.veil);
  const looks = [
    { label: "Natural", dim: 20, blur: 0 },
    { label: "Balanced", dim: 40, blur: 0 },
    { label: "Soft", dim: 55, blur: 3 },
    { label: "Dreamy", dim: 70, blur: 7 },
  ] as const;
  async function usePreset(preset: BackgroundPreset) {
    setApplyingPreset(preset.id); setNotice(""); setError("");
    try {
      await background.chooseImage(await createBackgroundPresetImage(preset));
      setNotice(preset.label + " saved for " + selectedLabel + ".");
    } catch (error) {
      setError(backgroundError(error, "Could not save this atmosphere."));
    } finally { setApplyingPreset(null); }
  }
  function dropImage(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    void choose(event.dataTransfer.files?.[0]);
  }

  function setFocal(event: MouseEvent<HTMLButtonElement>) {
    if (!customWallpaper || busy) return;
    const choices = ["top", "center", "bottom"] as const;
    if (!event.detail) {
      const index = choices.indexOf(background.settings.position);
      background.updateSettings({ position: choices[(index + 1) % choices.length] });
      return;
    }
    const box = event.currentTarget.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (event.clientY - box.top) / Math.max(box.height, 1)));
    background.updateSettings({ position: fraction < 1 / 3 ? "top" : fraction > 2 / 3 ? "bottom" : "center" });
  }

  return <section className="pb-studio" aria-label="Page backgrounds">
      <div className="pb-toolbar">
        <div className="pb-page-picker">
          <label htmlFor="pb-page-select">Page</label>
          <select id="pb-page-select" value={selectedPage} disabled={background.syncing || Boolean(applyingPreset)} onChange={(event) => {
            setSelectedPage(event.target.value as BackgroundPageKey); setNotice(""); setError("");
          }}>
            {PAGE_BACKGROUND_CHOICES.map((choice) => <option key={choice.key} value={choice.key}>
              {choice.label}{backgrounds[choice.key].hasImage && choice.key !== "heuresis" ? " • customised" : ""}
            </option>)}
          </select>
          <span className="pb-page-status">
            {background.loading ? "Loading…" : customWallpaper
              ? selectedPage === "heuresis" ? "Shared background" : "Custom background"
              : fallback ? "Using " + fallbackLabel : "No background"}
          </span>
        </div>
        <div className="pb-toolbar-actions">
          <button type="button" className="pb-upload-primary" disabled={busy}
            onClick={() => fileRef.current?.click()}><ImagePlus size={16} />
            {background.syncing ? "Saving…" : background.hasImage ? "Change image" : "Upload image"}</button>
          {background.hasImage ? <button type="button" className="pb-quiet-action"
            disabled={busy} onClick={() => void remove()}
            title={fallback ? "Restore the " + fallbackLabel + " background" : "Remove background"}>
            <Trash2 size={14} /> {fallback ? "Use " + fallbackLabel : "Remove"}</button> : null}
        </div>
      </div>
      <input ref={fileRef} className="hidden-file" type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
        aria-label={"Upload background image for " + selectedLabel}
        onChange={(event) => void choose(event.target.files?.[0])}/>
      <div className="pb-studio-grid">
        <div className="pb-visual">
          <div className="background-preview-live"
            onDragOver={(event) => event.preventDefault()} onDrop={dropImage}>
            <button type="button" className="background-preview-canvas"
              disabled={busy || !customWallpaper}
              aria-label={"Preview " + selectedLabel + " background"}
              onClick={setFocal}>
              <PageWallpaper wallpaper={shownWallpaper} />
              <span className="background-preview-example" aria-hidden="true">
                <small>{selectedLabel.toUpperCase()}</small>
                <strong>Ich stelle fest, dass …</strong>
                <span>To notice or establish something</span>
                <em>{selectedPage === "heuresis-new-cards" ? "Learn" : "Review · Remember"}</em>
              </span>
            </button>
            <span className="background-preview-caption">
              {customWallpaper ? "Click the preview to set the image position."
                : shownWallpaper ? "Previewing the " + fallbackLabel + " background."
                  : "Choose an atmosphere or upload an image."}
            </span>
          </div>
        </div>
        <div className="pb-customise">
          <div className="pb-presets-panel">
            <div className="pb-panel-heading"><strong>Atmospheres</strong></div>
            <div className="pb-preset-grid">
              {BACKGROUND_PRESETS.map((preset) => <button type="button" key={preset.id}
                className="pb-preset" disabled={busy}
                onClick={() => void usePreset(preset)} title={preset.description}>
                <span className="pb-preset-art" style={{ background: presetSwatch(preset) }}>
                  {applyingPreset === preset.id ? <span className="pb-preset-saving">Saving…</span> : null}
                </span>
                <span>{preset.label}</span>
              </button>)}
            </div>
          </div>
          {customWallpaper ? <fieldset className="pb-tuning" disabled={busy}>
            <legend>Image effects</legend>
            <div className="pb-look-options" role="group" aria-label="Background appearance presets">
              {looks.map((look) => <button key={look.label} type="button"
                aria-pressed={dim === look.dim && background.settings.blur === look.blur}
                onClick={() => background.updateSettings({ ...dimToLegacySettings(look.dim), blur: look.blur })}>
                {dim === look.dim && background.settings.blur === look.blur ? <Check size={12}/> : null}{look.label}
              </button>)}
            </div>
            <details className="pb-advanced">
              <summary>More adjustments <ChevronDown size={15}/></summary>
              <div className="pb-tune-content">
                <div className="settings-controls pb-sliders">
                  <label><span>Dim</span><input type="range" min="0" max="95" step="5" value={dim}
                    onChange={(event) => background.updateSettings(dimToLegacySettings(Number(event.target.value)))}
                    aria-label="Background dimming"/><em>{dim}%</em></label>
                  <label><span>Blur</span><input type="range" min="0" max="20" step="1"
                    value={background.settings.blur}
                    onChange={(event) => background.updateSettings({ blur: Number(event.target.value) })}/>
                    <em>{background.settings.blur}px</em></label>
                </div>
                <div className="pb-setting-line"><span>Position</span>
                  <div className="pb-segments" role="group" aria-label="Background position">
                    {(["top", "center", "bottom"] as const).map((position) => <button key={position}
                      type="button" aria-pressed={background.settings.position === position}
                      onClick={() => background.updateSettings({ position })}>{position === "center" ? "Centre" : position === "top" ? "Top" : "Bottom"}</button>)}
                  </div>
                </div>
                <div className="pb-setting-line"><span>Fit</span>
                  <div className="pb-segments" role="group" aria-label="Background fit">
                    {(["cover", "contain"] as const).map((fit) => <button key={fit} type="button"
                      aria-pressed={background.settings.fit === fit}
                      onClick={() => background.updateSettings({ fit })}>{fit === "cover" ? "Fill" : "Fit"}</button>)}
                  </div>
                </div>
                <button type="button" className="pb-quiet-action" title="Reset adjustments without removing the image"
                  onClick={() => background.updateSettings({ ...DEFAULT_BACKGROUND_SETTINGS, enabled: true })}>
                  <RotateCcw size={14}/> Reset adjustments</button>
              </div>
            </details>
          </fieldset> : null}
        </div>
      </div>
      {error || background.syncError ? <div className="settings-note error" role="alert">{error || background.syncError}</div> : null}
      {notice ? <div className="settings-note" role="status">{notice}</div> : null}
  </section>;
}

const VOICE_LANGUAGES = [
  { locale: "zh-CN", label: "Chinese", sample: "你好，今天我们一起练习中文发音。" },
  { locale: "en-GB", label: "English", sample: "Good morning. Let's practise a few useful words together." },
  { locale: "ru-RU", label: "Russian", sample: "Здравствуйте! Сегодня мы будем учить новые слова." },
  { locale: "de-DE", label: "German", sample: "Guten Morgen! Heute üben wir gemeinsam die Aussprache." },
] as const;
type VoiceLocale = (typeof VOICE_LANGUAGES)[number]["locale"];

/** One shortlist per language. A row selects; its separate loudspeaker plays a sample. */
function VoiceSettings() {
  const [locale, setLocale] = useState<VoiceLocale>("zh-CN");
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState("");
  const [russianNeuralReady, setRussianNeuralReady] = useState<boolean | null>(null);
  const [selected, setSelected] = useState<Record<string, string | null>>(() =>
    Object.fromEntries(VOICE_LANGUAGES.map(({ locale: id }) => [id, readPreferredVoice(id)])));
  const options = useMemo(() => availableSpeechVoices(locale), [locale, revision, selected]);
  const current = VOICE_LANGUAGES.find((option) => option.locale === locale)!;
  const active = selected[locale] ?? null;
  const missing = active && !options.some((option) => option.id === active);

  useEffect(() => {
    const refresh = () => setRevision((value) => value + 1);
    window.addEventListener("heuresis-speech-ready", refresh);
    window.speechSynthesis?.addEventListener?.("voiceschanged", refresh);
    return () => {
      window.removeEventListener("heuresis-speech-ready", refresh);
      window.speechSynthesis?.removeEventListener?.("voiceschanged", refresh);
      stopReviewAudio();
    };
  }, []);

  useEffect(() => {
    if (locale !== "ru-RU") return;
    let active = true;
    setRussianNeuralReady(null);
    void russianNeuralSpeechAvailable().then((ready) => {
      if (active) setRussianNeuralReady(ready);
    });
    return () => { active = false; };
  }, [locale, revision]);

  function choose(id: string | null) {
    writePreferredVoice(locale, id);
    setSelected((old) => ({ ...old, [locale]: id }));
    setNotice("");
    stopReviewAudio();
  }
  function sample(id: string | null) {
    const queued = speakReviewText(current.sample, locale, undefined, id, (message) => setNotice(message));
    setNotice(queued ? "" : "This voice could not start. Check the speech voices installed on your device.");
  }

  return <div className="heuresis-voice-settings">
    <div className="settings-section-heading">
      <strong>Pronunciation voice</strong>
    </div>
    <div className="heuresis-voice-languages" role="group" aria-label="Pronunciation language">
      {VOICE_LANGUAGES.map((language) =>
        <button key={language.locale} type="button" aria-pressed={language.locale === locale}
          onClick={() => { stopReviewAudio(); setLocale(language.locale); setNotice(""); }}>
          {language.label}
        </button>)}
    </div>
    <div className="heuresis-voice-list" aria-label={current.label + " speech voices"}>
      <div className="heuresis-voice-row">
        <button type="button" className="heuresis-voice-select" aria-pressed={!active}
          onClick={() => choose(null)}>
          <span className="heuresis-voice-indicator">{!active ? <Check size={13} /> : null}</span>
          <span className="heuresis-voice-description"><strong>System default</strong><small>Use the device's preferred voice</small></span>
        </button>
        <button type="button" className="heuresis-voice-play" aria-label={"Test system default in " + current.label}
          title="Listen to a sample" onClick={() => sample(null)}><Volume2 size={17} /></button>
      </div>
      {options.map((voice) =>
        <div className="heuresis-voice-row" key={voice.id}>
          <button type="button" className="heuresis-voice-select" aria-pressed={active === voice.id}
            disabled={voice.provider === "azure" && russianNeuralReady !== true}
            onClick={() => choose(voice.id)}>
            <span className="heuresis-voice-indicator">{active === voice.id ? <Check size={13} /> : null}</span>
            <span className="heuresis-voice-description">
              <strong>{voice.name}</strong>
              <small>{voice.provider === "azure"
                ? russianNeuralReady === true ? "Microsoft neural · Online" : "Microsoft neural · Setup required"
                : voice.lang + " · " + (voice.offline ? "Works offline" : "Requires a connection") + (voice.quality >= 400 ? " · High quality" : "")}</small>
            </span>
          </button>
          <button type="button" className="heuresis-voice-play" aria-label={"Test " + voice.name + " in " + current.label}
            disabled={voice.provider === "azure" && russianNeuralReady !== true}
            title="Listen to a sample" onClick={() => sample(voice.id)}><Volume2 size={17} /></button>
        </div>)}
    </div>
    {missing ? <p className="heuresis-voice-alert" role="status">Your previously chosen voice is not available here. Playback will use the system default until you choose another.</p> : null}
    {locale === "ru-RU" && russianNeuralReady === false
      ? <p className="heuresis-voice-footnote">Microsoft neural voices require Azure Speech setup.</p>
      : null}
    {options.length === 0
      ? <p className="heuresis-voice-alert" role="status">No alternative {current.label.toLowerCase()} voices were found. The system default may still work. Install or enable language voices in your device's text-to-speech settings, then refresh.</p>
      : null}
    {notice ? <p className="heuresis-voice-alert" role="alert">{notice}</p> : null}
    <button type="button" className="heuresis-voice-refresh" onClick={() => setRevision((value) => value + 1)}>
      <RotateCcw size={13} /> Refresh available voices
    </button>
  </div>;
}

function StudySettings() {
  const [limits, setLimits] = useState(readDailyStudy);
  const targets = dailyStudyTargets(limits);
  const { options: browserOptions, choose: chooseBrowserOption } = useTopicBrowserOptions();
  const polysemyDesign = usePolysemyDesign();
  const fillAids = usePolysemyFillAids();
  const alwaysAids = isFillingDesign(polysemyDesign);

  return <section className="settings-rows" aria-label="Study preferences">
    <label className="settings-row">
      <span className="settings-row-label"><strong>Cards a day</strong><span>Shared across every subject. Counts start again each day.</span></span>
      <input className="settings-number" type="number" min={1} max={1000} step={1} value={limits.total}
        aria-label="Daily card limit" onChange={event => {
          if (Number.isFinite(event.currentTarget.valueAsNumber)) setLimits(saveDailyStudy({ ...limits, total: event.currentTarget.valueAsNumber }));
        }} />
    </label>
    {DAILY_STAGES.map(stage => <label className="settings-row" key={stage}>
      <span className="settings-row-label"><strong>{stage === "new" ? "New" : stage === "learn" ? "Learn" : "Review"} · {limits.shares[stage]}%</strong><span>{targets[stage]} cards a day</span></span>
      <input type="range" min={0} max={100} step={1} value={limits.shares[stage]} aria-label={stage + " daily percentage"}
        onChange={event => setLimits(saveDailyStudy(updateStudyShare(limits, stage, event.currentTarget.valueAsNumber)))} />
    </label>)}
    <p className="settings-help">The three shares always add up to 100%: moving one adjusts the other two. Study extra stays available after the daily queue.</p>
    <SwitchRow label="Remember filters" help="Each topic reopens the way you left it" checked={browserOptions.rememberFilters}
      onChange={(next) => chooseBrowserOption("rememberFilters", next)} />
    <SwitchRow label="Select several cards" help="Move, tag or archive cards together" checked={browserOptions.cardManagement}
      onChange={(next) => chooseBrowserOption("cardManagement", next)} />
    <SwitchRow label="Fill-in aids in Polysemy" checked={fillAids || alwaysAids} disabled={alwaysAids}
      help={alwaysAids ? "Always on with " + (POLYSEMY_DESIGNS.find((option) => option.id === polysemyDesign)?.label ?? "this design")
        : "Shows what is still missing in each language"}
      onChange={writePolysemyFillAids} />
  </section>;
}

/** The choices that are still open. Each row is a real difference in how a page works or looks;
    none is removed until its two sides have been compared. */
function VersionsSettings() {
  const studyLayout = useStudyMode();
  const notes = useNotesVersion();
  const quotes = useQuotesVersion();
  const { design, palette, look, chooseDesign, choosePalette } = useAppearance();
  const polysemyDesign = usePolysemyDesign();
  const [polysemyOpen, setPolysemyOpen] = useState(false);
  const classic = design === "classic" || design === "refined";
  const onlyClassic = classic ? undefined : "Applies to Classic";

  return <section className="settings-rows" aria-label="Versions">
    <Row label="Study" help="The layout of New cards and Review">
      <SegmentedChoice label="Study layout" className="appearance-mode" value={studyLayout} onChange={writeStudyMode}
        options={[{ value: "classic", label: "Classic" }, { value: "2.1", label: "2.1" }]} />
    </Row>
    <Row label="Notes" help="2.0 adds the topic Board, the Lesson view and a compact desktop companion">
      <SegmentedChoice<NotesVersion> label="Notes version" className="appearance-mode" value={notes} onChange={writeNotesVersion}
        options={[{ value: "classic", label: "Classic" }, { value: "2.0", label: "2.0" }]} />
    </Row>
    <Row label="Quotes" help="2.0 adds the Archive, Repertoire and classical discovery. Its progress stays on this device for now">
      <SegmentedChoice<QuotesVersion> label="Quotes version" className="appearance-mode" value={quotes} onChange={writeQuotesVersion}
        options={[{ value: "classic", label: "Classic" }, { value: "2.0", label: "2.0" }]} />
    </Row>
    {look === "finished" ? <>
      <Row label="Classic headings" help={onlyClassic ?? "Refined sets larger serif headings"}>
        <SegmentedChoice<DesignPreference> label="Classic headings" className="appearance-mode" value={design === "refined" ? "refined" : "classic"}
          onChange={chooseDesign}
          options={[{ value: "classic", label: "Standard", disabled: !classic }, { value: "refined", label: "Refined", disabled: !classic }]} />
      </Row>
      <Row label="Classic colours" help={onlyClassic ?? PALETTES.find((option) => option.id === palette)?.detail}>
        <SegmentedChoice<PalettePreference> label="Classic colours" className="appearance-mode" value={palette} onChange={choosePalette}
          options={PALETTES.map((option) => ({ value: option.id, label: option.label, disabled: !classic }))} />
      </Row>
    </> : null}
    <OpenRow label="Polysemy design and layout" value={POLYSEMY_DESIGNS.find((option) => option.id === polysemyDesign)?.label}
      open={polysemyOpen} onToggle={() => setPolysemyOpen((value) => !value)}>
      <PolysemySettings hideAids />
    </OpenRow>
    <p className="settings-help">Kept here until one of each is chosen. Then this section goes.</p>
  </section>;
}

function AudioSettings() {
  const [autoPronunciation, setAutoPronunciation] = useState(readAutoPronunciation);

  return <section className="settings-rows" aria-label="Audio preferences">
    <SwitchRow label="Say the answer aloud" help="After you check or reveal a card" checked={autoPronunciation}
      onChange={(next) => { setAutoPronunciation(next); writeAutoPronunciation(next); }} />
    <VoiceSettings />
  </section>;
}

function CaptureSettings({ userId }: { userId: string }) {
  const options = useCaptureOptions(userId);
  return <section className="settings-rows" aria-label="Capture preferences">
    {CAPTURE_OPTIONS.map(({ key, label, description }) => <SwitchRow key={key} label={label} help={description} checked={options[key]}
      onChange={(next) => writeCaptureOptions(userId, { ...options, [key]: next })} />)}
    <p className="settings-help">Text is always available, and these choices are kept on this device. Switching a tool off never deletes captures.</p>
  </section>;
}

/** Card fields and sorting badges: the two editors with a Save button of their own. */
function CardsSettings({ packs, collections, onChanged, onUnsaved, confirmDiscard }: {
  packs: PackWithType[]; collections: Collection[]; onChanged: () => Promise<void> | void;
  onUnsaved: (dirty: boolean) => void; confirmDiscard: () => Promise<boolean>;
}) {
  const [open, setOpen] = useState<"fields" | "sorting" | "">("fields");
  // Closing an editor drops what was typed in it: ask first, like leaving the section does.
  const toggle = (id: typeof open) => void confirmDiscard().then((discard) => {
    if (!discard) return;
    onUnsaved(false);
    setOpen((current) => current === id ? "" : id);
  });
  return <section className="settings-rows" aria-label="Card preferences">
    <OpenRow label="Card fields" value="Topic by topic" open={open === "fields"} onToggle={() => toggle("fields")}>
      <StructureSettings packs={packs} collections={collections} onChanged={onChanged} onUnsaved={onUnsaved} confirmDiscard={confirmDiscard} />
    </OpenRow>
    <OpenRow label="Sorting badges" value="The quick tags offered while you sort" open={open === "sorting"} onToggle={() => toggle("sorting")}>
      <SortingSettings onUnsaved={onUnsaved} />
    </OpenRow>
  </section>;
}

export default function SettingsModal({ userId, backgrounds, packs, collections, onDataChanged, onClose }: Props) {
  const [tab, setTab] = useState<Tab>(() => {
    try {
      const saved = localStorage.getItem("heuresis.settings.tab.v1") ?? "";
      return SETTINGS_SECTIONS.find((item) => item.id === saved)?.id ?? FORMER_TABS[saved] ?? "appearance";
    } catch { /* optional */ }
    return "appearance";
  });
  useEffect(() => { try { localStorage.setItem("heuresis.settings.tab.v1", tab); } catch { /* optional */ } }, [tab]);
  // Most settings save themselves; the two editors under Cards have their own Save buttons.
  const [unsaved, setUnsaved] = useState(false);
  const guard = useUnsavedGuard(onClose, { dirty: unsaved, trackText: false });
  const dialogRef = useDialogEscape(guard.requestClose);
  function openTab(next: typeof tab) {
    if (next === tab) return;
    void guard.confirmDiscard().then((discard) => { if (discard) { setUnsaved(false); setTab(next); } });
  }
  const title = SETTINGS_SECTIONS.find((item) => item.id === tab)?.label ?? "Settings";
  return (
    <div className="modal-backdrop settings-layer" role="presentation" ref={guard.ref} onMouseDown={guard.onBackdropMouseDown}>
      <section ref={dialogRef} className="settings-modal settings-modal-wide" role="dialog" aria-modal="true" aria-label="Heuresis settings">
        <div className="settings-side">
          <p className="settings-side-title">Settings</p>
          <nav className="settings-nav" aria-label="Settings sections">
            {SETTINGS_SECTIONS.map((item) => <button key={item.id} type="button" aria-pressed={tab === item.id}
              data-section={item.id} onClick={() => openTab(item.id)}>{item.label}</button>)}
          </nav>
          <footer className="heuresis-build-meta">
            Heuresis · {buildPlatform()} · <code title={BUILD_COMMIT}>{BUILD_COMMIT === "unknown" ? "unknown revision" : BUILD_COMMIT.slice(0, 8)}</code>
          </footer>
        </div>
        <div className="settings-pane">
          <header className="settings-head"><h2>{title}</h2><button type="button" className="icon-button" autoFocus onClick={guard.requestClose} aria-label="Close settings"><X size={19} /></button></header>
          <div key={tab} className="settings-body">
            {tab === "appearance" ? <AppearanceSettings backgrounds={backgrounds} /> : null}
            {tab === "study" ? <StudySettings /> : null}
            {tab === "capture" ? <CaptureSettings userId={userId} /> : null}
            {tab === "audio" ? <AudioSettings /> : null}
            {tab === "cards" ? <CardsSettings packs={packs} collections={collections} onChanged={onDataChanged} onUnsaved={setUnsaved} confirmDiscard={guard.confirmDiscard} /> : null}
            {tab === "versions" ? <VersionsSettings /> : null}
          </div>
        </div>
      </section>
      {guard.element}
    </div>
  );
}

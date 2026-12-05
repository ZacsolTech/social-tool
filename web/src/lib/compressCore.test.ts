import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_SETTINGS,
  type Plan,
  type Preset,
  alreadyUnder,
  describePlan,
  formatSize,
  parseSizeMB,
  presetBadge,
  presetLabel,
  ratioLabel,
  resolutionLabel,
  percentOfOriginal,
  savedPercent,
  settingsKey,
} from "./compressCore.ts";

const PRESETS: Preset[] = [
  { id: "whatsapp", label: "WhatsApp", hint: "", group: "send", mode: "size", target_mb: 16, max_short: 720 },
  { id: "instagram", label: "Instagram", hint: "", group: "post", mode: "quality", crf: 22, max_short: 1080 },
  { id: "youtube", label: "YouTube", hint: "", group: "post", mode: "quality", crf: 20, max_short: 2160 },
];

test("formatSize uses decimal units like phones and app limits", () => {
  assert.equal(formatSize(0), "0 B");
  assert.equal(formatSize(999), "999 B");
  assert.equal(formatSize(15_400), "15 KB");
  assert.equal(formatSize(1_250_000), "1.3 MB");
  assert.equal(formatSize(16_000_000), "16 MB");
  assert.equal(formatSize(15_960_000), "16 MB");
  assert.equal(formatSize(245_000_000), "245 MB");
  assert.equal(formatSize(2_400_000_000), "2.4 GB");
  assert.equal(formatSize(null), "");
  assert.equal(formatSize(-5), "");
});

test("percentOfOriginal reads like '2.6% of original'", () => {
  assert.equal(percentOfOriginal(20_000_000, 1_500_000), "7.5%");
  assert.equal(percentOfOriginal(584_000_000, 15_000_000), "2.6%");
  assert.equal(percentOfOriginal(100, 48), "48%");
  assert.equal(percentOfOriginal(100, 115), "115%");
  assert.equal(percentOfOriginal(1_000_000_000, 50_000), "<0.1%");
  assert.equal(percentOfOriginal(null, 5), null);
});

test("savedPercent and ratioLabel", () => {
  assert.equal(savedPercent(100, 25), 75);
  assert.equal(savedPercent(100, 100), 0);
  assert.equal(savedPercent(100, 120), 0);
  assert.equal(savedPercent(1_000_000, 1), 99);
  assert.equal(savedPercent(null, 5), 0);
  assert.equal(ratioLabel(100, 10), "10× smaller");
  assert.equal(ratioLabel(100, 40), "2.5× smaller");
  assert.equal(ratioLabel(100, 80), null);
});

test("resolutionLabel uses the short side", () => {
  assert.equal(resolutionLabel(1280, 720), "720p");
  assert.equal(resolutionLabel(720, 1280), "720p");
  assert.equal(resolutionLabel(3840, 2160), "4K");
  assert.equal(resolutionLabel(2560, 1440), "1440p");
});

test("presetBadge", () => {
  assert.equal(presetBadge(PRESETS[0]), "≤ 16 MB");
  assert.equal(presetBadge(PRESETS[1]), "1080p");
  assert.equal(presetBadge(PRESETS[2]), "Up to 4K");
});

test("parseSizeMB reads what people type", () => {
  assert.equal(parseSizeMB("16"), 16);
  assert.equal(parseSizeMB("16 MB"), 16);
  assert.equal(parseSizeMB("1,5mb"), 1.5);
  assert.equal(parseSizeMB("800kb"), 0.8);
  assert.equal(parseSizeMB("1.5 GB"), 1500);
  assert.equal(parseSizeMB("0"), null);
  assert.equal(parseSizeMB("ten"), null);
  assert.equal(parseSizeMB(""), null);
});

test("describePlan", () => {
  const plan: Plan = {
    mode: "size", width: 1280, height: 720, fps: 29.97, fps_changed: true, scaled: true, video_kbps: 1800, crf: null,
    maxrate_kbps: null, audio_kbps: 96, audio_channels: 2, target_bytes: 16_000_000, estimate_bytes: 15_000_000,
    x264_preset: "medium", passes: 2, codec: "h264",
  };
  assert.equal(describePlan(plan), "720p (1280×720) · 29.97 fps · H.264 · 2-pass · 96 kbps stereo sound");
  assert.match(describePlan({ ...plan, mode: "quality", audio_kbps: 0, codec: "h265" }), /H\.265 · no sound$/);
});

test("presetLabel and alreadyUnder", () => {
  assert.equal(presetLabel(DEFAULT_SETTINGS, PRESETS), "WhatsApp");
  assert.equal(presetLabel({ ...DEFAULT_SETTINGS, preset: "custom", mode: "size", target_mb: 8 }, PRESETS), "Under 8 MB");
  assert.equal(presetLabel({ ...DEFAULT_SETTINGS, preset: "custom", mode: "quality", quality: "small" }, PRESETS), "Custom (Smallest)");
  assert.equal(alreadyUnder(10_000_000, DEFAULT_SETTINGS, PRESETS), true);
  assert.equal(alreadyUnder(20_000_000, DEFAULT_SETTINGS, PRESETS), false);
  assert.equal(alreadyUnder(1_000, { ...DEFAULT_SETTINGS, preset: "instagram" }, PRESETS), false);
});

test("settingsKey is stable", () => {
  assert.equal(settingsKey({ ...DEFAULT_SETTINGS, target_mb: 10.004 }), settingsKey({ ...DEFAULT_SETTINGS, target_mb: 10 }));
  assert.notEqual(settingsKey(DEFAULT_SETTINGS), settingsKey({ ...DEFAULT_SETTINGS, mute: true }));
});

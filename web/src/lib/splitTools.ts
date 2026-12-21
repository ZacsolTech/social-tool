import type { Faq } from "./content";
import { SITE } from "./site";
import type { SplitOutput } from "./splitCore";

/** What a landing page sets up in the splitter: an automatic split applied when the video loads, the output. */
export type SplitPreset = {
  auto?: { kind: "every"; seconds: number } | { kind: "parts"; count: number };
  output?: SplitOutput;
  source?: "upload" | "link";
};

export type SplitPage = {
  slug: string;
  nav: string;
  title: string;
  h1: string;
  description: string;
  intro: string;
  preset: SplitPreset;
  howTo: string[];
  tips: { title: string; body: string }[];
  faqs: Faq[];
};

export const SPLIT_SLUG = "video-splitter";

const common: Faq[] = [
  {
    q: "Is it free? Is there a watermark?",
    a: `Yes, the ${SITE.name} Video Splitter is free with no sign-up and no watermark. A fair daily limit keeps it fast for everyone.`,
  },
  {
    q: "Will my video lose quality?",
    a: "Not with Fast: the parts are copied from your video bit for bit, nothing is re-compressed, and an hour-long video splits in seconds. Fast can only cut where the video has a keyframe (usually every 1 to 4 seconds), so cuts snap there. Precise cuts on the exact frame you choose and re-encodes at a quality that looks the same as the original.",
  },
  {
    q: "Will it cut someone off mid-word?",
    a: "Not if you leave Smart cut points on. The splitter listens for the pauses between sentences and finds scene changes, and the automatic splits put each cut in the nearest pause instead of exactly on the second. When you drag a cut yourself, it clicks onto pauses and scene changes too.",
  },
  {
    q: "Which formats work?",
    a: "Upload MP4, MOV (iPhone), WebM, MKV, AVI or 3GP up to 1 GB, or paste a TikTok, Instagram, Facebook, X or YouTube link. Every part comes out as an MP4 that plays on every phone, computer and app.",
  },
  {
    q: "How long can my video be?",
    a: "Up to 3 hours, in up to 100 parts at a time. Precise mode re-encodes, so it makes up to 60 minutes of video per split; Fast has no such limit.",
  },
  {
    q: "What happens to my video?",
    a: "It's used only to split it and is deleted automatically within 24 hours, along with the parts. It's never shared, listed publicly or used to train AI. The parts also leave out hidden metadata such as the GPS location your phone recorded.",
  },
];

const steps = (first: string, second: string): string[] => [
  first,
  second,
  "Press Split. Each part is ready to download as soon as it's done, one by one or all together in a ZIP.",
];

export const SPLIT_PAGES: SplitPage[] = [
  {
    slug: SPLIT_SLUG,
    nav: "Video splitter",
    title: "Free Video Splitter: Split Video into Parts Online",
    h1: "Split any video into parts, exactly where you want",
    description:
      "Free online video splitter: cut a video into parts on a timeline, every N seconds, into equal parts or at scene changes. Lossless, no watermark, no sign-up.",
    intro:
      "Drop a video and it opens on a timeline with its pictures and sound. Press S to cut at the playhead, drag cuts to move them, or split it automatically. Remove the parts you don't want and download the rest, one by one or as a ZIP.",
    preset: {},
    howTo: steps(
      "Upload your video (MP4, MOV, WebM, MKV) or paste a link to it. It opens in the editor right away.",
      "Cut it: press S at any moment, drag the cuts, or use Auto split (every N seconds, equal parts, scene changes). Name the parts, remove the ones you don't need.",
    ),
    tips: [
      { title: "Cuts land in the pauses", body: "Smart cut points find the gaps between sentences, so no part starts or ends mid-word." },
      { title: "Lossless in seconds", body: "Fast copies the original video bit for bit. An hour splits in seconds with zero quality loss." },
      { title: "Frame-exact when it matters", body: "Precise cuts on the exact frame you pick, for clean edits on fast cuts and music." },
    ],
    faqs: [
      {
        q: "How do I split a video into parts for free?",
        a: "Upload it above. Press S (or the Split button) wherever you want a cut, or choose Auto split. Then press Split: each part downloads as its own MP4, or all of them in one ZIP.",
      },
      ...common,
    ],
  },
  {
    slug: "split-video-for-whatsapp-status",
    nav: "For WhatsApp Status",
    title: "Split Long Video for WhatsApp Status, Free",
    h1: "Split a long video for WhatsApp Status",
    description:
      "Cut a long video into Status-length parts for WhatsApp, cut in the pauses so nothing is cut off mid-word. Every part in order, ready to share. Free, no watermark.",
    intro:
      "WhatsApp Status plays up to about a minute per video, and older versions of the app only 30 seconds. Drop your video: it's split into 60-second parts straight away, with each cut moved to the nearest pause. Switch to 30 s with one tap.",
    preset: { auto: { kind: "every", seconds: 60 } },
    howTo: steps(
      "Upload the video from your phone, or paste a link to it.",
      "It's already split into 60-second parts at the pauses. Tap 30 s if your WhatsApp cuts Status videos at 30 seconds. Move any cut by dragging it.",
    ),
    tips: [
      { title: "In the right order", body: "Parts are numbered 01, 02, 03… so they post to your Status in order." },
      { title: "No cut-off words", body: "Each cut moves back to the nearest pause, so every Status ends on a full sentence." },
      { title: "Share from your phone", body: "Download the parts to your gallery, then add them to your Status in one go." },
    ],
    faqs: [
      {
        q: "How long can a WhatsApp Status video be?",
        a: "Current versions of WhatsApp play up to about one minute per Status video; older versions stop at 30 seconds. Split at 60 s, and if your app cuts the parts short, switch to 30 s.",
      },
      ...common,
    ],
  },
  {
    slug: "split-video-for-instagram-stories",
    nav: "For Instagram Stories",
    title: "Split Video for Instagram Stories (60 s Parts), Free",
    h1: "Split a video into Instagram Stories",
    description:
      "Turn a long video into 60-second Instagram Story parts, cut on the pauses so each Story ends cleanly. Lossless quality, numbered in order. Free, no watermark.",
    intro:
      "Instagram Stories show up to 60 seconds each and cut longer videos wherever the minute ends. Split it here first: 60-second parts that end on a pause, not mid-sentence, at the original quality.",
    preset: { auto: { kind: "every", seconds: 60 } },
    howTo: steps(
      "Upload your video, or paste a link to it.",
      "It's already split into parts of up to 60 seconds, cut at the pauses. Change the length or drag the cuts if you like.",
    ),
    tips: [
      { title: "Ends on a full sentence", body: "Every cut moves back to the nearest pause, so no Story stops mid-word." },
      { title: "Original quality", body: "Fast splits copy the video as it is: nothing is re-compressed before Instagram compresses it." },
      { title: "Vertical first?", body: "Landscape video? Use Reframe to make it 9:16 with the speaker in frame, then split it." },
    ],
    faqs: [
      {
        q: "How long can an Instagram Story be?",
        a: "Each Story plays up to 60 seconds. Longer videos are cut into pieces wherever each minute ends, often mid-sentence. Splitting first lets you decide where each Story ends.",
      },
      ...common,
    ],
  },
  {
    slug: "split-video-into-equal-parts",
    nav: "Into equal parts",
    title: "Split Video into Equal Parts Online, Free",
    h1: "Split a video into equal parts",
    description:
      "Divide a video into 2, 3, 4 or any number of equal parts. Cuts move to the nearest pause so nothing is cut off. Lossless, free, no watermark.",
    intro:
      "Need a long video in halves, thirds or ten pieces? Pick the number of parts. They come out the same length, with each cut nudged to the nearest pause or scene change.",
    preset: { auto: { kind: "parts", count: 3 } },
    howTo: steps(
      "Upload your video, or paste a link to it.",
      "It's split into 3 equal parts right away. Choose another number under Auto split, or drag any cut.",
    ),
    tips: [
      { title: "Any number of parts", body: "From 2 to 100. The length of each part shows before you split." },
      { title: "Nudged to a pause", body: "Smart cut points move each cut a few seconds at most, to a pause or scene change." },
      { title: "All in one ZIP", body: "Download every part together, numbered in order." },
    ],
    faqs: [
      {
        q: "How do I split a video into equal parts?",
        a: "Upload it, open Auto split, choose Equal parts and the number you want. Every part has the same length (give or take the few seconds to the nearest pause), then press Split.",
      },
      ...common,
    ],
  },
  {
    slug: "video-cutter",
    nav: "Cut out parts",
    title: "Video Cutter: Cut Out Parts of a Video Online, Free",
    h1: "Cut parts out of a video, keep the rest",
    description:
      "Remove the parts of a video you don't want and join the rest into one video. Cut on the exact frame, no gaps or clicks at the joins. Free, no watermark, no sign-up.",
    intro:
      "Mark where the unwanted bits start and end, remove them, and get one video with the rest joined together. Cut on the exact frame, with no gaps in the sound where the parts meet.",
    preset: { output: "join" },
    howTo: steps(
      "Upload your video, or paste a link to it.",
      "Press S at the start and end of each bit you don't want, then press Remove on those parts. One video comes out: everything you kept, joined together.",
    ),
    tips: [
      { title: "Seamless joins", body: "The sound is joined sample by sample: no click, no gap where a cut was." },
      { title: "Preview the result", body: "Turn on Preview kept parts and the player skips what you removed, so you hear the joins first." },
      { title: "Trim the ends", body: "Select a part and press Start here / End here to trim the beginning or end at the playhead." },
    ],
    faqs: [
      {
        q: "How do I cut a part out of the middle of a video?",
        a: "Press S where the part you don't want starts and again where it ends. Select the part between the two cuts and press Remove. With One video selected, press Join: the rest is joined into one MP4.",
      },
      ...common,
    ],
  },
];

export const splitPageBySlug = (slug: string) => SPLIT_PAGES.find((p) => p.slug === slug);
